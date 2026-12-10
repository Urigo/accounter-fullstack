import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import { ForeignSecuritiesProvider } from '../../providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../providers/security-businesses.provider.js';
import type { SecurityBusinessHistoryProto, SecurityHoldingProto } from '../../types.js';
import { securityBusinessesResolvers } from '../security-businesses.resolver.js';

// Synthetic values only — never lifted from a real bank capture.
const FUND = 'business-fund';
/** Only ever traded in the main account. */
const MAIN_ONLY = 'business-main-only';
/** A security business nothing was ever ingested against. */
const NEVER_TRADED = 'business-never-traded';
const MAIN = 'account-main';
const KIDS = 'account-kids';
const CARD = 'account-card';
const OWNER = 'owner';
const BUY = 'קניה';
const SELL = 'מכירה';

const tuples: Record<
  string,
  { ownerId: string; bankNumber: number; branchNumber: number; accountNumber: number }
> = {
  [MAIN]: { ownerId: OWNER, bankNumber: 12, branchNumber: 615, accountNumber: 100_000 },
  [KIDS]: { ownerId: OWNER, bankNumber: 12, branchNumber: 615, accountNumber: 200_000 },
};

const execution = (id: string, accountNumber: number, tradeType: string, nv: string) => ({
  id,
  bank_number: 12,
  branch_number: 615,
  account_number: accountNumber,
  trade_date: '2024-03-10',
  trade_type: tradeType,
  nv,
  net_value_trade_currency: '-1000.00',
  trade_currency: 'דולר ארה"ב',
});

/** Main buys 10 and sells all 10; the kids' account buys 3 and keeps them. */
const executions = [
  execution('main-buy', 100_000, BUY, '10'),
  execution('kids-buy', 200_000, BUY, '3'),
  execution('main-sell', 100_000, SELL, '10'),
];

const mainOnlyExecutions = [execution('main-only-buy', 100_000, BUY, '5')];

const financialAccounts = [
  { id: MAIN, account_name: 'Main brokerage', account_number: '100000' },
  { id: KIDS, account_name: 'Kids savings', account_number: '200000' },
];

const injector = {
  get: (token: unknown) => {
    if (token === SecurityBusinessesProvider) {
      return {
        getAllSecurityBusinesses: async () => [
          { id: FUND, owner_id: OWNER, isin: 'ZZ0000000001', eng_name: 'Fund' },
          { id: MAIN_ONLY, owner_id: OWNER, isin: 'ZZ0000000002', eng_name: 'Main only' },
          { id: NEVER_TRADED, owner_id: OWNER, isin: 'ZZ0000000003', eng_name: 'Never traded' },
        ],
        getSecurityBusinessByIdLoader: {
          load: async () => ({ id: FUND, owner_id: OWNER, isin: 'ZZ0000000001' }),
        },
      };
    }
    if (token === ForeignSecuritiesProvider) {
      return {
        getExecutionsBySecurityBusiness: async () =>
          new Map([
            [FUND, executions],
            [MAIN_ONLY, mainOnlyExecutions],
            [NEVER_TRADED, []],
          ]),
        getSecurityBusinessHistory: async () => ({
          executions,
          transactionByExecutionId: new Map([
            ['kids-buy', { id: 'transaction-kids', charge_id: 'charge-kids' }],
          ]),
        }),
        getAccountTuples: async (ids: string[]) =>
          new Map(ids.filter(id => tuples[id]).map(id => [id, tuples[id]])),
        getFinancialAccountIdsByOwnedTuple: async () =>
          new Map([
            [`${OWNER}:12-615-100000`, MAIN],
            [`${OWNER}:12-615-200000`, KIDS],
          ]),
      };
    }
    if (token === FinancialAccountsProvider) {
      return {
        getFinancialAccountByAccountIDLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => financialAccounts.find(account => account.id === id)),
        },
      };
    }
    if (token === AdminContextProvider) {
      return { getVerifiedAdminContext: async () => ({ ownerId: OWNER }) };
    }
    throw new Error(`Unexpected provider token: ${String(token)}`);
  },
} as unknown as Injector;

type Resolver<Args, Result> = (
  parent: unknown,
  args: Args,
  context: { injector: Injector },
) => Promise<Result>;

const query = securityBusinessesResolvers.Query as unknown as {
  securityHoldings: Resolver<
    { includeClosed?: boolean | null; financialAccountId?: string | null },
    SecurityHoldingProto[]
  >;
  securityAccounts: Resolver<object, Array<{ id: string }>>;
  securityBusinessHistory: Resolver<
    { businessId: string; financialAccountId?: string | null },
    SecurityBusinessHistoryProto
  >;
};
const historyAccounts = (
  securityBusinessesResolvers.SecurityBusinessHistory as unknown as {
    accounts: (
      parent: SecurityBusinessHistoryProto,
      args: object,
      context: { injector: Injector },
    ) => Promise<Array<{ id: string }>>;
  }
).accounts;

describe('securityHoldings by account', () => {
  it('adds every account up when none is picked', async () => {
    const holdings = await query.securityHoldings(
      null,
      { includeClosed: false, financialAccountId: null },
      { injector },
    );

    expect(holdings.map(holding => [holding.id, holding.position.quantity])).toEqual([
      [FUND, 3],
      [MAIN_ONLY, 5],
    ]);
  });

  it('still lists a never-traded security as closed across every account', async () => {
    const holdings = await query.securityHoldings(
      null,
      { includeClosed: true, financialAccountId: null },
      { injector },
    );

    expect(holdings.map(holding => holding.id)).toEqual([FUND, MAIN_ONLY, NEVER_TRADED]);
  });

  it("counts only the picked account's executions", async () => {
    const holdings = await query.securityHoldings(
      null,
      { includeClosed: true, financialAccountId: KIDS },
      { injector },
    );

    // Neither the main-only security nor the never-traded one is a closed position of this
    // account: it never held them.
    expect(holdings.map(holding => holding.id)).toEqual([FUND]);
    expect(holdings[0]!.position.quantity).toBe(3);
  });

  it('judges a position closed by what the picked account holds', async () => {
    const open = await query.securityHoldings(
      null,
      { includeClosed: false, financialAccountId: MAIN },
      { injector },
    );
    const all = await query.securityHoldings(
      null,
      { includeClosed: true, financialAccountId: MAIN },
      { injector },
    );

    expect(open.map(holding => holding.id)).toEqual([MAIN_ONLY]);
    expect(all.map(holding => [holding.id, holding.position.quantity])).toEqual([
      [FUND, 0],
      [MAIN_ONLY, 5],
    ]);
  });

  it('holds nothing for an account that cannot stand for an execution', async () => {
    const holdings = await query.securityHoldings(
      null,
      { includeClosed: true, financialAccountId: CARD },
      { injector },
    );

    expect(holdings).toEqual([]);
  });
});

describe('securityAccounts', () => {
  it('lists the accounts traded in, by name', async () => {
    const accounts = await query.securityAccounts(null, {}, { injector });

    expect(accounts.map(account => account.id)).toEqual([KIDS, MAIN]);
  });
});

describe('securityBusinessHistory by account', () => {
  it("narrows the executions and keeps each one's pairing", async () => {
    const history = await query.securityBusinessHistory(
      null,
      { businessId: FUND, financialAccountId: KIDS },
      { injector },
    );

    expect(history.executions.map(row => row.id)).toEqual(['kids-buy']);
    expect(history.executions[0]!.transaction?.charge_id).toBe('charge-kids');
    expect(history.position.quantity).toBe(3);
  });

  it('still offers every account to pick from', async () => {
    const history = await query.securityBusinessHistory(
      null,
      { businessId: FUND, financialAccountId: KIDS },
      { injector },
    );

    const accounts = await historyAccounts(history, {}, { injector });
    expect(accounts.map(account => account.id)).toEqual([KIDS, MAIN]);
  });
});

describe('accounts across owners in one read scope', () => {
  // Two businesses the user can read, each with a bank account of the very same bank, branch and
  // number. Synthetic values only.
  const OWNER_A = 'owner-a';
  const OWNER_B = 'owner-b';
  const SECURITY_A = 'business-security-a';
  const SECURITY_B = 'business-security-b';
  const ACCOUNT_A = 'account-owner-a';
  const ACCOUNT_B = 'account-owner-b';

  const securityBusinesses = [
    { id: SECURITY_A, owner_id: OWNER_A, isin: 'ZZ0000000011', eng_name: 'Security A' },
    { id: SECURITY_B, owner_id: OWNER_B, isin: 'ZZ0000000012', eng_name: 'Security B' },
  ];
  const executionsByBusinessId = new Map([
    [SECURITY_A, [execution('a-buy', 100_000, BUY, '1')]],
    [SECURITY_B, [execution('b-buy', 100_000, BUY, '2')]],
  ]);
  const accounts = [
    { id: ACCOUNT_A, account_name: 'Owner A brokerage', account_number: '100000' },
    { id: ACCOUNT_B, account_name: 'Owner B brokerage', account_number: '100000' },
  ];
  const accountTuples: Record<
    string,
    { ownerId: string; bankNumber: number; branchNumber: number; accountNumber: number }
  > = {
    [ACCOUNT_A]: { ownerId: OWNER_A, bankNumber: 12, branchNumber: 615, accountNumber: 100_000 },
    [ACCOUNT_B]: { ownerId: OWNER_B, bankNumber: 12, branchNumber: 615, accountNumber: 100_000 },
  };
  /** The owner each getSecurityBusinessHistory call was made for, in order. */
  const historyOwners: string[] = [];

  const crossOwnerInjector = {
    get: (token: unknown) => {
      if (token === SecurityBusinessesProvider) {
        return {
          getAllSecurityBusinesses: async () => securityBusinesses,
          getSecurityBusinessByIdLoader: {
            load: async (id: string) => securityBusinesses.find(business => business.id === id),
          },
        };
      }
      if (token === ForeignSecuritiesProvider) {
        return {
          getExecutionsBySecurityBusiness: async () => executionsByBusinessId,
          getSecurityBusinessHistory: async (businessId: string, ownerId: string) => {
            historyOwners.push(ownerId);
            return {
              executions: executionsByBusinessId.get(businessId) ?? [],
              transactionByExecutionId: new Map(),
            };
          },
          getAccountTuples: async (ids: string[]) =>
            new Map(ids.filter(id => accountTuples[id]).map(id => [id, accountTuples[id]])),
          getFinancialAccountIdsByOwnedTuple: async () =>
            new Map([
              [`${OWNER_A}:12-615-100000`, ACCOUNT_A],
              [`${OWNER_B}:12-615-100000`, ACCOUNT_B],
            ]),
        };
      }
      if (token === FinancialAccountsProvider) {
        return {
          getFinancialAccountByAccountIDLoader: {
            loadMany: async (ids: string[]) =>
              ids.map(id => accounts.find(account => account.id === id)),
          },
        };
      }
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  } as unknown as Injector;

  const historyOf = (securityId: string) => {
    const security = securityBusinesses.find(business => business.id === securityId)!;
    return {
      id: securityId,
      security,
      allExecutions: executionsByBusinessId.get(securityId)!,
    } as unknown as SecurityBusinessHistoryProto;
  };

  it("links each security's account to its own owner's account", async () => {
    const [historyA, historyB] = await Promise.all([
      historyAccounts(historyOf(SECURITY_A), {}, { injector: crossOwnerInjector }),
      historyAccounts(historyOf(SECURITY_B), {}, { injector: crossOwnerInjector }),
    ]);

    expect(historyA.map(account => account.id)).toEqual([ACCOUNT_A]);
    expect(historyB.map(account => account.id)).toEqual([ACCOUNT_B]);
  });

  it("lists both owners' accounts, neither shadowing the other", async () => {
    const listed = await query.securityAccounts(null, {}, { injector: crossOwnerInjector });

    expect(listed.map(account => account.id)).toEqual([ACCOUNT_A, ACCOUNT_B]);
  });

  it("counts only the picked account's own owner's securities", async () => {
    const holdings = await query.securityHoldings(
      null,
      { includeClosed: true, financialAccountId: ACCOUNT_A },
      { injector: crossOwnerInjector },
    );

    // Security B was traded in owner B's account, which only shares owner A's numbers.
    expect(holdings.map(holding => [holding.id, holding.position.quantity])).toEqual([
      [SECURITY_A, 1],
    ]);
  });

  it("narrows another owner's security to nothing in the picked account", async () => {
    const history = await query.securityBusinessHistory(
      null,
      { businessId: SECURITY_B, financialAccountId: ACCOUNT_A },
      { injector: crossOwnerInjector },
    );

    expect(history.executions).toEqual([]);
    expect(history.position.quantity).toBe(0);
  });

  it("reads a security's history in its own owner's books", async () => {
    historyOwners.length = 0;
    const history = await query.securityBusinessHistory(
      null,
      { businessId: SECURITY_B, financialAccountId: ACCOUNT_B },
      { injector: crossOwnerInjector },
    );

    expect(historyOwners).toEqual([OWNER_B]);
    expect(history.executions.map(row => row.id)).toEqual(['b-buy']);
  });
});
