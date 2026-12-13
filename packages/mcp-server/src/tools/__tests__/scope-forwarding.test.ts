import { describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { BUSINESS_SCOPE_HEADER, UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { LIST_BUSINESS_MEMBERSHIPS_TOOL_NAME } from '../businesses.js';
import { executeRegisteredTool } from '../execute.js';
import { toolRegistry } from '../registry-instance.js';
import { EXPLAIN_TERMINOLOGY_TOOL_NAME } from '../terminology.js';
import { vatReportData } from './vat-report-fixtures.js';

/**
 * The cross-cutting guard: iterate the *production registry* rather than a
 * hand-listed set, so a tool added later cannot silently regress.
 *
 * Every registered tool that talks upstream must send `x-business-scope` with
 * the resolved ids and echo `scope.memberBusinessIds`. Asserting on the outbound HTTP
 * headers (not the context object) means a handler that hand-builds
 * `{ correlationId, authorization }` and drops the scope fails here.
 */

/**
 * The tools that legitimately make no upstream call, and so have no scope to
 * forward or echo. Membership discovery *is* the scope; the glossary is static
 * reference content with no business data at all.
 *
 * Kept as an explicit named set rather than loosening the assertion, so a *data*
 * tool that forgets to forward scope still fails — which is the whole point of
 * iterating the production registry here.
 */
const PURE_TOOLS = new Set<string>([
  LIST_BUSINESS_MEMBERSHIPS_TOOL_NAME,
  EXPLAIN_TERMINOLOGY_TOOL_NAME,
]);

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

/**
 * The document a tool sent, whether it went out as JSON (reads, and writes with
 * no files) or as a multipart form (writes carrying files, where the operation
 * travels in the `operations` part). Both encodings must be understood here, or
 * the write tools would silently skip the header assertions below.
 */
function queryFromBody(body: BodyInit | null | undefined): string {
  if (typeof body === 'string') {
    return (JSON.parse(body) as { query: string }).query;
  }
  const operations = (body as FormData).get('operations');
  return (JSON.parse(String(operations)) as { query: string }).query;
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
  if (query.includes('batchUploadDocuments')) return { batchUploadDocuments: [] };
  if (query.includes('batchUpdateChargesTags')) {
    return {
      batchUpdateChargesTags: {
        __typename: 'BatchUpdateChargesTagsSuccessfulResult',
        charges: [],
      },
    };
  }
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
  if (query.includes('taxCategories')) return { taxCategories: [] };
  if (query.includes('allBusinesses')) return { allBusinesses: { nodes: [] } };
  if (query.includes('transactionsForBalanceReport')) return { transactionsForBalanceReport: [] };
  if (query.includes('vatReport(')) return vatReportData();
  return {};
}

function capturingClient() {
  const headersSeen: Array<Record<string, string>> = [];
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    headersSeen.push(init.headers as Record<string, string>);
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: dataFor(queryFromBody(init.body)) }),
    } as unknown as Response;
  });
  const client = new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { client, headersSeen };
}

/**
 * Minimal valid arguments per tool; everything else is optional.
 *
 * A `memberBusinessId` here is not just a filter — it is also what the expected
 * scope is derived from below, so narrowing a tool's args narrows its assertion
 * automatically. The write tools must pass one: a mutating policy refuses an
 * ambiguous target, and this fixture's caller belongs to two businesses.
 */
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
  accounter_update_charges_tags: {
    memberBusinessId: B1,
    chargeIds: ['c1'],
    addTagIds: ['tag-1'],
  },
  accounter_upload_documents: {
    memberBusinessId: B1,
    chargeId: 'c1',
    documents: [{ filename: 'a.pdf', mimeType: 'application/pdf', contentBase64: 'eA==' }],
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

describe('registry-wide business-scope forwarding', () => {
  const tools = toolRegistry.list();

  it('has tools registered (guards against an empty-registry false pass)', () => {
    expect(tools.length).toBeGreaterThan(0);
  });

  it.each(tools.map(tool => [tool.name, tool] as const))(
    '%s forwards the resolved scope and echoes it',
    async (name, tool) => {
      const { client, headersSeen } = capturingClient();
      const args = ARGS_BY_TOOL[name] ?? {};
      const result = await executeRegisteredTool({
        tool,
        rawArgs: args,
        auth: authContext(),
        correlationId: 'c',
        client,
        authorization: 'Bearer t',
      });

      expect(result.isError, `${name} should succeed`).toBeUndefined();
      const structured = result.structuredContent as Record<string, unknown>;

      if (PURE_TOOLS.has(name)) {
        // No upstream call means there is nothing to forward and nothing to echo.
        expect(headersSeen).toHaveLength(0);
        expect(structured).not.toHaveProperty('scope');
        return;
      }

      expect(headersSeen.length, `${name} should call upstream`).toBeGreaterThan(0);
      // A tool given an explicit `memberBusinessId` narrows to it; the rest keep
      // the caller's full membership set.
      const requested = (args as { memberBusinessId?: string }).memberBusinessId;
      const expectedScope = requested ? [requested] : [B1, B2];
      for (const headers of headersSeen) {
        expect(headers[BUSINESS_SCOPE_HEADER]).toBe(expectedScope.join(','));
      }
      expect(structured.scope).toEqual({ memberBusinessIds: expectedScope });
    },
  );
});
