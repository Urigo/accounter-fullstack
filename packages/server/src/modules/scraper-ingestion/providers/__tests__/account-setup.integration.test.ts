import { Pool } from 'pg';
import type { LeumiForeignTransactionInput } from '../../../../__generated__/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { MAX_ACCOUNTS_PER_CHECK, ScraperAccountSetupProvider } from '../account-setup.provider.js';
import { LeumiScraperIngestionProvider } from '../leumi-scraper-ingestion.provider.js';
import {
  createTestBusiness,
  removeAccountsOf,
  setUpAccount,
  unusedNumber,
} from './financial-accounts.fixtures.js';

let pool: Pool;
let businessA: string;
let businessB: string;

// Each set up for business A unless noted; numbers no other test uses.
let ready: string; // Leumi bank details
let noDetails: string; // no bank details
let elsewhere: string; // bank details at another bank
let card: string;
let otherBusiness: string; // set up, with Leumi details, for business B only
let unknown: string; // not set up at all

function authFor(businessId: string | null): AuthContextProvider {
  return {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'scraper',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
}

function providerFor(businessId: string | null): ScraperAccountSetupProvider {
  const auth = authFor(businessId);
  return new ScraperAccountSetupProvider(new TenantAwareDBClient(new DBProvider(pool), auth), auth);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  businessA = await createTestBusiness(pool, 'Account Set-up Check A');
  businessB = await createTestBusiness(pool, 'Account Set-up Check B');
  [ready, noDetails, elsewhere, card, otherBusiness, unknown] = await Promise.all(
    [14, 14, 14, 4, 14, 14].map(async digits => String(await unusedNumber(pool, digits))),
  );
  await setUpAccount(pool, {
    accountNumber: ready,
    type: 'BANK_ACCOUNT',
    ownerId: businessA,
    bankNumber: 10,
    branchNumber: 800,
  });
  await setUpAccount(pool, { accountNumber: noDetails, type: 'BANK_ACCOUNT', ownerId: businessA });
  await setUpAccount(pool, {
    accountNumber: elsewhere,
    type: 'BANK_ACCOUNT',
    ownerId: businessA,
    bankNumber: 12,
    branchNumber: 532,
  });
  await setUpAccount(pool, { accountNumber: card, type: 'CREDIT_CARD', ownerId: businessA });
  await setUpAccount(pool, {
    accountNumber: otherBusiness,
    type: 'BANK_ACCOUNT',
    ownerId: businessB,
    bankNumber: 10,
    branchNumber: 800,
  });
});

afterAll(async () => {
  if (businessA) await removeAccountsOf(pool, businessA);
  if (businessB) await removeAccountsOf(pool, businessB);
  await pool?.end();
});

describe('ScraperAccountSetupProvider.accountsSetUp (Leumi)', () => {
  it('reports nothing missing when the account and the card are set up', async () => {
    const result = await providerFor(businessA).accountsSetUp('LEUMI', [
      { accountNumber: ready, accountType: 'BANK_ACCOUNT' },
      { accountNumber: card, accountType: 'CREDIT_CARD' },
    ]);
    expect(result).toEqual({ businessId: businessA, missing: [] });
  });

  it('says why each account would be refused, in input order', async () => {
    const result = await providerFor(businessA).accountsSetUp('LEUMI', [
      { accountNumber: elsewhere, accountType: 'BANK_ACCOUNT' },
      { accountNumber: unknown, accountType: 'CREDIT_CARD' },
      { accountNumber: noDetails, accountType: 'BANK_ACCOUNT' },
      { accountNumber: noDetails, accountType: 'BANK_ACCOUNT' },
      { accountNumber: unknown, accountType: 'BANK_ACCOUNT' },
    ]);
    expect(result.missing).toEqual([
      {
        accountNumber: elsewhere,
        accountType: 'BANK_ACCOUNT',
        reason: 'BANK_BRANCH_MISMATCH',
        setUpAs: [{ bankNumber: 12, branchNumber: 532 }],
      },
      { accountNumber: unknown, accountType: 'CREDIT_CARD', reason: 'NOT_SET_UP', setUpAs: null },
      { accountNumber: noDetails, accountType: 'BANK_ACCOUNT', reason: 'NO_BANK_DETAILS', setUpAs: null },
      { accountNumber: unknown, accountType: 'BANK_ACCOUNT', reason: 'NOT_SET_UP', setUpAs: null },
    ]);
  });

  it('counts a number set up with the other type as missing', async () => {
    const result = await providerFor(businessA).accountsSetUp('LEUMI', [
      { accountNumber: card, accountType: 'BANK_ACCOUNT' },
      { accountNumber: ready, accountType: 'CREDIT_CARD' },
    ]);
    expect(result.missing.map(m => [m.accountNumber, m.reason])).toEqual([
      [card, 'NOT_SET_UP'],
      [ready, 'NOT_SET_UP'],
    ]);
  });

  it("counts another business's account as missing, and reports the key's own business", async () => {
    const result = await providerFor(businessA).accountsSetUp('LEUMI', [
      { accountNumber: otherBusiness, accountType: 'BANK_ACCOUNT' },
    ]);
    expect(result).toEqual({
      businessId: businessA,
      missing: [
        {
          accountNumber: otherBusiness,
          accountType: 'BANK_ACCOUNT',
          reason: 'NOT_SET_UP',
          setUpAs: null,
        },
      ],
    });
  });

  it('agrees with what the Leumi upload refuses', async () => {
    const auth = authFor(businessA);
    const db = new TenantAwareDBClient(new DBProvider(pool), auth);
    const leumi = new LeumiScraperIngestionProvider(db, auth, new ScraperAccountSetupProvider(db, auth));
    const numbers = [ready, noDetails, elsewhere, unknown];

    const check = await providerFor(businessA).accountsSetUp(
      'LEUMI',
      numbers.map(accountNumber => ({ accountNumber, accountType: 'BANK_ACCOUNT' as const })),
    );
    const refused = await leumi
      .uploadLeumiForeignTransactions(
        numbers.map(
          (accountNumber, i): LeumiForeignTransactionInput => ({
            accountNumber,
            currency: 'USD',
            date: '2026-02-01',
            description: 'Set-up check',
            reference: `70000${i}`,
            debit: 1,
            credit: 0,
            balance: 1,
          }),
        ),
      )
      .then(
        () => null,
        (error: { extensions?: { accounts?: { accountNumber: string; reason: string }[] } }) =>
          error.extensions?.accounts,
      );

    expect(refused?.map(a => [a.accountNumber, a.reason])).toEqual(
      check.missing.map(m => [m.accountNumber, m.reason]),
    );
  });

  it('refuses a key without a business', async () => {
    await expect(
      providerFor(null).accountsSetUp('LEUMI', [{ accountNumber: ready, accountType: 'BANK_ACCOUNT' }]),
    ).rejects.toThrow(/No business/);
  });

  it(`refuses more than ${MAX_ACCOUNTS_PER_CHECK} accounts`, async () => {
    const accounts = Array.from({ length: MAX_ACCOUNTS_PER_CHECK + 1 }, (_, i) => ({
      accountNumber: String(i),
      accountType: 'BANK_ACCOUNT' as const,
    }));
    await expect(providerFor(businessA).accountsSetUp('LEUMI', accounts)).rejects.toThrow(/at most/);
  });
});
