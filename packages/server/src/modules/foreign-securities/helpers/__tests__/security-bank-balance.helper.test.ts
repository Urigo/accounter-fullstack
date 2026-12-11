import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  allBankUnitsMatch,
  BANK_UNITS_TOLERANCE,
  buildBankBalanceSnapshots,
  derivedQuantityAsOf,
  reconcileBankBalance,
  type BankBalanceRow,
  type BankBalanceSnapshot,
} from '../security-bank-balance.helper.js';
import { ownedAccountKey } from '../security-account.helper.js';
import type { PositionExecution } from '../security-position.helper.js';

// Made-up values only, never taken from a real bank response.
const OWNER_ID = '00000000-0000-0000-0000-00000000b5b6';
const ACCOUNT = { bankNumber: 12, branchNumber: 999, accountNumber: 900001 };
const OTHER_ACCOUNT = { bankNumber: 12, branchNumber: 998, accountNumber: 900002 };

const date = (value: string) => value as TimelessDateString;

function row(overrides: Partial<BankBalanceRow> = {}): BankBalanceRow {
  return {
    owner_id: OWNER_ID,
    bank_number: ACCOUNT.bankNumber,
    branch_number: ACCOUNT.branchNumber,
    account_number: ACCOUNT.accountNumber,
    security_key: '99000001',
    as_of_date: date('2026-03-10'),
    scraped_at: new Date('2026-03-10T13:00:00Z'),
    units: '40',
    morning_units: '40',
    last_rate: '25',
    average_price: '20',
    value: '1000',
    value_ils: '3600',
    average_price_value: '800',
    currency_code: 'USD',
    listed: true,
    ...overrides,
  };
}

function snapshot(overrides: Partial<BankBalanceSnapshot> = {}): BankBalanceSnapshot {
  return {
    ownerId: OWNER_ID,
    account: ACCOUNT,
    asOfDate: date('2026-03-10'),
    scrapedAt: new Date('2026-03-10T13:00:00Z'),
    listed: true,
    units: 40,
    morningUnits: 40,
    lastRate: 25,
    averagePrice: 20,
    value: 1000,
    valueIls: 3600,
    averagePriceValue: 800,
    currencyCode: 'USD',
    ...overrides,
  };
}

function execution(overrides: Partial<PositionExecution> = {}): PositionExecution {
  return {
    trade_date: date('2026-01-05'),
    trade_type: 'קניה',
    nv: '10',
    net_value_trade_currency: '-800.00',
    trade_currency: 'דולר ארה"ב',
    ...overrides,
  };
}

/** A 1:4 split booked as a transfer in of three more units per unit held, at no cost. */
const splitTransferIn = execution({
  trade_date: date('2026-02-01'),
  trade_type: 'העברה לזכות הפקדון',
  nv: '30',
  net_value_trade_currency: '0',
});

const noLatestDates = new Map<string, TimelessDateString>();

describe('buildBankBalanceSnapshots', () => {
  it('reports the latest day of each account', () => {
    const snapshots = buildBankBalanceSnapshots(
      [
        row({ as_of_date: date('2026-03-09'), units: '35' }),
        row(),
        row({
          branch_number: OTHER_ACCOUNT.branchNumber,
          account_number: OTHER_ACCOUNT.accountNumber,
          units: '5',
        }),
      ],
      noLatestDates,
    );

    expect(snapshots.map(s => [s.account.accountNumber, s.asOfDate, s.units])).toEqual([
      [OTHER_ACCOUNT.accountNumber, '2026-03-10', 5],
      [ACCOUNT.accountNumber, '2026-03-10', 40],
    ]);
    expect(snapshots[1]).toMatchObject({ listed: true, lastRate: 25, valueIls: 3600 });
  });

  it('adds up keys that name the same security, dropping per-unit figures they disagree on', () => {
    const [combined] = buildBankBalanceSnapshots(
      [
        row(),
        row({
          security_key: '99000002',
          units: '2',
          morning_units: '2',
          value: '50',
          last_rate: '2500',
        }),
      ],
      noLatestDates,
    );

    expect(combined).toMatchObject({
      units: 42,
      morningUnits: 42,
      value: 1050,
      lastRate: null,
      averagePrice: 20,
      currencyCode: 'USD',
    });
  });

  it('adds up two sub-accounts of one security, keeping the per-unit figures they share', () => {
    // The loader returns one row per key and sub-account; these two differ in sub-account only.
    const [combined] = buildBankBalanceSnapshots(
      [row(), row({ units: '4', morning_units: '4', value: '100', value_ils: '360' })],
      noLatestDates,
    );

    expect(combined).toMatchObject({
      units: 44,
      morningUnits: 44,
      value: 1100,
      valueIls: 3960,
      lastRate: 25,
      averagePrice: 20,
    });
  });

  it('takes the per-unit figures from the rows still listed, not from one emptied earlier in the day', () => {
    // An emptied row keeps the price and currency of the earlier scrape that last listed it.
    const emptied = {
      units: '0',
      morning_units: '4',
      value: '0',
      value_ils: '0',
      last_rate: '22',
      average_price: '18',
      currency_code: 'EUR',
      listed: false,
    };
    const [subAccounts] = buildBankBalanceSnapshots([row(), row(emptied)], noLatestDates);
    const [keys] = buildBankBalanceSnapshots(
      [row(), row({ ...emptied, security_key: '99000002' })],
      noLatestDates,
    );

    for (const snapshot of [subAccounts, keys]) {
      expect(snapshot).toMatchObject({
        listed: true,
        units: 40,
        morningUnits: 44,
        lastRate: 25,
        averagePrice: 20,
        currencyCode: 'USD',
      });
    }
  });

  it('leaves a sum out when one of the keys lacks the figure', () => {
    const [combined] = buildBankBalanceSnapshots(
      [row(), row({ security_key: '99000002', morning_units: null, value: null })],
      noLatestDates,
    );

    expect(combined.morningUnits).toBeNull();
    expect(combined.value).toBeNull();
  });

  it('reports a holding its account no longer lists as held at zero on the account latest day', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-12')]]);
    const [sold] = buildBankBalanceSnapshots([row()], latestDates);

    expect(sold).toMatchObject({
      asOfDate: '2026-03-12',
      listed: false,
      scrapedAt: null,
      units: 0,
      morningUnits: null,
      value: null,
      valueIls: null,
      currencyCode: null,
    });
  });

  it('keeps a holding listed on its account latest day', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-10')]]);
    const [held] = buildBankBalanceSnapshots([row()], latestDates);
    expect(held.listed).toBe(true);
  });

  it('is empty without rows', () => {
    expect(buildBankBalanceSnapshots([], noLatestDates)).toEqual([]);
  });

  it('reports a scraped account the holding was traded in but never listed in as held at zero', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, OTHER_ACCOUNT), date('2026-03-12')]]);
    const firstTradeDate = date('2026-01-05');
    const snapshots = buildBankBalanceSnapshots([row()], latestDates, [
      { ownerId: OWNER_ID, account: ACCOUNT, firstTradeDate },
      { ownerId: OWNER_ID, account: OTHER_ACCOUNT, firstTradeDate },
      { ownerId: OWNER_ID, account: OTHER_ACCOUNT, firstTradeDate },
    ]);

    expect(snapshots.map(s => [s.account.accountNumber, s.listed, s.units, s.asOfDate])).toEqual([
      [OTHER_ACCOUNT.accountNumber, false, 0, '2026-03-12'],
      [ACCOUNT.accountNumber, true, 40, '2026-03-10'],
    ]);
  });

  it('leaves out an account the holding was traded in that was never scraped', () => {
    expect(
      buildBankBalanceSnapshots([], noLatestDates, [
        { ownerId: OWNER_ID, account: ACCOUNT, firstTradeDate: date('2026-01-05') },
      ]),
    ).toEqual([]);
  });

  it('leaves out an account not scraped since the holding was first traded in it', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-01')]]);
    expect(
      buildBankBalanceSnapshots([], latestDates, [
        { ownerId: OWNER_ID, account: ACCOUNT, firstTradeDate: date('2026-03-05') },
      ]),
    ).toEqual([]);
  });

  it('reports an account scraped on the day of the first execution', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-05')]]);
    const [unlisted] = buildBankBalanceSnapshots([], latestDates, [
      { ownerId: OWNER_ID, account: ACCOUNT, firstTradeDate: date('2026-03-05') },
    ]);
    expect(unlisted).toMatchObject({ listed: false, asOfDate: '2026-03-05' });
  });
});

describe('derivedQuantityAsOf', () => {
  const executions = [
    execution(),
    execution({ trade_date: date('2026-03-10'), nv: '5', net_value_trade_currency: '-500' }),
  ];

  it('counts the executions before the day for the start of it', () => {
    expect(derivedQuantityAsOf(executions, date('2026-03-10'), true)).toBe(10);
  });

  it('counts the day itself for the end of it', () => {
    expect(derivedQuantityAsOf(executions, date('2026-03-10'), false)).toBe(15);
  });
});

describe('reconcileBankBalance', () => {
  it('matches when a split booked as a transfer in brings the units to the bank figure', () => {
    const reconciled = reconcileBankBalance(snapshot(), [execution(), splitTransferIn]);

    expect(reconciled.derivedQuantity).toBe(40);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('flags a split the executions are missing', () => {
    const reconciled = reconcileBankBalance(snapshot(), [execution()]);

    expect(reconciled.derivedQuantity).toBe(10);
    expect(reconciled.unitsMatch).toBe(false);
  });

  it('compares the morning units, so a trade later in the day does not count', () => {
    const reconciled = reconcileBankBalance(snapshot({ units: 45, morningUnits: 40 }), [
      execution(),
      splitTransferIn,
      execution({ trade_date: date('2026-03-10'), nv: '5', net_value_trade_currency: '-125' }),
    ]);

    expect(reconciled.derivedQuantity).toBe(40);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('matches a split booked as a transfer on the day itself, already in the morning units', () => {
    const splitOnTheDay = { ...splitTransferIn, trade_date: date('2026-03-10') };
    const reconciled = reconcileBankBalance(snapshot(), [execution(), splitOnTheDay]);

    expect(reconciled.derivedQuantity).toBe(40);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('still matches the plain start of day when the bank books the split only later', () => {
    const splitOnTheDay = { ...splitTransferIn, trade_date: date('2026-03-10') };
    const reconciled = reconcileBankBalance(snapshot({ morningUnits: 10 }), [
      execution(),
      splitOnTheDay,
    ]);

    expect(reconciled.derivedQuantity).toBe(10);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('does not count a buy on the day itself towards the morning units', () => {
    const reconciled = reconcileBankBalance(snapshot({ morningUnits: 15 }), [
      execution(),
      execution({ trade_date: date('2026-03-10'), nv: '5', net_value_trade_currency: '-125' }),
    ]);

    expect(reconciled.derivedQuantity).toBe(10);
    expect(reconciled.unitsMatch).toBe(false);
  });

  it('falls back to the current units through the day without morning units', () => {
    const reconciled = reconcileBankBalance(snapshot({ units: 45, morningUnits: null }), [
      execution(),
      splitTransferIn,
      execution({ trade_date: date('2026-03-10'), nv: '5', net_value_trade_currency: '-125' }),
    ]);

    expect(reconciled.derivedQuantity).toBe(45);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('tolerates fractional residue within the tolerance, and no more', () => {
    const fractional = [execution({ nv: '0.1' }), execution({ nv: '0.2' })];

    expect(reconcileBankBalance(snapshot({ morningUnits: 0.3 }), fractional).unitsMatch).toBe(true);
    expect(
      reconcileBankBalance(snapshot({ morningUnits: 0.3 + BANK_UNITS_TOLERANCE * 2 }), fractional)
        .unitsMatch,
    ).toBe(false);
  });

  it('flags an unlisted holding bought on the day of the scrape, since it is held by the end of it', () => {
    const reconciled = reconcileBankBalance(
      snapshot({ listed: false, units: 0, morningUnits: null, asOfDate: date('2026-03-12') }),
      [execution({ trade_date: date('2026-03-12') })],
    );

    expect(reconciled.derivedQuantity).toBe(10);
    expect(reconciled.unitsMatch).toBe(false);
  });

  it('matches a full sale on the day of the scrape once its execution is ingested, and not before', () => {
    const soldOut = snapshot({
      listed: false,
      units: 0,
      morningUnits: null,
      asOfDate: date('2026-03-12'),
    });
    const sale = execution({ trade_date: date('2026-03-12'), trade_type: 'מכירה', nv: '10' });

    const ingested = reconcileBankBalance(soldOut, [execution(), sale]);
    expect(ingested.derivedQuantity).toBe(0);
    expect(ingested.unitsMatch).toBe(true);

    const notYetIngested = reconcileBankBalance(soldOut, [execution()]);
    expect(notYetIngested.derivedQuantity).toBe(10);
    expect(notYetIngested.unitsMatch).toBe(false);
  });

  it('flags an unlisted holding the day of the scrape both sold and bought back', () => {
    const reconciled = reconcileBankBalance(
      snapshot({ listed: false, units: 0, morningUnits: null, asOfDate: date('2026-03-12') }),
      [
        execution(),
        execution({ trade_date: date('2026-03-12'), trade_type: 'מכירה', nv: '10' }),
        execution({ trade_date: date('2026-03-12'), nv: '5', net_value_trade_currency: '-125' }),
      ],
    );

    expect(reconciled.derivedQuantity).toBe(5);
    expect(reconciled.unitsMatch).toBe(false);
  });

  it('flags an unlisted holding the executions still hold', () => {
    const reconciled = reconcileBankBalance(
      snapshot({ listed: false, units: 0, morningUnits: null, asOfDate: date('2026-03-12') }),
      [execution()],
    );

    expect(reconciled.derivedQuantity).toBe(10);
    expect(reconciled.unitsMatch).toBe(false);
  });

  it('matches a holding the bank no longer lists when the executions sold it all', () => {
    const reconciled = reconcileBankBalance(
      snapshot({ listed: false, units: 0, morningUnits: null, asOfDate: date('2026-03-12') }),
      [execution(), execution({ trade_date: date('2026-03-11'), trade_type: 'מכירה', nv: '10' })],
    );

    expect(reconciled.derivedQuantity).toBe(0);
    expect(reconciled.unitsMatch).toBe(true);
  });
});

describe('a sub-account sold out during the day', () => {
  it('still matches, its emptied row keeping the morning units the executions start the day with', () => {
    // The upload keeps sub-account 2 at zero units, with its morning units, once a later scrape of
    // the day no longer lists it.
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-10')]]);
    const [held] = buildBankBalanceSnapshots(
      [
        row({ units: '10', morning_units: '10' }),
        row({ units: '0', morning_units: '4', value: '0', value_ils: '0', listed: false }),
      ],
      latestDates,
    );
    const reconciled = reconcileBankBalance(held, [
      execution({ nv: '14' }),
      execution({ trade_date: date('2026-03-10'), trade_type: 'מכירה', nv: '4' }),
    ]);

    expect(held).toMatchObject({ listed: true, units: 10, morningUnits: 14 });
    expect(reconciled.derivedQuantity).toBe(14);
    expect(reconciled.unitsMatch).toBe(true);
  });

  it('reports a holding whose every row the day emptied as no longer listed, compared at the end of the day', () => {
    const latestDates = new Map([[ownedAccountKey(OWNER_ID, ACCOUNT), date('2026-03-10')]]);
    const [soldOut] = buildBankBalanceSnapshots(
      [row({ units: '0', morning_units: '10', value: '0', value_ils: '0', listed: false })],
      latestDates,
    );
    const sold = [
      execution(),
      execution({ trade_date: date('2026-03-10'), trade_type: 'מכירה', nv: '10' }),
    ];

    expect(soldOut).toMatchObject({
      listed: false,
      units: 0,
      morningUnits: null,
      scrapedAt: new Date('2026-03-10T13:00:00Z'),
    });
    expect(reconcileBankBalance(soldOut, sold).unitsMatch).toBe(true);
    // The sale not ingested yet: the morning units would have hidden it.
    expect(reconcileBankBalance(soldOut, [execution()]).unitsMatch).toBe(false);
  });
});

describe('allBankUnitsMatch', () => {
  it('is null when the bank reported nothing', () => {
    expect(allBankUnitsMatch([])).toBeNull();
  });

  it('is true only when every account matches', () => {
    const matching = reconcileBankBalance(snapshot(), [execution(), splitTransferIn]);
    const mismatching = reconcileBankBalance(snapshot(), [execution()]);

    expect(allBankUnitsMatch([matching])).toBe(true);
    expect(allBankUnitsMatch([matching, mismatching])).toBe(false);
  });
});
