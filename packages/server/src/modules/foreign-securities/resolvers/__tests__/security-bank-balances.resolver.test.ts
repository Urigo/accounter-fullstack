import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { ForeignSecuritiesProvider } from '../../providers/foreign-securities.provider.js';
import {
  SecurityBankBalancesProvider,
  type LatestBankBalanceRow,
} from '../../providers/security-bank-balances.provider.js';
import { ownedAccountKey } from '../../helpers/security-bank-balance.helper.js';
import type { SecurityBankBalanceProto, SecurityPositionWithIdProto } from '../../types.js';
import { securityBankBalancesResolvers } from '../security-bank-balances.resolver.js';

// Made-up values only, never taken from a real bank response.
const OWNER_ID = 'owner';
const FUND = 'business-fund';
const MAIN = { bankNumber: 12, branchNumber: 615, accountNumber: 100_000 };
const KIDS = { bankNumber: 12, branchNumber: 615, accountNumber: 200_000 };

const date = (value: string) => value as TimelessDateString;

function row(overrides: Partial<LatestBankBalanceRow> = {}): LatestBankBalanceRow {
  return {
    security_business_id: FUND,
    owner_id: OWNER_ID,
    bank_number: MAIN.bankNumber,
    branch_number: MAIN.branchNumber,
    account_number: MAIN.accountNumber,
    security_key: '99000001',
    as_of_date: date('2026-03-10'),
    scraped_at: new Date('2026-03-10T13:00:00Z'),
    units: '10',
    morning_units: '10',
    last_rate: '100',
    average_price: '90',
    value: '1000',
    value_ils: '3600',
    average_price_value: '900',
    currency_code: 'USD',
    ...overrides,
  };
}

const rows = [
  row(),
  row({ account_number: KIDS.accountNumber, units: '3', morning_units: '3', currency_code: 'ZZZ' }),
];

const execution = (id: string, accountNumber: number, nv: string) =>
  ({
    id,
    bank_number: 12,
    branch_number: 615,
    account_number: accountNumber,
    trade_date: '2026-01-05',
    trade_type: 'קניה',
    nv,
    net_value_trade_currency: '-1000.00',
    trade_currency: 'דולר ארה"ב',
  }) as unknown as SecurityPositionWithIdProto['executions'][number];

function position(
  includesAccount: SecurityPositionWithIdProto['includesAccount'] = () => true,
): SecurityPositionWithIdProto {
  return {
    id: FUND,
    quantity: 13,
    averageCost: null,
    totalBought: 0,
    totalSold: 0,
    currency: null,
    historyStartDate: null,
    lastExecutionDate: null,
    // The kids' account is missing an execution: the bank holds 3 there, the executions 2.
    executions: [execution('main-buy', MAIN.accountNumber, '10'), execution('kids-buy', KIDS.accountNumber, '2')],
    includesAccount,
  };
}

const injector = {
  get: (token: unknown) => {
    if (token === SecurityBankBalancesProvider) {
      return {
        latestBalancesByBusinessIdLoader: {
          load: async (id: string) => (id === FUND ? rows : []),
        },
        getAccountLatestDates: async () =>
          new Map([
            [ownedAccountKey(OWNER_ID, MAIN), date('2026-03-10')],
            [ownedAccountKey(OWNER_ID, KIDS), date('2026-03-10')],
          ]),
      };
    }
    if (token === ForeignSecuritiesProvider) {
      return {
        getFinancialAccountIdsByTuple: async () => new Map([['12-615-100000', 'account-main']]),
      };
    }
    throw new Error(`Unexpected provider token: ${String(token)}`);
  },
} as unknown as Injector;

type FieldResolver<Parent, Result> = (
  parent: Parent,
  args: object,
  context: { injector: Injector },
) => Result | Promise<Result>;

const positionFields = securityBankBalancesResolvers.SecurityPosition as unknown as {
  bankBalances: FieldResolver<SecurityPositionWithIdProto, SecurityBankBalanceProto[]>;
  bankUnitsMatch: FieldResolver<SecurityPositionWithIdProto, boolean | null>;
};
const balanceFields = securityBankBalancesResolvers.SecurityBankBalance as unknown as {
  value: FieldResolver<SecurityBankBalanceProto, { raw: number; currency: string } | null>;
  valueIls: FieldResolver<SecurityBankBalanceProto, { raw: number; currency: string } | null>;
};

describe('SecurityPosition.bankBalances', () => {
  it('compares each account with its own executions', async () => {
    const balances = await positionFields.bankBalances(position(), {}, { injector });

    expect(
      balances.map(balance => [
        balance.account.accountNumber,
        balance.units,
        balance.derivedQuantity,
        balance.unitsMatch,
        balance.financialAccountId,
      ]),
    ).toEqual([
      [MAIN.accountNumber, 10, 10, true, 'account-main'],
      [KIDS.accountNumber, 3, 2, false, null],
    ]);
    expect(new Set(balances.map(balance => balance.id)).size).toBe(2);
  });

  it('keeps only the account the position was narrowed to', async () => {
    const balances = await positionFields.bankBalances(
      position(account => account.accountNumber === MAIN.accountNumber),
      {},
      { injector },
    );

    expect(balances.map(balance => balance.account.accountNumber)).toEqual([MAIN.accountNumber]);
    expect(
      await positionFields.bankUnitsMatch(
        position(account => account.accountNumber === MAIN.accountNumber),
        {},
        { injector },
      ),
    ).toBe(true);
  });

  it('is false overall when any account disagrees', async () => {
    expect(await positionFields.bankUnitsMatch(position(), {}, { injector })).toBe(false);
  });

  it('is empty, and the overall match null, when the bank reported nothing', async () => {
    const other = { ...position(), id: 'business-other' };
    expect(await positionFields.bankBalances(other, {}, { injector })).toEqual([]);
    expect(await positionFields.bankUnitsMatch(other, {}, { injector })).toBeNull();
  });
});

describe('SecurityBankBalance amounts', () => {
  it('reports a value in a known currency, and null for an unknown one', async () => {
    const [main, kids] = await positionFields.bankBalances(position(), {}, { injector });

    expect(await balanceFields.value(main, {}, { injector })).toMatchObject({
      raw: 1000,
      currency: 'USD',
    });
    expect(await balanceFields.value(kids, {}, { injector })).toBeNull();
    expect(await balanceFields.valueIls(kids, {}, { injector })).toMatchObject({
      raw: 3600,
      currency: 'ILS',
    });
  });
});
