import { constants, createVerify, generateKeyPairSync } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetSuitePayload } from '../../../provider-credentials/helpers/payload-schemas.js';
import type { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import {
  buildClientAssertion,
  MAX_PAGES,
  netSuiteHost,
  NetSuiteClientProvider,
  NetSuiteRequestError,
  netSuiteTokenUrl,
  NetSuiteUnansweredError,
  recordIdFromLocation,
  RequestLimiter,
  retryDelayMs,
  SUITEQL_PAGE_SIZE,
} from '../netsuite-client.provider.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const credentials: NetSuitePayload = {
  accountId: '1234567_SB1',
  clientId: 'client-id',
  certificateId: 'certificate-id',
  privateKey,
};

const TOKEN_URL = 'https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token';
const SUITEQL_URL = 'https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/query/v1/suiteql';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function buildClient(saved: NetSuitePayload | null = credentials) {
  const credentialsProvider = {
    getNetSuiteCredentials: vi.fn().mockResolvedValue(saved),
  } as unknown as ProviderCredentialsProvider;
  return new NetSuiteClientProvider(credentialsProvider);
}

const decodePart = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('netSuiteHost', () => {
  it('lower-cases the account ID and turns the sandbox underscore into a hyphen', () => {
    expect(netSuiteHost('1234567_SB1')).toBe('1234567-sb1.suitetalk.api.netsuite.com');
    expect(netSuiteHost('TSTDRV1234567')).toBe('tstdrv1234567.suitetalk.api.netsuite.com');
  });
});

describe('buildClientAssertion', () => {
  it('signs a PS256 JWT naming the integration and the certificate', () => {
    const now = new Date('2026-12-16T10:00:00Z');
    const assertion = buildClientAssertion(credentials, now);
    const [header, claims, signature] = assertion.split('.');

    expect(decodePart(header)).toEqual({ alg: 'PS256', typ: 'JWT', kid: 'certificate-id' });
    const decodedClaims = decodePart(claims);
    expect(decodedClaims).toMatchObject({
      iss: 'client-id',
      scope: ['rest_webservices'],
      aud: TOKEN_URL,
      iat: now.getTime() / 1000,
    });
    expect(decodedClaims.exp - decodedClaims.iat).toBeGreaterThan(0);
    expect(decodedClaims.exp - decodedClaims.iat).toBeLessThanOrEqual(60 * 60);
    expect(decodedClaims.jti).toEqual(expect.any(String));

    const verified = createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(
        {
          key: publicKey,
          padding: constants.RSA_PKCS1_PSS_PADDING,
          saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
        },
        Buffer.from(signature, 'base64url'),
      );
    expect(verified).toBe(true);
  });

  it('gives each assertion its own jti', () => {
    const first = decodePart(buildClientAssertion(credentials).split('.')[1]);
    const second = decodePart(buildClientAssertion(credentials).split('.')[1]);
    expect(first.jti).not.toBe(second.jti);
  });
});

describe('NetSuiteClientProvider', () => {
  it('refuses to call NetSuite when the tenant has no credentials', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(buildClient(null).suiteQl('SELECT id FROM subsidiary')).rejects.toMatchObject({
      extensions: { code: 'PROVIDER_NOT_CONFIGURED' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exchanges a client assertion for a token and follows SuiteQL pages', async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === TOKEN_URL) {
        return jsonResponse({ access_token: 'access-token', expires_in: 3600 });
      }
      const offset = Number(new URL(url).searchParams.get('offset'));
      return jsonResponse({
        items: [{ links: [], id: String(offset) }],
        hasMore: offset === 0,
        count: 1,
        offset,
        totalResults: 2,
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const rows = await buildClient().suiteQl('SELECT id FROM subsidiary');

    expect(rows).toEqual([{ id: '0' }, { id: String(SUITEQL_PAGE_SIZE) }]);
    // one token for the whole operation, then one request per page
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0];
    expect(String(tokenUrl)).toBe(TOKEN_URL);
    const form = new URLSearchParams(String(tokenInit?.body));
    expect(form.get('grant_type')).toBe('client_credentials');
    expect(form.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    expect(form.get('client_assertion')?.split('.')).toHaveLength(3);

    const [pageUrl, pageInit] = fetchMock.mock.calls[1];
    expect(String(pageUrl)).toBe(`${SUITEQL_URL}?limit=${SUITEQL_PAGE_SIZE}&offset=0`);
    expect(pageInit?.method).toBe('POST');
    expect(pageInit?.headers).toMatchObject({
      authorization: 'Bearer access-token',
      prefer: 'transient',
    });
    expect(JSON.parse(String(pageInit?.body))).toEqual({ q: 'SELECT id FROM subsidiary' });
  });

  it('throws rather than return a truncated list when the pages never end', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input) === TOKEN_URL
          ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
          : jsonResponse({ items: [], hasMore: true, count: 0, offset: 0 }),
      ),
    );

    await expect(buildClient().suiteQl('SELECT id FROM subsidiary')).rejects.toThrow(
      `more than ${MAX_PAGES} pages`,
    );
  });

  it('reports a refused token request without echoing the response', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'invalid_client' }, 400)),
    );

    await expect(buildClient().suiteQl('SELECT id FROM subsidiary')).rejects.toMatchObject({
      extensions: { code: 'PROVIDER_AUTH_FAILED' },
    });
  });

  it("passes on NetSuite's error details", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input) === TOKEN_URL
          ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
          : jsonResponse(
              {
                title: 'Bad Request',
                status: 400,
                'o:errorDetails': [
                  {
                    detail: 'Your current role does not have permission to perform this action.',
                    'o:errorCode': 'INVALID_PARAMETER',
                  },
                ],
              },
              400,
            ),
      ),
    );

    await expect(buildClient().suiteQl('SELECT id FROM employee')).rejects.toThrow(
      'NetSuite API returned status 400: INVALID_PARAMETER: Your current role does not have permission to perform this action.',
    );
  });

  it('fails with errors whose words reach the user', async () => {
    const answers = [
      () => jsonResponse({ access_token: 'access-token', expires_in: 3600 }),
      () => jsonResponse({ title: 'Service Unavailable', status: 503 }, 503),
      () => Promise.reject(new TypeError('fetch failed')),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answers.shift()!()),
    );
    const client = buildClient();

    const refused = await client.suiteQl('SELECT id FROM employee').catch(error => error);
    expect(refused).toMatchObject({
      message: 'NetSuite API returned status 503: Service Unavailable',
      status: 503,
    });
    const unreachable = await client.suiteQl('SELECT id FROM employee').catch(error => error);
    expect(unreachable).toMatchObject({
      message: 'NetSuite did not answer. Try again in a few minutes',
      extensions: { code: 'PROVIDER_UNAVAILABLE' },
    });
    // the server hides the message of any other error, and of one that has another behind it
    for (const error of [refused, unreachable]) {
      expect(error).toBeInstanceOf(GraphQLError);
      expect(error.originalError).toBeUndefined();
    }
  });

  it('tells a deleted record from one that the role may not see', async () => {
    const answers: Record<string, Response> = {
      '1': jsonResponse({ id: '1' }),
      '2': jsonResponse(
        { status: 404, 'o:errorDetails': [{ 'o:errorCode': 'NONEXISTENT_ID', detail: 'Gone' }] },
        404,
      ),
      '3': jsonResponse(
        { status: 400, 'o:errorDetails': [{ 'o:errorCode': 'USER_ERROR', detail: 'Denied' }] },
        400,
      ),
    };
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input) === TOKEN_URL
        ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
        : answers[new URL(String(input)).pathname.split('/').at(-1)!],
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = buildClient();

    expect(await client.recordExists('journalEntry', '1')).toBe(true);
    expect(String(fetchMock.mock.calls.at(-1)![0])).toMatch(/journalEntry\/1\?fields=id$/);
    expect(await client.recordExists('journalEntry', '2')).toBe(false);
    await expect(client.recordExists('journalEntry', '3')).rejects.toThrow('USER_ERROR: Denied');
  });

  it('reads an expense report with its lines', async () => {
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input) === TOKEN_URL
        ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
        : jsonResponse({
            id: '9001',
            expense: {
              items: [{ line: '1', amount: 150, category: { id: '8', refName: 'Car rental' } }],
            },
          }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const report = await buildClient().getExpenseReport('9001');

    expect(report.expense?.items).toEqual([
      { line: 1, amount: 150, category: { id: '8', refName: 'Car rental' } },
    ]);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      'https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/record/v1/expenseReport/9001?expandSubResources=true',
    );
  });
});

describe('writing records', () => {
  const RECORD_URL = 'https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/record/v1';

  function stubWrite(answer: (url: string, init?: RequestInit) => Response) {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) =>
      String(input) === TOKEN_URL
        ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
        : answer(String(input), init),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('reads the internal id at the end of a Location header', () => {
    expect(recordIdFromLocation(`${RECORD_URL}/expenseReport/4711`)).toBe('4711');
    expect(recordIdFromLocation(`${RECORD_URL}/expenseReport/4711?x=1`)).toBe('4711');
    expect(recordIdFromLocation(`${RECORD_URL}/expenseReport/eid:abc`)).toBeNull();
    expect(recordIdFromLocation(null)).toBeNull();
  });

  it('upserts by external id, replacing the named sublists', async () => {
    const fetchMock = stubWrite(
      () =>
        new Response(null, {
          status: 204,
          headers: { location: `${RECORD_URL}/expenseReport/4711` },
        }),
    );

    const id = await buildClient().upsertRecord(
      'expenseReport',
      'accounter-report-1',
      { memo: 'Conference' },
      { replaceSublists: ['expense'] },
    );

    expect(id).toBe('4711');
    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toBe(
      `${RECORD_URL}/expenseReport/eid:accounter-report-1?replace=expense`,
    );
    expect(init?.method).toBe('PUT');
    expect(JSON.parse(String(init?.body))).toEqual({ memo: 'Conference' });
  });

  it('reads the record back when the answer does not name its id', async () => {
    stubWrite((_url, init) =>
      init?.method === 'PUT' ? new Response(null, { status: 204 }) : jsonResponse({ id: '12' }),
    );

    await expect(buildClient().upsertRecord('journalEntry', 'accounter-1', {})).resolves.toBe('12');
  });

  it('sends only the changed fields of an existing record', async () => {
    const fetchMock = stubWrite(() => new Response(null, { status: 204 }));

    await buildClient().updateRecord('expenseReport', '4711', { accountingapproval: true });

    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toBe(`${RECORD_URL}/expenseReport/4711`);
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({ accountingapproval: true });
  });

  it('says which permission the integration role is missing', async () => {
    stubWrite(() =>
      jsonResponse(
        {
          title: 'Forbidden',
          status: 403,
          'o:errorDetails': [
            { detail: 'Permission Violation', 'o:errorCode': 'INSUFFICIENT_PERMISSION' },
          ],
        },
        403,
      ),
    );

    await expect(buildClient().upsertRecord('expenseReport', 'x', {})).rejects.toMatchObject({
      message: expect.stringContaining('may not write expense reports'),
      extensions: { code: 'PROVIDER_PERMISSION_MISSING' },
    });
  });

  it("passes on NetSuite's own reason for any other refusal", async () => {
    stubWrite(() =>
      jsonResponse(
        {
          title: 'Bad Request',
          status: 400,
          'o:errorDetails': [
            { detail: 'Please enter value(s) for: Category', 'o:errorCode': 'USER_ERROR' },
          ],
        },
        400,
      ),
    );

    await expect(buildClient().upsertRecord('expenseReport', 'x', {})).rejects.toThrow(
      'NetSuite API returned status 400: USER_ERROR: Please enter value(s) for: Category',
    );
  });

  it('says that a record may be there when NetSuite broke while it wrote it', async () => {
    const broken = { title: 'Unexpected error', status: 500, 'o:errorDetails': [] };
    stubWrite((_url, init) =>
      init?.method === 'PUT' ? jsonResponse(broken, 500) : new Response('<h1>', { status: 502 }),
    );
    const client = buildClient();
    const write = client.upsertRecord('vendorPayment', 'x', {});
    await expect(write).rejects.toBeInstanceOf(NetSuiteUnansweredError);
    await expect(write).rejects.toThrow('NetSuite API returned status 500: Unexpected error');
    // reading changes nothing, so there it is no more than a failure
    await expect(client.recordExists('vendorPayment', '1')).rejects.toBeInstanceOf(
      NetSuiteRequestError,
    );
  });
});

describe('the token request', () => {
  it('is addressed to the account token URL', () => {
    expect(netSuiteTokenUrl('TSTDRV1234567')).toBe(
      'https://tstdrv1234567.suitetalk.api.netsuite.com/services/rest/auth/oauth2/v1/token',
    );
  });
});

describe('NetSuite concurrency limit', () => {
  it('retries a request NetSuite refused with 429', async () => {
    vi.useFakeTimers();
    let refusals = 2;
    const fetchMock = vi.fn(async (input: string | URL) => {
      if (String(input) === TOKEN_URL) {
        return jsonResponse({ access_token: 'access-token', expires_in: 3600 });
      }
      if (refusals-- > 0) {
        return jsonResponse({ title: 'Too Many Requests', status: 429 }, 429);
      }
      return jsonResponse({ items: [{ links: [], id: '1' }], hasMore: false, count: 1, offset: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const rows = buildClient().suiteQl('SELECT id FROM subsidiary');
    await vi.runAllTimersAsync();

    await expect(rows).resolves.toEqual([{ id: '1' }]);
    // the token, two refusals and the answer
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("gives up with NetSuite's message when the account stays busy", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) =>
        String(input) === TOKEN_URL
          ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
          : jsonResponse(
              {
                title: 'Too Many Requests',
                status: 429,
                'o:errorDetails': [
                  {
                    detail: 'Concurrent request limit exceeded.',
                    'o:errorCode': 'CONCURRENCY_LIMIT_EXCEEDED',
                  },
                ],
              },
              429,
            ),
      ),
    );

    const answer = buildClient()
      .suiteQl('SELECT id FROM subsidiary')
      .catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await answer).toMatchObject({
      message: expect.stringContaining(
        'NetSuite API returned status 429: CONCURRENCY_LIMIT_EXCEEDED',
      ),
    });
  });

  it("waits as long as NetSuite's Retry-After asks, else doubles the wait", () => {
    const withHeader = new Response(null, { status: 429, headers: { 'retry-after': '3' } });
    const without = new Response(null, { status: 429 });
    expect(retryDelayMs(withHeader, 0)).toBe(3000);
    expect(retryDelayMs(without, 0)).toBe(500);
    expect(retryDelayMs(without, 2)).toBe(2000);
  });

  it('runs no more tasks at once than its limit, in the order they came', async () => {
    const limiter = new RequestLimiter(2);
    let running = 0;
    let most = 0;
    const order: number[] = [];
    const task = (n: number) => async () => {
      running++;
      most = Math.max(most, running);
      order.push(n);
      await new Promise(resolve => setTimeout(resolve, 5));
      running--;
      return n;
    };

    const results = await Promise.all([1, 2, 3, 4, 5].map(n => limiter.run(task(n))));

    expect(results).toEqual([1, 2, 3, 4, 5]);
    expect(most).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
  });

  it('frees the slot of a task that failed', async () => {
    const limiter = new RequestLimiter(1);
    await expect(limiter.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(limiter.run(async () => 'next')).resolves.toBe('next');
  });
});
