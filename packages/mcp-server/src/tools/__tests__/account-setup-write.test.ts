import { describe, expect, it, vi } from 'vitest';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { updateAdminContextTool } from '../admin-context-write.js';
import { createFinancialAccountTool } from '../financial-accounts-write.js';
import { createTaxCategoryTool } from '../tax-categories-write.js';
import { authContext, B1, B2, runTool, type CapturedCall } from './review-write-harness.js';

/**
 * The account-setup tools: `accounter_create_tax_category`, `accounter_create_financial_account`
 * and `accounter_update_admin_context`. The two creates read before they write, to refuse a
 * duplicate a retry would otherwise create; the admin-context update sends only what was set.
 */

const TC1 = 'cc100000-0000-4000-8000-000000000001';
const FA1 = 'fa100000-0000-4000-8000-000000000001';
const BIZ = 'bb100000-0000-4000-8000-000000000001';

/**
 * A fake upstream answering each operation by the root field it selects (with or without
 * arguments — `taxCategories` takes none), and recording every call.
 */
function fakeUpstream(table: Record<string, unknown>) {
  const captured: CapturedCall[] = [];
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as {
      query: string;
      variables: Record<string, unknown>;
    };
    captured.push({
      query: body.query,
      variables: body.variables,
      headers: init.headers as Record<string, string>,
    });
    const operationBody = body.query.replace(/^\s*(query|mutation)\s+\w+\s*(\([^)]*\))?\s*\{/, '');
    const rootField = (operationBody.match(/\b(\w+)\s*[({]/) ?? [])[1] ?? '';
    const data = rootField in table ? { [rootField]: table[rootField] } : {};
    return { ok: true, status: 200, json: async () => ({ data }) } as unknown as Response;
  });
  const client = new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const mutations = () => captured.filter(call => call.query.trimStart().startsWith('mutation'));
  return { client, captured, mutations };
}

type ErrorResult = { code: string; message: string; issues: Array<{ path: string; message: string }> };

describe('accounter_create_tax_category', () => {
  const created = {
    id: TC1,
    name: 'Platform 100001 USD',
    ownerId: B1,
    irsCode: 7120,
    isActive: true,
    taxExcluded: false,
    sortCode: { key: 110, name: 'Banks' },
  };

  it('creates the category with only the fields passed and echoes it', async () => {
    const { client, captured, mutations } = fakeUpstream({
      taxCategories: [],
      insertTaxCategory: created,
    });
    const result = await runTool(
      createTaxCategoryTool,
      { name: 'Platform 100001 USD', sortCode: 110 },
      client,
    );

    expect(result.isError).toBeUndefined();
    expect(captured[0]!.query).toContain('query McpTaxCategoriesForCreate');
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({
      fields: { name: 'Platform 100001 USD', sortCode: 110 },
    });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'create_tax_category',
      taxCategoryId: TC1,
      setFields: ['name', 'sortCode'],
      taxCategories: [created],
    });
  });

  it('refuses a name the business already has, whatever its case', async () => {
    const { client, mutations } = fakeUpstream({
      taxCategories: [{ id: 'tc-existing', name: 'platform 100001 usd', ownerId: B1 }],
      insertTaxCategory: created,
    });
    const result = await runTool(createTaxCategoryTool, { name: 'Platform 100001 USD' }, client);

    expect(result.isError).toBe(true);
    const structured = result.structuredContent as ErrorResult;
    expect(structured.code).toBe('VALIDATION_ERROR');
    expect(structured.issues[0]!.message).toContain('tc-existing');
    expect(mutations()).toHaveLength(0);
  });

  it('ignores a same-named category of another business', async () => {
    const { client, mutations } = fakeUpstream({
      taxCategories: [{ id: 'tc-other', name: 'Platform 100001 USD', ownerId: B2 }],
      insertTaxCategory: created,
    });
    const result = await runTool(
      createTaxCategoryTool,
      { memberBusinessId: B1, name: 'Platform 100001 USD' },
      client,
      authContext([B1, B2]),
    );

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
  });
});

describe('accounter_create_financial_account', () => {
  const created = {
    __typename: 'BankFinancialAccount',
    id: FA1,
    name: 'Platform',
    number: '100001',
    type: 'BANK_ACCOUNT',
    privateOrBusiness: 'BUSINESS',
    accountTaxCategories: [{ currency: 'USD', taxCategory: { id: TC1, name: 'Platform USD' } }],
    bankNumber: 0,
    branchNumber: 0,
    iban: null,
    swiftCode: null,
  };
  const args = {
    number: '100001',
    name: 'Platform',
    type: 'BANK_ACCOUNT',
    privateOrBusiness: 'BUSINESS',
    bankAccountDetails: { bankNumber: 0, branchNumber: 0 },
    currencies: [{ currency: 'USD', taxCategoryId: TC1 }],
  };

  it('creates the account for the write target and echoes it with its currencies', async () => {
    const { client, captured, mutations } = fakeUpstream({
      financialAccountsByOwner: [],
      createFinancialAccount: created,
    });
    const result = await runTool(createFinancialAccountTool, args, client);

    expect(result.isError).toBeUndefined();
    expect(captured[0]!.variables).toEqual({ ownerId: B1 });
    expect(mutations()[0]!.variables).toEqual({
      input: {
        number: '100001',
        name: 'Platform',
        ownerId: B1,
        type: 'BANK_ACCOUNT',
        privateOrBusiness: 'BUSINESS',
        bankAccountDetails: { bankNumber: 0, branchNumber: 0 },
        currencies: [{ currency: 'USD', taxCategoryId: TC1 }],
      },
    });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'create_financial_account',
      financialAccountId: FA1,
      setFields: ['number', 'name', 'type', 'privateOrBusiness', 'bankAccountDetails', 'currencies'],
      financialAccounts: [
        {
          id: FA1,
          number: '100001',
          type: 'BANK_ACCOUNT',
          bankNumber: 0,
          branchNumber: 0,
          currencies: [{ currency: 'USD', taxCategory: { id: TC1, name: 'Platform USD' } }],
        },
      ],
    });
  });

  it('refuses a bank account without bank details before any upstream call', async () => {
    const { client, captured } = fakeUpstream({});
    const { bankAccountDetails: _omitted, ...withoutDetails } = args;
    const result = await runTool(createFinancialAccountTool, withoutDetails, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.path).toBe('bankAccountDetails');
    expect(captured).toHaveLength(0);
  });

  it('refuses a currency listed twice', async () => {
    const { client, captured } = fakeUpstream({});
    const result = await runTool(
      createFinancialAccountTool,
      {
        ...args,
        currencies: [
          { currency: 'USD', taxCategoryId: TC1 },
          { currency: 'USD', taxCategoryId: 'tc-2' },
        ],
      },
      client,
    );

    expect(result.isError).toBe(true);
    expect(captured).toHaveLength(0);
  });

  it('refuses a number the business already has for the same type', async () => {
    const { client, mutations } = fakeUpstream({
      financialAccountsByOwner: [
        { id: 'fa-existing', name: 'Old', number: '100001', type: 'BANK_ACCOUNT' },
      ],
      createFinancialAccount: created,
    });
    const result = await runTool(createFinancialAccountTool, args, client);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).issues[0]!.message).toContain('fa-existing');
    expect(mutations()).toHaveLength(0);
  });

  it('allows the same number on an account of another type', async () => {
    const { client, mutations } = fakeUpstream({
      financialAccountsByOwner: [
        { id: 'fa-card', name: 'Card', number: '100001', type: 'CREDIT_CARD' },
      ],
      createFinancialAccount: created,
    });
    const result = await runTool(createFinancialAccountTool, args, client);

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
  });
});

describe('accounter_update_admin_context', () => {
  const owner = authContext([B1], 'business_owner');

  it('sends the owner and only the fields set, and reads them back', async () => {
    const { client, mutations } = fakeUpstream({
      updateAdminContext: {
        id: 'ctx',
        ownerId: B1,
        payoneerBusiness: { id: BIZ, name: 'Payoneer' },
        ledgerLock: '2025-12-31',
        swiftBusiness: { id: 'b-swift', name: 'Swift' },
      },
    });
    const result = await runTool(
      updateAdminContextTool,
      { payoneerBusinessId: BIZ, ledgerLock: '2025-12-31' },
      client,
      owner,
    );

    expect(result.isError).toBeUndefined();
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0]!.variables).toEqual({
      context: { ownerId: B1, payoneerBusinessId: BIZ, ledgerLock: '2025-12-31' },
    });
    expect(result.structuredContent).toMatchObject({
      ok: true,
      action: 'update_admin_context',
      ownerId: B1,
      updatedFields: ['payoneerBusinessId', 'ledgerLock'],
      fields: [
        { field: 'payoneerBusinessId', value: { id: BIZ, name: 'Payoneer' } },
        { field: 'ledgerLock', value: '2025-12-31' },
      ],
    });
  });

  it('refuses a call that sets nothing before any upstream call', async () => {
    const { client, captured } = fakeUpstream({});
    const result = await runTool(updateAdminContextTool, {}, client, owner);

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).code).toBe('VALIDATION_ERROR');
    expect(captured).toHaveLength(0);
  });

  it('refuses an impossible ledger lock date', async () => {
    const { client, captured } = fakeUpstream({});
    const result = await runTool(
      updateAdminContextTool,
      { ledgerLock: '2025-02-31' },
      client,
      owner,
    );

    expect(result.isError).toBe(true);
    expect(captured).toHaveLength(0);
  });

  it('is refused for an accountant, as upstream would refuse it', async () => {
    const { client, captured } = fakeUpstream({});
    const result = await runTool(
      updateAdminContextTool,
      { payoneerBusinessId: BIZ },
      client,
      authContext([B1], 'accountant'),
    );

    expect(result.isError).toBe(true);
    expect((result.structuredContent as ErrorResult).code).toBe('AUTHORIZATION_ERROR');
    expect(captured).toHaveLength(0);
  });
});
