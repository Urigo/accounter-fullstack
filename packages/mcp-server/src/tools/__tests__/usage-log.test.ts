import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { Metrics } from '../../observability/metrics.js';
import { RateLimiter } from '../../rate-limit/limiter.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { SEARCH_CHARGES_TOOL_NAME, searchChargesTool } from '../charges.js';
import {
  DOCUMENT_SOURCE_COUNTER,
  DOCUMENT_TARGET_COUNTER,
  uploadDocumentsTool,
} from '../documents-write.js';
import { executeRegisteredTool, TOOL_CALL_EVENT } from '../execute.js';
import { toolRegistry } from '../registry-instance.js';
import { updateChargesTagsTool } from '../tags-write.js';
import { explainTerminologyTool } from '../terminology.js';
import type { ToolDefinition, ToolResult } from '../registry.js';
import { vatReportData } from './vat-report-fixtures.js';

/**
 * The cross-cutting guard for usage logging: iterate the *production registry*
 * rather than a hand-listed set, so a tool added later cannot silently ship
 * without a usage log line.
 *
 * This is the only record of which tool a caller reached for — every MCP call is
 * the same `POST /mcp`, so the per-request logs in `server.ts` cannot tell one
 * tool from another.
 */

const B1 = 'aa000000-0000-4000-8000-000000000001';
const B2 = 'aa000000-0000-4000-8000-000000000002';

const PRINCIPAL: AuthPrincipal = {
  subject: 'user-1',
  issuer: 'https://tenant.auth0.com/',
  audience: 'aud',
  scopes: [],
  email: null,
  expiresAt: undefined,
  claims: { sub: 'user-1' },
};

function authContext(): McpAuthContext {
  return buildAuthContext(PRINCIPAL, [
    { memberBusinessId: B1, roleId: 'business_owner' },
    { memberBusinessId: B2, roleId: 'business_owner' },
  ]);
}

/** Upstream payloads keyed by the operation each tool issues. */
function miscExpenseFixture() {
  return {
    id: 'm1',
    chargeId: 'c1',
    amount: { raw: 10, currency: 'USD' },
    creditor: { id: 'b1', name: 'Vendor' },
    debtor: { id: 'b2', name: 'Bank' },
    description: 'fee',
    invoiceDate: '2026-10-28',
    valueDate: '2026-10-27T00:00:00.000Z',
  };
}

function dataFor(query: string): unknown {
  if (query.includes('McpUncategorizedTransactionGroups')) {
    return {
      uncategorizedTransactionGroups: {
        totalGroups: 1,
        totalTransactions: 2,
        groups: [
          {
            key: 'acme #',
            sampleDescription: 'ACME 1234',
            transactionCount: 2,
            chargeCount: 2,
            totals: [{ currency: 'ILS', amount: -10, transactionCount: 2 }],
            minEventDate: '2026-01-01',
            maxEventDate: '2026-02-01',
            transactionIds: ['t1', 't2'],
            chargeIds: ['c1', 'c2'],
          },
        ],
      },
    };
  }
  if (query.includes('mutation McpBatchUpdateChargesFields')) {
    return {
      updateChargesFields: {
        __typename: 'BatchUpdateChargesSuccessfulResult',
        charges: [
          {
            __typename: 'CommonCharge',
            id: 'c1',
            userDescription: 'x',
            optionalDocuments: null,
            optionalVAT: null,
            counterparty: null,
            tags: [],
            metadata: { transactionsCount: 1, documentsCount: 1, invalidLedger: 'VALID' },
          },
        ],
      },
    };
  }
  if (query.includes('mutation McpUpdateCharge')) {
    return {
      updateCharge: {
        __typename: 'UpdateChargeSuccessfulResult',
        charge: {
          __typename: 'CommonCharge',
          id: 'c1',
          userDescription: 'x',
          optionalDocuments: null,
          optionalVAT: null,
          counterparty: null,
          tags: [],
          metadata: { transactionsCount: 1, documentsCount: 1, invalidLedger: 'VALID' },
        },
      },
    };
  }
  if (query.includes('mutation McpMergeCharges')) {
    return {
      mergeCharges: {
        __typename: 'MergeChargeSuccessfulResult',
        charge: {
          __typename: 'CommonCharge',
          id: 'c1',
          userDescription: 'x',
          optionalDocuments: null,
          optionalVAT: null,
          counterparty: null,
          tags: [],
          metadata: { transactionsCount: 1, documentsCount: 1, invalidLedger: 'VALID' },
        },
      },
    };
  }
  if (query.includes('updateTransactions')) {
    return {
      updateTransactions: {
        __typename: 'UpdatedTransactionsSuccessfulResult',
        transactions: [{ id: 't1', chargeId: 'c1', isFee: false, counterparty: null }],
        deletedChargeIds: [],
      },
    };
  }
  if (query.includes('mutation McpUpdateDocument')) {
    return {
      updateDocument: {
        __typename: 'UpdateDocumentSuccessfulResult',
        deletedChargeId: null,
        document: { id: 'd1', documentType: 'RECEIPT', charge: { id: 'c1' } },
      },
    };
  }
  if (query.includes('deleteDocument')) {
    return { deleteDocument: { success: true, chargeId: 'c1', deletedChargeId: null } };
  }
  if (query.includes('updateBusiness(')) {
    return {
      updateBusiness: {
        __typename: 'LtdFinancialEntity',
        id: 'b-1',
        name: 'Vendor',
        city: 'Seattle',
        isActive: true,
        country: { code: 'USA' },
      },
    };
  }
  if (query.includes('mutation McpCreateTag')) return { addTag: true };
  if (query.includes('insertTaxCategory(')) {
    return {
      insertTaxCategory: {
        id: 'tc-new',
        name: 'Bank 1 USD',
        ownerId: B1,
        irsCode: 7120,
        isActive: true,
        taxExcluded: false,
        sortCode: { key: 110, name: 'Banks' },
      },
    };
  }
  if (query.includes('financialAccountsByOwner(')) return { financialAccountsByOwner: [] };
  if (query.includes('createFinancialAccount(')) {
    return {
      createFinancialAccount: {
        __typename: 'BankFinancialAccount',
        id: 'fa-new',
        name: 'Bank 1',
        number: '100001',
        type: 'BANK_ACCOUNT',
        privateOrBusiness: 'BUSINESS',
        accountTaxCategories: [],
        bankNumber: 0,
        branchNumber: 0,
        iban: null,
        swiftCode: null,
      },
    };
  }
  if (query.includes('mutation McpInsertMiscExpense')) {
    return { insertMiscExpense: miscExpenseFixture() };
  }
  if (query.includes('mutation McpUpdateMiscExpense')) {
    return { updateMiscExpense: miscExpenseFixture() };
  }
  if (query.includes('mutation McpDeleteMiscExpense')) return { deleteMiscExpense: true };
  if (query.includes('query McpMiscExpenseCharge')) {
    return { node: { __typename: 'CommonCharge', id: 'c1', miscExpenses: [miscExpenseFixture()] } };
  }
  if (query.includes('query McpGetMiscExpenses')) {
    return {
      nodes: [
        { __typename: 'CommonCharge', id: 'c1', owner: { id: B1 }, miscExpenses: [miscExpenseFixture()] },
      ],
    };
  }
  if (query.includes('mutation McpRegenerateLedgerRecords')) {
    return { regenerateLedgerRecords: [{ __typename: 'Ledger' }] };
  }
  if (query.includes('query McpLedgerState')) {
    return {
      nodes: [
        {
          __typename: 'CommonCharge',
          id: 'c1',
          metadata: { ledgerCount: 2, invalidLedger: 'VALID' },
          ledger: { balance: { isBalanced: true, unbalancedEntities: [] }, validate: { isValid: true, errors: [] } },
        },
      ],
    };
  }
  if (query.includes('updateAdminContext(')) {
    return { updateAdminContext: { id: B1, ownerId: B1, swiftBusiness: { id: 'b-1', name: 'Swift' } } };
  }
  if (query.includes('insertNewBusiness')) {
    return {
      insertNewBusiness: {
        __typename: 'LtdFinancialEntity',
        id: 'b-new',
        name: 'Vendor',
        hebrewName: null,
        website: null,
        country: { code: 'USA' },
      },
    };
  }
  if (query.includes('createContract')) {
    return {
      createContract: {
        id: 'k1',
        ownerId: B1,
        isActive: true,
        startDate: '2026-11-01',
        endDate: '2028-10-31',
        billingCycle: 'ANNUAL',
        documentType: 'PROFORMA',
        product: 'HIVE',
        plan: 'ENTERPRISE',
        purchaseOrders: [],
        remarks: null,
        msCloud: null,
        operationsLimit: 0,
        amount: { raw: 100000, currency: 'USD' },
        client: { id: 'b1', originalBusiness: { id: 'b1', name: 'Vendor' } },
      },
    };
  }
  if (query.includes('insertClient')) {
    return {
      insertClient: {
        __typename: 'Client',
        id: 'b1',
        ownerId: B1,
        emails: [],
        generatedDocumentType: 'PROFORMA',
        originalBusiness: { id: 'b1', name: 'Vendor' },
        integrations: { greenInvoiceInfo: { greenInvoiceId: 'gi-1' } },
      },
    };
  }
  if (query.includes('businesses(')) {
    return { businesses: [{ id: 'b1', name: 'Vendor', isClient: false, clientInfo: null }] };
  }
  if (query.includes('allCharges')) {
    return {
      allCharges: {
        nodes: [],
        pageInfo: { totalPages: 1, totalRecords: 0, currentPage: 1, pageSize: 25 },
      },
    };
  }
  if (query.includes('chargesByIDs')) return { chargesByIDs: [] };
  if (query.includes('transactionsByIDs')) return { transactionsByIDs: [] };
  if (query.includes('documentsByIds')) return { documentsByIds: [] };
  if (query.includes('allTags')) return { allTags: [] };
  if (query.includes('allClients')) return { allClients: [] };
  if (query.includes('securityHoldings')) return { securityHoldings: [] };
  if (query.includes('financialAccountBalances')) return { financialAccountBalances: [] };
  if (query.includes('financialAccountsByOwner')) return { financialAccountsByOwner: [] };
  if (query.includes('McpGetBusinessDetails')) return { businesses: [] };
  if (query.includes('McpListTransferBeneficiaries')) return { bankTransferBeneficiaries: [] };
  if (query.includes('mutation McpSetTransferBeneficiaryBusiness'))
    return { setBankTransferBeneficiaryBusiness: { id: 'tb1', ownerId: 'b1', name: 'EXAMPLE SUPPLIER GMBH', account: null, business: null } };
  if (query.includes('securityExecutions')) {
    return { securityExecutions: { nodes: [], pageInfo: { totalPages: 0, totalRecords: 0 } } };
  }
  if (query.includes('batchUpdateChargesTags')) {
    return {
      batchUpdateChargesTags: {
        __typename: 'BatchUpdateChargesTagsSuccessfulResult',
        charges: [{ id: 'c1', tags: [{ id: 't1', name: 'travel' }] }],
      },
    };
  }
  if (query.includes('batchUploadDocumentsFromUrls')) {
    return {
      batchUploadDocumentsFromUrls: [
        {
          __typename: 'UploadDocumentSuccessfulResult',
          document: { id: 'd1', documentType: 'INVOICE' },
        },
      ],
    };
  }
  if (query.includes('taxCategories')) return { taxCategories: [] };
  if (query.includes('allBusinesses')) return { allBusinesses: { nodes: [] } };
  if (query.includes('transactionsForBalanceReport')) return { transactionsForBalanceReport: [] };
  if (query.includes('vatReport(')) return vatReportData();
  return {};
}

function client() {
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { query: string };
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: dataFor(body.query) }),
    } as unknown as Response;
  });
  return new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

/** Minimal valid arguments per tool; everything else is optional. */
const ARGS_BY_TOOL: Record<string, unknown> = {
  accounter_balance_report: { memberBusinessId: B1, fromDate: '2026-01-01', toDate: '2026-03-01' },
  accounter_vat_report: { memberBusinessId: B1, month: '2026-03', section: 'income' },
  accounter_get_charges: { chargeIds: ['c1'] },
  accounter_get_transactions: { transactionIds: ['t1'] },
  accounter_get_documents: { documentIds: ['d1'] },
  accounter_get_business_details: { businessIds: ['b1'] },
  accounter_list_transfer_beneficiaries: {},
  accounter_set_transfer_beneficiary_business: {
    memberBusinessId: B1,
    beneficiaryId: 'tb1',
    businessId: 'biz-1',
  },
  // The write tools need a resolved single write target and real arguments; `{}`
  // would only ever exercise the validation-rejection path.
  accounter_update_charges_tags: { memberBusinessId: B1, chargeIds: ['c1'], addTagIds: ['t1'] },
  // The URL branch keeps this a plain JSON mutation, which is what the shared
  // fake upstream here speaks; the multipart branch has its own coverage in
  // `documents-write.test.ts`.
  accounter_upload_documents: {
    memberBusinessId: B1,
    chargeId: 'c1',
    documentUrls: ['https://example.com/invoice.pdf?token=hunter2'],
  },
  accounter_update_charge: { memberBusinessId: B1, chargeId: 'c1', userDescription: 'x' },
  accounter_list_uncategorized_transaction_groups: { memberBusinessId: B1 },
  accounter_update_charges: {
    memberBusinessId: B1,
    updates: [{ chargeId: 'c1', userDescription: 'x' }],
  },
  accounter_merge_charges: { memberBusinessId: B1, baseChargeId: 'c1', chargeIdsToMerge: ['c2'] },
  accounter_update_transactions: { memberBusinessId: B1, transactionIds: ['t1'], counterpartyId: 'b1' },
  accounter_update_document: { memberBusinessId: B1, documentId: 'd1', chargeId: 'c1' },
  accounter_delete_document: { memberBusinessId: B1, documentId: 'd1' },
  accounter_create_business: { memberBusinessId: B1, name: 'Vendor', country: 'USA' },
  accounter_update_business: { memberBusinessId: B1, businessId: 'b-1', city: 'Seattle' },
  accounter_create_tag: { memberBusinessId: B1, name: 'Groceries' },
  accounter_create_contract: {
    memberBusinessId: B1,
    clientId: 'b1',
    startDate: '2026-11-01',
    endDate: '2028-10-31',
    amount: { value: 100000, currency: 'USD' },
    billingCycle: 'ANNUAL',
    documentType: 'PROFORMA',
  },
  accounter_create_client: { memberBusinessId: B1, businessId: 'b1', generatedDocumentType: 'PROFORMA' },  accounter_create_tax_category: { memberBusinessId: B1, name: 'Bank 1 USD', sortCode: 110 },
  accounter_create_financial_account: {
    memberBusinessId: B1,
    number: '100001',
    name: 'Bank 1',
    type: 'BANK_ACCOUNT',
    privateOrBusiness: 'BUSINESS',
    bankAccountDetails: { bankNumber: 0, branchNumber: 0 },
  },
  accounter_update_admin_context: { memberBusinessId: B1, swiftBusinessId: 'b-1' },
  accounter_get_misc_expenses: { chargeIds: ['c1'] },
  accounter_create_misc_expense: {
    memberBusinessId: B1,
    chargeId: 'c1',
    creditorId: 'b1',
    debtorId: 'b2',
    amount: 10,
    currency: 'USD',
    invoiceDate: '2026-10-28',
    valueDate: '2026-10-27',
  },
  accounter_update_misc_expense: {
    memberBusinessId: B1,
    chargeId: 'c1',
    miscExpenseId: 'm1',
    amount: 12,
  },
  accounter_delete_misc_expense: { memberBusinessId: B1, chargeId: 'c1', miscExpenseId: 'm1' },
  accounter_regenerate_ledger: { memberBusinessId: B1, chargeIds: ['c1'] },
};

interface UsageLine {
  event?: string;
  tool?: string;
  outcome?: string;
  userId?: string;
  correlationId?: string;
  latencyMs?: number;
  isError?: boolean;
  businessScopeSize?: number;
  [key: string]: unknown;
}

let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function usageLines(): UsageLine[] {
  return logSpy.mock.calls
    .map(call => JSON.parse(String(call[0])) as UsageLine)
    .filter(entry => entry.event === TOOL_CALL_EVENT);
}

function usageLine(): UsageLine {
  const lines = usageLines();
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe('registry-wide usage logging', () => {
  const tools = toolRegistry.list();

  it('has tools registered (guards against an empty-registry false pass)', () => {
    expect(tools.length).toBeGreaterThan(0);
  });

  it.each(tools.map(tool => [tool.name, tool] as const))(
    '%s emits exactly one usage log line with the canonical fields',
    async (name, tool) => {
      await executeRegisteredTool({
        tool,
        rawArgs: ARGS_BY_TOOL[name] ?? {},
        auth: authContext(),
        correlationId: 'corr-1',
        client: client(),
        authorization: 'Bearer t',
        metrics: new Metrics(),
      });

      const line = usageLine();
      expect(line).toMatchObject({
        tool: name,
        outcome: 'success',
        userId: 'user-1',
        correlationId: 'corr-1',
        isError: false,
      });
      expect(typeof line.latencyMs).toBe('number');
    },
  );
});

describe('usage logging across outcomes', () => {
  it('logs a validation_error for rejected input', async () => {
    await executeRegisteredTool({
      tool: searchChargesTool,
      rawArgs: { notAField: 1 },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(usageLine()).toMatchObject({
      tool: SEARCH_CHARGES_TOOL_NAME,
      outcome: 'validation_error',
      isError: true,
    });
  });

  it('logs the sorted type/length shape of rejected arguments without their values', async () => {
    await executeRegisteredTool({
      tool: searchChargesTool,
      rawArgs: {
        zeta: 'secretvalue',
        alpha: 123,
        list: ['x', 'y', 'z'],
        nested: { b: true, a: null },
      },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    const line = usageLine();
    expect(line.argumentShape).toEqual({
      type: 'object',
      keys: {
        alpha: 'number',
        list: { type: 'array', length: 3, items: ['string'] },
        nested: { type: 'object', keys: { a: 'null', b: 'boolean' } },
        zeta: 'string',
      },
    });
    expect(JSON.stringify(line)).not.toContain('secretvalue');
  });

  it('logs an authorization_error for a caller with no memberships', async () => {
    await executeRegisteredTool({
      tool: searchChargesTool,
      rawArgs: {},
      auth: buildAuthContext(PRINCIPAL, []),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(usageLine()).toMatchObject({
      tool: SEARCH_CHARGES_TOOL_NAME,
      outcome: 'authorization_error',
      isError: true,
    });
  });

  it('logs a rate_limited outcome once the limiter trips', async () => {
    const limiter = new RateLimiter({ windowMs: 1000, max: 1 }, () => 0);
    const params = {
      tool: searchChargesTool,
      rawArgs: {},
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
      limiter,
    };
    await executeRegisteredTool(params);
    await executeRegisteredTool(params);

    const outcomes = usageLines().map(line => line.outcome);
    expect(outcomes).toEqual(['success', 'rate_limited']);
  });

  it('keeps the resolved scope on a rate-limited call, which ran no handler', async () => {
    // The scope is resolved before the limiter, so it is real and worth logging
    // even though nothing executed — unlike a rejection that never got that far.
    const limiter = new RateLimiter({ windowMs: 1000, max: 1 }, () => 0);
    const params = {
      tool: explainTerminologyTool,
      rawArgs: { terms: ['charge'] },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
      limiter,
    };
    await executeRegisteredTool(params);
    await executeRegisteredTool(params);

    const [, limited] = usageLines();
    expect(limited).toMatchObject({ outcome: 'rate_limited', businessScopeSize: 2 });
    // `observe` must not run for a call whose handler never did, or the glossary
    // would report a lookup that never happened.
    expect(limited.glossaryMode).toBeUndefined();
    expect(limited.matchedTerms).toBeUndefined();
  });

  it('omits the scope for rejections that never resolved one', async () => {
    await executeRegisteredTool({
      tool: searchChargesTool,
      rawArgs: { notAField: 1 },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(usageLine().businessScopeSize).toBeUndefined();
  });

  it('records the resolved scope size so a narrowed call is distinguishable', async () => {
    await executeRegisteredTool({
      tool: searchChargesTool,
      rawArgs: { memberBusinessIds: [B1] },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(usageLine().businessScopeSize).toBe(1);
  });
});

describe('observation failures', () => {
  /** A tool whose `observe` throws — telemetry must not break the call. */
  const brokenObserveTool: ToolDefinition = {
    ...searchChargesTool,
    name: 'broken_observe_tool',
    observe: (): never => {
      throw new Error('boom');
    },
  } as ToolDefinition;

  it('still returns the result and logs the call', async () => {
    const result: ToolResult = await executeRegisteredTool({
      tool: brokenObserveTool,
      rawArgs: {},
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(result.isError).toBeUndefined();
    expect(usageLine()).toMatchObject({ tool: 'broken_observe_tool', outcome: 'success' });
  });
});

/**
 * A write's usage line is not covered by the automatic `listShapeFields` path —
 * a write result has no `returnedCount`/`totalCount`/`truncated` — so what it
 * reports comes entirely from each tool's `observe` hook. These pin what that
 * hook may and may not say.
 */
describe('write tool usage logging', () => {
  const uploadArgs = {
    memberBusinessId: B1,
    chargeId: 'c1',
    documentUrls: ['https://example.com/invoice.pdf?token=hunter2'],
  };

  function runUpload(metrics = new Metrics()) {
    return executeRegisteredTool({
      tool: uploadDocumentsTool,
      rawArgs: uploadArgs,
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
      metrics,
    });
  }

  it('reports which branch an upload took, and what actually applied', async () => {
    await runUpload();

    expect(usageLine()).toMatchObject({
      tool: 'accounter_upload_documents',
      outcome: 'success',
      documentSource: 'urls',
      targetCharge: 'existing',
      requestedDocumentCount: 1,
      uploadedCount: 1,
      failedCount: 0,
      chargeCreated: false,
    });
  });

  it('counts the upload branch, so base64 fallbacks are visible in metrics', async () => {
    const metrics = new Metrics();
    await runUpload(metrics);

    expect(metrics.snapshot().labeledTotals[DOCUMENT_SOURCE_COUNTER]).toEqual({ urls: 1 });
    expect(metrics.snapshot().labeledTotals[DOCUMENT_TARGET_COUNTER]).toEqual({ existing: 1 });
  });

  it('never logs the URLs themselves — a signed link carries an access token', async () => {
    await runUpload();

    expect(JSON.stringify(usageLine())).not.toContain('hunter2');
  });

  it('reports requested and updated charge counts, whose difference is the signal', async () => {
    await executeRegisteredTool({
      tool: updateChargesTagsTool,
      // Two charges asked for; the fake upstream resolves one, which is exactly
      // the stale-id case the two counts exist to expose.
      rawArgs: { memberBusinessId: B1, chargeIds: ['c1', 'c2'], addTagIds: ['t1'] },
      auth: authContext(),
      correlationId: 'corr-1',
      client: client(),
    });

    expect(usageLine()).toMatchObject({
      tool: 'accounter_update_charges_tags',
      outcome: 'success',
      requestedChargeCount: 2,
      updatedChargeCount: 1,
      addedTagCount: 1,
      removedTagCount: 0,
    });
  });
});
