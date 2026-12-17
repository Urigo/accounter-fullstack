import { constants, createVerify, generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NetSuitePayload } from '../../../provider-credentials/helpers/payload-schemas.js';
import type { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import {
  buildClientAssertion,
  MAX_PAGES,
  netSuiteHost,
  NetSuiteClientProvider,
  netSuiteTokenUrl,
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

  it('reads an expense report with its lines', async () => {
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input) === TOKEN_URL
        ? jsonResponse({ access_token: 'access-token', expires_in: 3600 })
        : jsonResponse({
            id: '37226',
            expense: {
              items: [{ line: '1', amount: 312, category: { id: '19', refName: 'Car rental' } }],
            },
          }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const report = await buildClient().getExpenseReport('37226');

    expect(report.expense?.items).toEqual([
      { line: 1, amount: 312, category: { id: '19', refName: 'Car rental' } },
    ]);
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      'https://1234567-sb1.suitetalk.api.netsuite.com/services/rest/record/v1/expenseReport/37226?expandSubResources=true',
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

    const rows = buildClient().suiteQl('SELECT id FROM subsidiary');
    const assertion = expect(rows).rejects.toThrow(
      'NetSuite API returned status 429: CONCURRENCY_LIMIT_EXCEEDED',
    );
    await vi.runAllTimersAsync();
    await assertion;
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
