import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TokenVerificationError, type AuthPrincipal } from '../auth/token.js';
import { vatReportData } from '../tools/__tests__/vat-report-fixtures.js';

/**
 * End-to-end integration / security tests.
 *
 * These drive the real HTTP server in-process over a loopback socket and
 * exercise the full request pipeline — routing, OAuth discovery, the 401
 * challenge, bearer verification, upstream membership resolution, per-tool
 * authorization, and the error taxonomy. Only the two true external
 * dependencies are mocked so the suite stays deterministic and service-free:
 *
 * - `verifyAccessToken` (would otherwise fetch a remote JWKS), and
 * - the upstream GraphQL client (fixtures keyed by operation name).
 *
 * Everything between — the transport, auth context, policy, and tools — is the
 * real production code.
 */

// --- Mock the Auth0 verifier: map opaque test tokens to principals. ---------
vi.mock('../auth/verifier.js', () => ({
  verifyAccessToken: vi.fn(async (token: string): Promise<AuthPrincipal> => {
    const base = {
      issuer: 'https://tenant.auth0.com/',
      audience: 'mcp-api',
      expiresAt: undefined,
    };
    if (token === 'owner-token') {
      return {
        ...base,
        subject: 'user-owner',
        scopes: ['business_owner'],
        email: 'owner@example.com',
        claims: { sub: 'user-owner' },
      };
    }
    if (token === 'viewer-token') {
      // Authenticated, but holds no roles/scopes.
      return {
        ...base,
        subject: 'user-viewer',
        scopes: [],
        email: 'viewer@example.com',
        claims: { sub: 'user-viewer' },
      };
    }
    throw new TokenVerificationError('token is invalid');
  }),
}));

// --- Mock the upstream GraphQL client with fixtures by operation. -----------
const AUTHORIZED_BUSINESS = 'aa000000-0000-4000-8000-000000000001';

function upstreamData(query: string, authorization?: string): unknown {
  if (query.includes('myMemberships')) {
    // Vary memberships by the forwarded caller so the fixture stays consistent
    // with each principal: the owner holds a business, the roleless viewer holds
    // none. (Keeps the suite honest if role gating ever moves from token scopes
    // to membership roles.)
    if (authorization === 'Bearer owner-token') {
      return {
        // Upstream payload keys, not the internal shape: `myMemberships` rows
        // arrive as `businessId` and `coerceMembership` maps them onto the
        // internal `memberBusinessId`.
        myMemberships: [
          { businessId: AUTHORIZED_BUSINESS, roleId: 'business_owner', businessName: 'Acme Ltd' },
        ],
      };
    }
    return { myMemberships: [] };
  }
  if (query.includes('allCharges')) {
    return {
      allCharges: {
        nodes: [
          {
            id: 'charge-1',
            ownerId: AUTHORIZED_BUSINESS,
            userDescription: 'Coffee supplies',
            owner: { id: AUTHORIZED_BUSINESS, name: 'Acme Ltd' },
            totalAmount: { raw: -12.5, currency: 'ILS' },
            minEventDate: '2026-01-05',
          },
        ],
        pageInfo: { totalPages: 1, totalRecords: 1, currentPage: null, pageSize: null },
      },
    };
  }
  if (query.includes('allTags')) {
    return {
      allTags: [{ id: 'tag-1', name: 'food', namePath: ['food'], ownerId: AUTHORIZED_BUSINESS }],
    };
  }
  if (query.includes('contractsByFilters')) {
    return {
      contractsByFilters: [
        {
          id: 'contract-1',
          ownerId: AUTHORIZED_BUSINESS,
          isActive: true,
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          billingCycle: 'MONTHLY',
          documentType: 'INVOICE',
          product: null,
          plan: null,
          purchaseOrders: [],
          remarks: null,
          amount: { raw: 1000, currency: 'USD' },
          client: {
            id: 'client-1',
            originalBusiness: { id: 'client-1', name: 'Client Ltd' },
          },
        },
      ],
    };
  }
  if (query.includes('allClients')) {
    return {
      allClients: [
        {
          id: 'client-1',
          ownerId: AUTHORIZED_BUSINESS,
          emails: ['billing@client.example'],
          generatedDocumentType: 'PROFORMA',
          originalBusiness: { id: 'client-1', name: 'Client Ltd' },
          integrations: {
            hiveId: 'hive-1',
            linearId: null,
            slackChannelKey: null,
            notionId: null,
            workflowyUrl: null,
            greenInvoiceInfo: { greenInvoiceId: 'gi-1' },
          },
        },
      ],
    };
  }
  if (query.includes('allSortCodes')) {
    return {
      allSortCodes: [
        { id: `${AUTHORIZED_BUSINESS}|910`, key: 910, name: 'Revenue', ownerId: AUTHORIZED_BUSINESS, defaultIrsCode: 100 },
        // An unnamed code, and one belonging to a business the caller is not a
        // member of — the scope filter must drop the latter, not the former.
        { id: `${AUTHORIZED_BUSINESS}|920`, key: 920, name: null, ownerId: AUTHORIZED_BUSINESS, defaultIrsCode: null },
        { id: 'bb000000-0000-4000-8000-000000000002|900', key: 900, name: 'Someone else', ownerId: 'bb000000-0000-4000-8000-000000000002', defaultIrsCode: null },
      ],
    };
  }
  if (query.includes('taxCategories')) {
    return {
      taxCategories: [
        {
          id: 'tc-1',
          name: 'Income',
          ownerId: AUTHORIZED_BUSINESS,
          irsCode: 100,
          isActive: true,
          sortCode: null,
        },
      ],
    };
  }
  if (query.includes('securityHoldings')) {
    return {
      securityHoldings: [
        {
          id: 'sec-biz-1',
          security: {
            ownerId: AUTHORIZED_BUSINESS,
            isin: 'US67066G1040',
            symbol: 'NVDA',
            engName: 'NVIDIA Corp',
            hebName: null,
            exchange: 'NASDAQ',
            currencyCode: 'USD',
            isEtf: false,
            identifiers: [{ type: 'POALIM_SECURITY_KEY', value: '1100001' }],
          },
          position: {
            quantity: 400,
            averageCost: { raw: 100, currency: 'USD' },
            totalBought: { raw: 40000, currency: 'USD' },
            totalSold: { raw: 0, currency: 'USD' },
            historyStartDate: '2023-02-02',
            lastExecutionDate: '2026-06-01',
          },
        },
      ],
    };
  }
  if (query.includes('securityExecutions')) {
    return {
      securityExecutions: {
        pageInfo: { totalPages: 1, totalRecords: 1 },
        nodes: [
          {
            securityBusiness: {
              id: 'sec-biz-1',
              ownerId: AUTHORIZED_BUSINESS,
              isin: 'US67066G1040',
              symbol: 'NVDA',
            },
            execution: {
              id: 'exec-1',
              tradeDate: '2026-05-01',
              valueDate: '2026-05-03',
              tradeType: 'BUY',
              transactionType: 'BUY',
              paymentType: null,
              quantity: 10,
              tradePrice: 100,
              netValue: { raw: -1000, currency: 'USD' },
              tradeCommission: { raw: 5, currency: 'USD' },
              israelTaxValue: null,
              foreignTaxValue: null,
              israelTaxValueByPayments: null,
              capitalTaxValue: null,
            },
          },
        ],
      },
    };
  }
  if (query.includes('transactionsForBalanceReport')) {
    return {
      transactionsForBalanceReport: [
        {
          id: 'row-1',
          chargeId: 'charge-1',
          date: '2026-01-05',
          isFee: false,
          description: 'Opening balance',
          amount: { raw: 100, currency: 'ILS' },
        },
      ],
    };
  }
  if (query.includes('vatReport(')) {
    return vatReportData();
  }
  if (query.includes('batchUpdateChargesTags')) {
    return {
      batchUpdateChargesTags: {
        __typename: 'BatchUpdateChargesTagsSuccessfulResult',
        charges: [{ id: 'charge-1', tags: [{ id: 'tag-1', name: 'travel' }] }],
      },
    };
  }
  if (query.includes('batchUploadDocuments')) {
    return {
      batchUploadDocuments: [
        {
          __typename: 'UploadDocumentSuccessfulResult',
          document: { id: 'doc-1', documentType: 'INVOICE' },
        },
      ],
    };
  }
  throw new Error(`unexpected upstream query: ${query}`);
}

/**
 * Records the business scope forwarded on each upstream call, so the e2e can
 * assert that tool calls carry `x-business-scope` while the membership
 * bootstrap — the query that *discovers* the scope — carries none.
 */
const forwardedScopes: Array<{ query: string; businessScope?: readonly string[] }> = [];

type UpstreamCall = (
  request: { query: string },
  context: { authorization?: string; businessScope?: readonly string[] },
) => Promise<unknown>;

const record: UpstreamCall = async (request, context) => {
  forwardedScopes.push({ query: request.query, businessScope: context.businessScope });
  return upstreamData(request.query, context.authorization);
};

const fakeUpstreamClient = {
  query: vi.fn(record),
  mutate: vi.fn(record),
  // The real signature takes `(request, files, context)`; the files are asserted
  // in the unit suites, so here the third argument is what matters.
  mutateMultipart: vi.fn(
    async (
      request: { query: string },
      _files: unknown,
      context: { authorization?: string; businessScope?: readonly string[] },
    ) => record(request, context),
  ),
};

vi.mock('../upstream/default-client.js', () => ({
  getUpstreamClient: () => fakeUpstreamClient,
  resetUpstreamClient: () => {},
}));

// ---------------------------------------------------------------------------

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
  vi.stubEnv('AUTH0_ISSUER_URL', 'https://tenant.auth0.com/');
  vi.stubEnv('AUTH0_AUDIENCE', 'mcp-api');
  vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
  vi.stubEnv('MCP_ENABLED', '1');
  const { resetEnvCache } = await import('../config/env.js');
  resetEnvCache();

  const { createHttpServer } = await import('../server.js');
  server = createHttpServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close(error => (error ? reject(error) : resolve())),
  );
  const { resetEnvCache } = await import('../config/env.js');
  vi.unstubAllEnvs();
  resetEnvCache();
});

type JsonRecord = Record<string, unknown>;

async function getPath(path: string, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return res;
}

async function rpc(
  method: string,
  { params, token, id = 1 }: { params?: unknown; token?: string; id?: number | string | null } = {},
) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) }),
  });
  return res;
}

/** Call a registered tool and return its parsed structuredContent + isError. */
async function callTool(name: string, args: JsonRecord, token: string) {
  const res = await rpc('tools/call', { params: { name, arguments: args }, token });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: { isError?: boolean; structuredContent?: JsonRecord } };
  return body.result;
}

/** Every mutating tool: all hidden unless `MCP_ENABLE_WRITE_TOOLS=1`. */
const WRITE_TOOLS = [
  'accounter_mutate',
  'accounter_update_charges_tags',
  'accounter_create_tag',
  'accounter_upload_documents',
  'accounter_update_charge',
  'accounter_update_charges',
  'accounter_merge_charges',
  'accounter_update_transactions',
  'accounter_update_document',
  'accounter_delete_document',
  'accounter_create_business',
  'accounter_update_business',
  'accounter_set_transfer_beneficiary_business',
  'accounter_create_contract',
  'accounter_create_client',
  'accounter_create_tax_category',
  'accounter_create_financial_account',
  'accounter_update_admin_context',
  'accounter_create_misc_expense',
  'accounter_update_misc_expense',
  'accounter_delete_misc_expense',
  'accounter_regenerate_ledger',
];

describe('discovery and the 401 challenge', () => {
  it('serves health without auth', async () => {
    const res = await getPath('/health');
    expect(res.status).toBe(200);
    expect(((await res.json()) as JsonRecord).status).toBe('ok');
  });

  it('serves OAuth protected-resource metadata', async () => {
    const res = await getPath('/.well-known/oauth-protected-resource');
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonRecord;
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://tenant.auth0.com/']);
  });

  it('serves the path-suffixed OAuth protected-resource metadata alias', async () => {
    const res = await getPath('/.well-known/oauth-protected-resource/mcp');
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonRecord;
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://tenant.auth0.com/']);
  });

  it('challenges an unauthenticated POST /mcp with 401 + resource_metadata pointer', async () => {
    const res = await rpc('tools/list');
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it('rejects an invalid token with 401 + error="invalid_token"', async () => {
    const res = await rpc('tools/list', { token: 'garbage' });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });
});

describe('authenticated tool invocation', () => {
  it('initializes and lists the curated tools', async () => {
    const initRes = await rpc('initialize', { token: 'owner-token' });
    expect(initRes.status).toBe(200);
    expect(((await initRes.json()) as { result: JsonRecord }).result.protocolVersion).toBeTruthy();

    const listRes = await rpc('tools/list', { token: 'owner-token' });
    const tools = (
      (await listRes.json()) as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map(t => t.name);
    expect(tools).toEqual(
      expect.arrayContaining([
        'accounter_list_business_memberships',
        'accounter_list_businesses',
        'accounter_search_charges',
        'accounter_list_tags',
        'accounter_list_tax_categories',
        'accounter_list_sort_codes',
        'accounter_balance_report',
        'accounter_vat_report',
        'accounter_list_security_holdings',
        'accounter_get_security_executions',
        'accounter_get_account_balances',
        'accounter_list_financial_accounts',
        'accounter_get_business_details',
        'accounter_list_clients',
      ]),
    );
    // The schema-native tools lead the list, the per-capability tools follow in their own
    // order, and the internal smoke tool is not advertised.
    expect(tools.slice(0, 4)).toEqual([
      'accounter_search',
      'accounter_query',
      'accounter_feedback',
      'accounter_list_business_memberships',
    ]);
    expect(tools).not.toContain('accounter_smoke_ping');
    // MCP_ENABLE_WRITE_TOOLS is unset here, which is the default a deployment
    // upgrades into: the write tools must not appear.
    for (const writeTool of WRITE_TOOLS) {
      expect(tools).not.toContain(writeTool);
    }
  });

  it('lists clients with their integrations flattened and scoped to the caller', async () => {
    const result = await callTool('accounter_list_clients', {}, 'owner-token');
    expect(result.isError).toBeUndefined();
    const { clients, scope } = result.structuredContent as {
      clients: Array<{
        businessId: string;
        name: string;
        ownerId: string;
        emails: string[];
        generatedDocumentType: string;
        integrations: Record<string, string>;
      }>;
      scope: { memberBusinessIds: string[] };
    };

    expect(clients).toHaveLength(1);
    expect(clients[0].businessId).toBe('client-1');
    expect(clients[0].name).toBe('Client Ltd');
    expect(clients[0].ownerId).toBe(AUTHORIZED_BUSINESS);
    expect(clients[0].emails).toEqual(['billing@client.example']);
    expect(clients[0].generatedDocumentType).toBe('PROFORMA');
    // Green Invoice's id is flattened up out of its nested wrapper, and the five
    // unconfigured integrations are absent rather than null.
    expect(clients[0].integrations).toEqual({ greenInvoiceId: 'gi-1', hiveId: 'hive-1' });
    expect(scope.memberBusinessIds).toEqual([AUTHORIZED_BUSINESS]);
  });

  it('lists sort codes in key order, scoped to the caller', async () => {
    const result = await callTool('accounter_list_sort_codes', {}, 'owner-token');
    expect(result.isError).toBeUndefined();
    const { sortCodes, scope } = result.structuredContent as {
      sortCodes: Array<{ key: number; name: string | null; ownerId: string; defaultIrsCode: number | null }>;
      scope: { memberBusinessIds: string[] };
    };

    // The third fixture row belongs to another business: RLS would normally not
    // have returned it at all, and the tool's own owner filter is what makes
    // that a guarantee rather than an assumption.
    expect(sortCodes.map(row => row.key)).toEqual([910, 920]);
    expect(sortCodes[0].name).toBe('Revenue');
    expect(sortCodes[0].defaultIrsCode).toBe(100);
    expect(sortCodes[1].name).toBeNull();
    expect(sortCodes.every(row => row.ownerId === AUTHORIZED_BUSINESS)).toBe(true);
    expect(scope.memberBusinessIds).toEqual([AUTHORIZED_BUSINESS]);
  });

  // The whole reason this tool sits ahead of contracts: the id it returns is the
  // one the contracts filter takes, with no translation in between.
  it('returns client ids that feed straight into the contracts filter', async () => {
    const listed = await callTool('accounter_list_clients', {}, 'owner-token');
    const { clients } = listed.structuredContent as { clients: Array<{ businessId: string }> };

    const contracts = await callTool(
      'accounter_get_contracts',
      { clientIds: [clients[0].businessId] },
      'owner-token',
    );
    expect(contracts.isError).toBeUndefined();
    const { contracts: rows } = contracts.structuredContent as {
      contracts: Array<{ client: { businessId: string } }>;
    };
    expect(rows[0].client.businessId).toBe(clients[0].businessId);
  });

  it('rejects a write tool as unknown while writes are disabled', async () => {
    const res = await rpc('tools/call', {
      params: {
        name: 'accounter_update_charges_tags',
        arguments: { chargeIds: ['charge-1'], addTagIds: ['tag-1'] },
      },
      token: 'owner-token',
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { error?: { message: string } };
    // Indistinguishable from a nonexistent tool — a disabled capability must not
    // announce itself as merely switched off.
    expect(body.error?.message).toMatch(/Unknown tool/);
  });

  it('runs a charges search scoped to the caller and returns structured results', async () => {
    const result = await callTool('accounter_search_charges', { fromDate: '2026-01-01' }, 'owner-token');
    expect(result.isError).toBeUndefined();
    const { charges, scope } = result.structuredContent as {
      charges: Array<{ id: string; ownerId: string | null; ownerName: string | null }>;
      scope: { memberBusinessIds: string[] };
    };
    expect(charges).toHaveLength(1);
    expect(charges[0].id).toBe('charge-1');
    // Rows are owner-tagged and the response echoes the effective scope.
    expect(charges[0].ownerId).toBe(AUTHORIZED_BUSINESS);
    expect(charges[0].ownerName).toBe('Acme Ltd');
    expect(scope).toEqual({ memberBusinessIds: [AUTHORIZED_BUSINESS] });
  });

  it('runs the securities portfolio over the wire, subtotalled and caveated', async () => {
    const result = await callTool('accounter_list_security_holdings', {}, 'owner-token');
    expect(result.isError).toBeUndefined();
    const { holdings, byCurrency, caveats, scope } = result.structuredContent as {
      holdings: Array<{ securityBusinessId: string; ownerId: string; isin: string }>;
      byCurrency: Array<{ currency: string; securityCount: number; totalBought: number }>;
      caveats: string[];
      scope: { memberBusinessIds: string[] };
    };

    expect(holdings).toHaveLength(1);
    expect(holdings[0].securityBusinessId).toBe('sec-biz-1');
    expect(holdings[0].ownerId).toBe(AUTHORIZED_BUSINESS);
    expect(holdings[0].isin).toBe('US67066G1040');
    // The only valid total, and the reason it is computed server-side.
    expect(byCurrency).toEqual([
      { currency: 'USD', securityCount: 1, totalBought: 40000, totalSold: 0 },
    ]);
    expect(caveats.length).toBeGreaterThan(0);
    expect(scope).toEqual({ memberBusinessIds: [AUTHORIZED_BUSINESS] });
  });

  it('runs the securities execution history over the wire, 1-based', async () => {
    const result = await callTool(
      'accounter_get_security_executions',
      { isins: ['US67066G1040'] },
      'owner-token',
    );
    expect(result.isError).toBeUndefined();
    const { executions, pagination, scope } = result.structuredContent as {
      executions: Array<{ executionId: string; securityBusinessId: string; tradeType: string }>;
      pagination: { page: number; totalPages: number; hasNextPage: boolean };
      scope: { memberBusinessIds: string[] };
    };

    expect(executions).toHaveLength(1);
    expect(executions[0]).toMatchObject({
      executionId: 'exec-1',
      securityBusinessId: 'sec-biz-1',
      tradeType: 'BUY',
    });
    // The tool speaks 1-based pages even though upstream is 0-based.
    expect(pagination).toMatchObject({ page: 1, totalPages: 1, hasNextPage: false });
    expect(scope).toEqual({ memberBusinessIds: [AUTHORIZED_BUSINESS] });
  });

  it('forwards x-business-scope on tool calls but never on the membership bootstrap', async () => {
    forwardedScopes.length = 0;
    await callTool('accounter_list_tags', {}, 'owner-token');

    const bootstrap = forwardedScopes.filter(c => c.query.includes('myMemberships'));
    const toolCalls = forwardedScopes.filter(c => !c.query.includes('myMemberships'));

    expect(bootstrap.length).toBeGreaterThan(0);
    // Scoping the scope-discovery query would be circular; it must stay unscoped.
    for (const call of bootstrap) {
      expect(call.businessScope).toBeUndefined();
    }
    expect(toolCalls.length).toBeGreaterThan(0);
    for (const call of toolCalls) {
      expect(call.businessScope).toEqual([AUTHORIZED_BUSINESS]);
    }
  });

  it('lists the caller businesses without any upstream call', async () => {
    forwardedScopes.length = 0;
    const result = await callTool('accounter_list_business_memberships', {}, 'owner-token');

    const { businesses } = result.structuredContent as {
      businesses: Array<{ memberBusinessId: string; name: string | null; role: string }>;
    };
    expect(businesses).toEqual([
      { memberBusinessId: AUTHORIZED_BUSINESS, name: 'Acme Ltd', role: 'business_owner' },
    ]);
    // Only the membership bootstrap talks upstream; the handler itself is pure.
    expect(forwardedScopes.every(c => c.query.includes('myMemberships'))).toBe(true);
  });

  it('runs a role-gated balance report for a caller who holds the role', async () => {
    const result = await callTool(
      'accounter_balance_report',
      { memberBusinessId: AUTHORIZED_BUSINESS, fromDate: '2026-01-01', toDate: '2026-01-31' },
      'owner-token',
    );
    expect(result.isError).toBeUndefined();
    const { rows } = result.structuredContent as { rows: unknown[] };
    expect(rows).toHaveLength(1);
  });

  it('runs the VAT report as a long-running read for a caller who holds the role', async () => {
    fakeUpstreamClient.query.mockClear();
    const result = await callTool(
      'accounter_vat_report',
      { memberBusinessId: AUTHORIZED_BUSINESS, month: '2026-03', section: 'expenses' },
      'owner-token',
    );
    expect(result.isError).toBeUndefined();
    const structured = result.structuredContent as {
      expenses: unknown[];
      counts: Record<string, number>;
    };
    expect(structured.expenses).toHaveLength(1);
    expect(structured.counts).toEqual({ income: 1, expenses: 1, missingInfo: 1 });

    const vatCall = fakeUpstreamClient.query.mock.calls.find(([request]) =>
      request.query.includes('vatReport('),
    );
    expect(vatCall).toBeDefined();
    // The third argument is the per-call options the real client takes.
    expect((vatCall as unknown[])[2]).toEqual({ longRunning: true });
  });
});

describe('tenant isolation and authorization', () => {
  it('denies a charges search narrowed to a business outside the memberships', async () => {
    const result = await callTool(
      'accounter_search_charges',
      { memberBusinessIds: ['bb000000-0000-4000-8000-000000000999'] },
      'owner-token',
    );
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });

  it('denies a role-gated tool to an authenticated caller without the role', async () => {
    const result = await callTool(
      'accounter_balance_report',
      { memberBusinessId: AUTHORIZED_BUSINESS, fromDate: '2026-01-01', toDate: '2026-01-31' },
      'viewer-token',
    );
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('AUTHORIZATION_ERROR');
  });
});

describe('malformed input and error taxonomy', () => {
  it('maps an unknown tool-input field to a VALIDATION_ERROR with issues', async () => {
    const result = await callTool('accounter_search_charges', { bogusField: true }, 'owner-token');
    expect(result.isError).toBe(true);
    const structured = result.structuredContent as { code: string; issues?: unknown[] };
    expect(structured.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(structured.issues)).toBe(true);
  });

  it('maps an impossible calendar date to a VALIDATION_ERROR', async () => {
    const result = await callTool('accounter_search_charges', { toDate: '2026-02-31' }, 'owner-token');
    expect(result.isError).toBe(true);
    expect((result.structuredContent as { code: string }).code).toBe('VALIDATION_ERROR');
  });

  it('maps a non-existent tool name to a JSON-RPC InvalidParams error', async () => {
    const res = await rpc('tools/call', {
      params: { name: 'accounter_not_a_tool', arguments: {} },
      token: 'owner-token',
    });
    const body = (await res.json()) as { error?: { code: number; message: string } };
    expect(body.error?.code).toBe(-32602);
    expect(body.error?.message).toContain('Unknown tool');
  });

  it('maps invalid JSON to a JSON-RPC ParseError', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token' },
      body: '{ not json',
    });
    const body = (await res.json()) as { error?: { code: number } };
    expect(body.error?.code).toBe(-32700);
  });
});

/**
 * The write tools, on a server started with `MCP_ENABLE_WRITE_TOOLS=1`.
 *
 * A second server is spun up rather than flipping the flag on the shared one:
 * the config is memoized per process, and the default-off case above is exactly
 * what the rest of this file must keep asserting.
 */
describe('write tools with MCP_ENABLE_WRITE_TOOLS=1', () => {
  let writeServer: Server;
  let writeBaseUrl: string;

  beforeAll(async () => {
    vi.stubEnv('MCP_ENABLE_WRITE_TOOLS', '1');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();

    const { createHttpServer } = await import('../server.js');
    writeServer = createHttpServer();
    await new Promise<void>(resolve => writeServer.listen(0, '127.0.0.1', resolve));
    const { port } = writeServer.address() as AddressInfo;
    writeBaseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      writeServer.close(error => (error ? reject(error) : resolve())),
    );
    // Restore the default so nothing after this block inherits write access.
    vi.stubEnv('MCP_ENABLE_WRITE_TOOLS', '0');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();
  });

  async function writeRpc(method: string, params: unknown, token = 'owner-token') {
    const res = await fetch(`${writeBaseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as {
      result?: { isError?: boolean; structuredContent?: JsonRecord };
      error?: { message: string };
    };
  }

  it('advertises both write tools, after the read tools', async () => {
    const res = await fetch(`${writeBaseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    const tools = (
      (await res.json()) as { result: { tools: Array<{ name: string }> } }
    ).result.tools.map(t => t.name);

    for (const writeTool of WRITE_TOOLS) {
      expect(tools).toContain(writeTool);
    }
    // Reads still lead: a tool that changes data should not be the first thing
    // the model reaches for.
    expect(tools.indexOf('accounter_update_charges_tags')).toBeGreaterThan(
      tools.indexOf('accounter_search_charges'),
    );
  });

  it('updates charge tags end to end', async () => {
    const body = await writeRpc('tools/call', {
      name: 'accounter_update_charges_tags',
      arguments: { chargeIds: ['charge-1'], addTagIds: ['tag-1'] },
    });

    expect(body.result?.isError).toBeUndefined();
    const structured = body.result?.structuredContent as JsonRecord;
    expect(structured.ok).toBe(true);
    expect(structured.action).toBe('update_charges_tags');
    expect(structured.updatedCount).toBe(1);
    expect(fakeUpstreamClient.mutate).toHaveBeenCalled();
    // The write is scoped to the caller's single membership.
    expect(structured.scope).toEqual({ memberBusinessIds: [AUTHORIZED_BUSINESS] });
  });

  it('uploads a document to an existing charge', async () => {
    const body = await writeRpc('tools/call', {
      name: 'accounter_upload_documents',
      arguments: {
        chargeId: 'charge-1',
        documents: [
          { filename: 'invoice.pdf', mimeType: 'application/pdf', contentBase64: 'aGVsbG8=' },
        ],
      },
    });

    expect(body.result?.isError).toBeUndefined();
    const structured = body.result?.structuredContent as JsonRecord;
    expect(structured.ok).toBe(true);
    expect(structured.uploadedCount).toBe(1);
    expect(structured.failedCount).toBe(0);
    expect(structured.isSensitive).toBe(false);
    expect(fakeUpstreamClient.mutateMultipart).toHaveBeenCalled();
  });

  it('denies a write to a caller with no memberships', async () => {
    const body = await writeRpc(
      'tools/call',
      {
        name: 'accounter_update_charges_tags',
        arguments: { chargeIds: ['charge-1'], addTagIds: ['tag-1'] },
      },
      'viewer-token',
    );

    expect(body.result?.isError).toBe(true);
    expect((body.result?.structuredContent as JsonRecord).code).toBe('AUTHORIZATION_ERROR');
  });
});
