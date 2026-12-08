import { describe, expect, it, vi } from 'vitest';
import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import { executeRegisteredTool } from '../execute.js';
import { listFinancialAccountsTool, maskDigitRuns, maskValue } from '../financial-accounts.js';

function authContext(memberBusinessIds: string[]): McpAuthContext {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: 'https://tenant.auth0.com/',
    audience: 'aud',
    scopes: ['openid'],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };
  return buildAuthContext(
    principal,
    memberBusinessIds.map(memberBusinessId => ({ memberBusinessId, roleId: 'business_owner' })),
  );
}

const BANK = {
  __typename: 'BankFinancialAccount',
  id: 'acc-bank',
  name: '12-466803',
  number: '466803',
  type: 'BANK_ACCOUNT',
  privateOrBusiness: 'BUSINESS',
  accountTaxCategories: [{ currency: 'USD', taxCategory: { id: 'tc1', name: 'Bank USD' } }],
  accountNumber: '466803',
  bankNumber: 12,
  branchNumber: 615,
  iban: 'IL62 0108 0000 0009 9999 999',
  swiftCode: 'POALILIT',
};

const CARD = {
  __typename: 'CardFinancialAccount',
  id: 'acc-card',
  name: 'Visa business',
  number: '1234',
  type: 'CREDIT_CARD',
  privateOrBusiness: 'BUSINESS',
  accountTaxCategories: [],
  fourDigits: '1234',
};

/** Answers `financialAccountsByOwner` per owner from a map, and records each owner asked for. */
function clientByOwner(accountsByOwner: Record<string, unknown[]>, askedOwners: string[] = []) {
  const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { variables: { ownerId: string } };
    askedOwners.push(body.variables.ownerId);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: { financialAccountsByOwner: accountsByOwner[body.variables.ownerId] ?? [] },
      }),
    } as unknown as Response;
  });
  return new UpstreamGraphQLClient({
    endpoint: 'http://localhost:4000/graphql',
    timeoutMs: 1000,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

const run = (client: UpstreamGraphQLClient, rawArgs: unknown, memberships = ['b1', 'b2']) =>
  executeRegisteredTool({
    tool: listFinancialAccountsTool,
    rawArgs,
    auth: authContext(memberships),
    correlationId: 'c',
    client,
    authorization: 'Bearer t',
  });

type Row = Record<string, unknown> & { bank: Record<string, unknown> | null };

describe('listFinancialAccountsTool', () => {
  it('asks once per business in scope and tags each account with it', async () => {
    const asked: string[] = [];
    const client = clientByOwner({ b1: [BANK], b2: [CARD] }, asked);

    const result = await run(client, {});

    expect(result.isError).toBeUndefined();
    expect(asked.sort()).toEqual(['b1', 'b2']);
    const structured = result.structuredContent as { accounts: Row[]; bankDetails: string };
    expect(structured.accounts.map(row => [row.id, row.ownerId])).toEqual([
      ['acc-bank', 'b1'],
      ['acc-card', 'b2'],
    ]);
    expect(structured.accounts[1]).toMatchObject({ bank: null, cardLastFourDigits: '1234' });
    expect(structured.accounts[0]).toMatchObject({
      currencies: [{ currency: 'USD', taxCategory: { id: 'tc1', name: 'Bank USD' } }],
    });
  });

  it('masks account numbers and IBANs by default, keeping what identifies the bank', async () => {
    const client = clientByOwner({ b1: [BANK] });

    const result = await run(client, {}, ['b1']);

    const structured = result.structuredContent as { accounts: Row[]; bankDetails: string };
    expect(structured.bankDetails).toBe('masked');
    const [row] = structured.accounts;
    expect(row.name).toBe('12-••6803');
    expect(row.number).toBe('••6803');
    expect(row.bank).toEqual({
      bankNumber: 12,
      branchNumber: 615,
      accountNumber: '••6803',
      // 23 characters once the spaces are dropped: all but the last four are masked.
      iban: `${'•'.repeat(19)}9999`,
      swiftCode: 'POALILIT',
    });
  });

  it('returns them in full when includeBankDetails is set', async () => {
    const client = clientByOwner({ b1: [BANK] });

    const result = await run(client, { includeBankDetails: true }, ['b1']);

    const structured = result.structuredContent as { accounts: Row[]; bankDetails: string };
    expect(structured.bankDetails).toBe('full');
    const [row] = structured.accounts;
    expect(row.name).toBe('12-466803');
    expect(row.bank).toMatchObject({ accountNumber: '466803', iban: BANK.iban });
  });

  it('narrows to the requested types and the requested businesses', async () => {
    const asked: string[] = [];
    const client = clientByOwner({ b1: [BANK, CARD], b2: [BANK] }, asked);

    const result = await run(client, { memberBusinessIds: ['b1'], types: ['CREDIT_CARD'] });

    expect(asked).toEqual(['b1']);
    const structured = result.structuredContent as { accounts: Row[] };
    expect(structured.accounts.map(row => row.id)).toEqual(['acc-card']);
  });

  it('refuses a business outside the memberships', async () => {
    const client = clientByOwner({});
    const result = await run(client, { memberBusinessIds: ['someone-else'] });
    expect(result.isError).toBe(true);
  });
});

describe('masking', () => {
  it('keeps the last four characters of a value', () => {
    expect(maskValue('IL62 0108 0000')).toBe('••••••••0000');
    expect(maskValue('123')).toBe('123');
  });

  it('masks only runs of five or more digits', () => {
    expect(maskDigitRuns('12-466803')).toBe('12-••6803');
    expect(maskDigitRuns('Visa 1234')).toBe('Visa 1234');
  });
});
