import { createSign, constants as cryptoConstants, randomUUID } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import type { NetSuitePayload } from '../../provider-credentials/helpers/payload-schemas.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import {
  errorResponseSchema,
  expenseReportRecordSchema,
  suiteQlPageSchema,
  tokenResponseSchema,
  type ExpenseReportRecord,
  type SuiteQlRow,
} from './schemas.js';

/** Rows per SuiteQL page; 1000 is the most NetSuite serves */
export const SUITEQL_PAGE_SIZE = 1000;

/**
 * Most pages one SuiteQL query follows. NetSuite stops paging at 100,000 rows anyway; this only
 * stops a paging bug from looping forever, and it throws rather than return a truncated list.
 */
export const MAX_PAGES = 100;

/** How long the signed client assertion is valid for. NetSuite accepts up to an hour */
const ASSERTION_LIFETIME_SECONDS = 5 * 60;

/**
 * The account-specific host of the SuiteTalk REST services. Account IDs are upper case with an
 * underscore before a sandbox suffix (`1234567_SB1`); the host is lower case with a hyphen.
 */
export function netSuiteHost(accountId: string): string {
  return `${accountId.toLowerCase().replaceAll('_', '-')}.suitetalk.api.netsuite.com`;
}

export function netSuiteTokenUrl(accountId: string): string {
  return `https://${netSuiteHost(accountId)}/services/rest/auth/oauth2/v1/token`;
}

const base64Url = (value: string | Buffer) => Buffer.from(value).toString('base64url');

/**
 * The client assertion of an OAuth 2.0 client credentials token request: a JWT signed with our
 * private key (PS256), naming the integration (`iss`) and the uploaded certificate (`kid`).
 */
export function buildClientAssertion(
  credentials: Pick<NetSuitePayload, 'accountId' | 'clientId' | 'certificateId' | 'privateKey'>,
  now: Date = new Date(),
): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const header = { alg: 'PS256', typ: 'JWT', kid: credentials.certificateId };
  const claims = {
    iss: credentials.clientId,
    scope: ['rest_webservices'],
    aud: netSuiteTokenUrl(credentials.accountId),
    iat: issuedAt,
    exp: issuedAt + ASSERTION_LIFETIME_SECONDS,
    jti: randomUUID(),
  };
  const unsigned = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(claims))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign({
    key: credentials.privateKey,
    padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
    saltLength: cryptoConstants.RSA_PSS_SALTLEN_DIGEST,
  });
  return `${unsigned}.${base64Url(signature)}`;
}

/** NetSuite's own words for a failed request, or the status when the body says nothing */
async function describeFailure(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const body = errorResponseSchema.parse(JSON.parse(text));
    const details = body['o:errorDetails']
      ?.map(detail => [detail['o:errorCode'], detail.detail].filter(Boolean).join(': '))
      .filter(Boolean);
    if (details?.length) {
      return `NetSuite API returned status ${res.status}: ${details.join('; ')}`;
    }
    if (body.title) {
      return `NetSuite API returned status ${res.status}: ${body.title}`;
    }
  } catch {
    // not a problem-details body; fall through
  }
  return `NetSuite API returned status ${res.status}`;
}

/**
 * NetSuite caps how many requests an account serves at once (5 for an account without SuiteCloud
 * Plus, shared with every other integration of the account) and answers 429 past the cap. So this
 * process sends at most this many requests to one account at a time, and retries a 429.
 */
const MAX_CONCURRENT_REQUESTS = 2;
const MAX_RETRIES = 4;
const RETRY_BASE_MS = 500;

/** A first-come semaphore: `run` waits for a free slot */
export class RequestLimiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  public async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      await new Promise<void>(resolve => this.waiting.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) {
        // the slot passes straight to the next task
        next();
      } else {
        this.active--;
      }
    }
  }
}

/** Per NetSuite account, shared by every operation of this process */
const limiters = new Map<string, RequestLimiter>();

function limiterFor(accountId: string): RequestLimiter {
  let limiter = limiters.get(accountId);
  if (!limiter) {
    limiter = new RequestLimiter(MAX_CONCURRENT_REQUESTS);
    limiters.set(accountId, limiter);
  }
  return limiter;
}

/** How long to wait before retry `attempt` (from 0): NetSuite's Retry-After, else a doubling wait */
export function retryDelayMs(res: Response, attempt: number): number {
  const retryAfter = Number(res.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter, 30) * 1000;
  }
  return RETRY_BASE_MS * 2 ** attempt;
}

/**
 * Reads an Oracle NetSuite account through the SuiteTalk REST services, with the tenant's saved
 * credentials. Access tokens are minted per operation: a client-credentials token lasts an hour and
 * comes with no refresh token, so a new one is signed for each GraphQL operation that needs one.
 *
 * What the client can read is what the integration role allows, limited to the role's subsidiaries.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteClientProvider {
  private credentialsPromise: Promise<NetSuitePayload> | null = null;
  private tokenPromise: Promise<string> | null = null;

  constructor(private credentialsProvider: ProviderCredentialsProvider) {}

  private getCredentials(): Promise<NetSuitePayload> {
    this.credentialsPromise ??= this.credentialsProvider
      .getNetSuiteCredentials()
      .then(credentials => {
        if (!credentials) {
          throw new GraphQLError('NetSuite credentials not configured for this tenant', {
            extensions: { code: 'PROVIDER_NOT_CONFIGURED' },
          });
        }
        return credentials;
      })
      .catch(error => {
        this.credentialsPromise = null;
        throw error;
      });
    return this.credentialsPromise;
  }

  /** The account ID the saved credentials are for */
  public async getAccountId(): Promise<string> {
    return (await this.getCredentials()).accountId;
  }

  private getAccessToken(): Promise<string> {
    this.tokenPromise ??= this.fetchAccessToken().catch(error => {
      this.tokenPromise = null;
      throw error;
    });
    return this.tokenPromise;
  }

  private async fetchAccessToken(): Promise<string> {
    const credentials = await this.getCredentials();
    const res = await fetch(netSuiteTokenUrl(credentials.accountId), {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: buildClientAssertion(credentials),
      }),
    });
    if (!res.ok) {
      // the token endpoint answers OAuth errors (`{ error: 'invalid_client' }`), not problem details
      const body = await res.text();
      console.error(`[NetSuiteClientProvider] token request failed (${res.status}): ${body}`);
      throw new GraphQLError(
        `NetSuite refused the token request (status ${res.status}). Check the account ID, client ID and certificate ID, and that the certificate is mapped to an entity and role`,
        { extensions: { code: 'PROVIDER_AUTH_FAILED' } },
      );
    }
    return tokenResponseSchema.parse(await res.json()).access_token;
  }

  /**
   * A REST request, within the account's concurrency cap, retried while NetSuite answers 429. Fails
   * with NetSuite's own description of any other failure.
   */
  private async send(url: URL, init: RequestInit = {}): Promise<Response> {
    const limiter = limiterFor(await this.getAccountId());
    for (let attempt = 0; ; attempt++) {
      const token = await this.getAccessToken();
      const res = await limiter.run(() =>
        fetch(url, {
          ...init,
          headers: {
            accept: 'application/json',
            ...init.headers,
            authorization: `Bearer ${token}`,
          },
        }),
      );
      if (res.ok) {
        return res;
      }
      if (res.status === 429 && attempt < MAX_RETRIES) {
        await res.body?.cancel();
        await new Promise(resolve => setTimeout(resolve, retryDelayMs(res, attempt)));
        continue;
      }
      throw new Error(await describeFailure(res));
    }
  }

  private async baseUrl(): Promise<string> {
    return `https://${netSuiteHost(await this.getAccountId())}/services/rest`;
  }

  /**
   * Every row of a SuiteQL query, following NetSuite's pages. Values come back as strings, and a
   * column whose value is null is left out of the row.
   */
  public async suiteQl(query: string): Promise<SuiteQlRow[]> {
    const baseUrl = await this.baseUrl();
    const rows: SuiteQlRow[] = [];

    for (let page = 0; page < MAX_PAGES; page++) {
      const url = new URL(`${baseUrl}/query/v1/suiteql`);
      url.searchParams.set('limit', String(SUITEQL_PAGE_SIZE));
      url.searchParams.set('offset', String(page * SUITEQL_PAGE_SIZE));
      const res = await this.send(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          // without it, NetSuite answers a SuiteQL request with 400
          prefer: 'transient',
        },
        body: JSON.stringify({ q: query }),
      });
      const { items, hasMore } = suiteQlPageSchema.parse(await res.json());
      for (const { links: _links, ...row } of items) {
        rows.push(row);
      }
      if (!hasMore) {
        return rows;
      }
    }
    throw new Error(`NetSuite SuiteQL query returned more than ${MAX_PAGES} pages`);
  }

  /** An expense report with its expense lines */
  public async getExpenseReport(id: string): Promise<ExpenseReportRecord> {
    return expenseReportRecordSchema.parse(
      await this.getRecord(`expenseReport/${encodeURIComponent(id)}`, {
        expandSubResources: true,
      }),
    );
  }

  private async getRecord(
    path: string,
    options: { expandSubResources?: boolean } = {},
  ): Promise<unknown> {
    const url = new URL(`${await this.baseUrl()}/record/v1/${path}`);
    if (options.expandSubResources) {
      url.searchParams.set('expandSubResources', 'true');
    }
    const res = await this.send(url);
    return res.json();
  }
}
