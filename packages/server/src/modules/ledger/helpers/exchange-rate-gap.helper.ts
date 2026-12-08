import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../types.js';

/**
 * Applied rates further than this from the official rate are flagged: 2%, above the usual bank
 * spread, so a conversion priced with a wider margin of its own stands out.
 */
export const EXCHANGE_RATE_GAP_THRESHOLD = 0.02;

/** Amounts below this, in their own currency, count as settled: rounding, not a conversion. */
const SETTLED_TOLERANCE = 0.01;

/**
 * One business settled in a currency other than the one it was owed in: within the charge, its
 * records leave `fromAmount` of `from` on one side and `toAmount` of `to` on the other, with every
 * other currency settled. The ledger balances that with an exchange-rate record, so
 * `toAmount / fromAmount` is the rate the conversion was actually made at.
 */
export type CrossCurrencySettlement = {
  entityId: string;
  from: Currency;
  to: Currency;
  fromAmount: number;
  toAmount: number;
  /** the latest date among the records that settled it: the conversion's date */
  date: TimelessDateString;
};

type EntitySide = {
  entityId: string | null;
  foreignAmount: string | null;
  localAmount: string | null;
};

function sidesOf(record: IGetLedgerRecordsByChargesIdsResult): {
  debit: EntitySide[];
  credit: EntitySide[];
} {
  return {
    debit: [
      {
        entityId: record.debit_entity1,
        foreignAmount: record.debit_foreign_amount1,
        localAmount: record.debit_local_amount1,
      },
      {
        entityId: record.debit_entity2,
        foreignAmount: record.debit_foreign_amount2,
        localAmount: record.debit_local_amount2,
      },
    ],
    credit: [
      {
        entityId: record.credit_entity1,
        foreignAmount: record.credit_foreign_amount1,
        localAmount: record.credit_local_amount1,
      },
      {
        entityId: record.credit_entity2,
        foreignAmount: record.credit_foreign_amount2,
        localAmount: record.credit_local_amount2,
      },
    ],
  };
}

function involvesAny(record: IGetLedgerRecordsByChargesIdsResult, ids: Set<string>): boolean {
  return [
    record.debit_entity1,
    record.debit_entity2,
    record.credit_entity1,
    record.credit_entity2,
  ].some(id => !!id && ids.has(id));
}

/**
 * A "Foreign currency balance" record, which the ledger adds to close each currency of a charge
 * settled across currencies: it books the business on one side only, or on both sides at once.
 * Counting it would close the very currencies that show the settlement.
 */
function isCurrencyBalanceRecord(record: IGetLedgerRecordsByChargesIdsResult): boolean {
  const debits = [record.debit_entity1, record.debit_entity2].filter(Boolean);
  const credits = [record.credit_entity1, record.credit_entity2].filter(Boolean);
  if (debits.length === 0 || credits.length === 0) {
    return true;
  }
  return debits.some(id => credits.includes(id));
}

/**
 * Finds the businesses a charge settled across currencies. Per entity, it nets each currency over
 * the charge's ledger records (debits positive, credits negative; local-currency records by their
 * local amount). A cross-currency settlement is exactly two currencies left unsettled, with opposite
 * signs. Records that book an exchange-rate difference, and the currency-balance records that close
 * each currency, are left out: they are the result of the conversion, not part of it.
 */
export function findCrossCurrencySettlements(
  records: readonly IGetLedgerRecordsByChargesIdsResult[],
  options: {
    localCurrency: Currency;
    /** the exchange-rate tax categories, whose records balance the conversion */
    exchangeRateAccountIds: readonly string[];
  },
): CrossCurrencySettlement[] {
  const excluded = new Set(options.exchangeRateAccountIds);
  const nets = new Map<string, Map<Currency, number>>();
  const latestDates = new Map<string, Map<Currency, TimelessDateString>>();

  for (const record of records) {
    if (involvesAny(record, excluded) || isCurrencyBalanceRecord(record)) {
      continue;
    }
    const currency = record.currency as Currency;
    const isLocal = currency === options.localCurrency;
    const { debit, credit } = sidesOf(record);
    for (const [sides, sign] of [
      [debit, 1],
      [credit, -1],
    ] as const) {
      for (const side of sides) {
        if (!side.entityId) {
          continue;
        }
        const amount = Number(isLocal ? side.localAmount : side.foreignAmount);
        if (!amount || Number.isNaN(amount)) {
          continue;
        }
        const entityNets = nets.get(side.entityId) ?? new Map<Currency, number>();
        entityNets.set(currency, (entityNets.get(currency) ?? 0) + sign * amount);
        nets.set(side.entityId, entityNets);

        const entityDates =
          latestDates.get(side.entityId) ?? new Map<Currency, TimelessDateString>();
        const previous = entityDates.get(currency);
        if (!previous || record.value_date > previous) {
          entityDates.set(currency, record.value_date);
        }
        latestDates.set(side.entityId, entityDates);
      }
    }
  }

  const settlements: CrossCurrencySettlement[] = [];
  for (const [entityId, entityNets] of nets) {
    const open = Array.from(entityNets.entries()).filter(
      ([, net]) => Math.abs(net) > SETTLED_TOLERANCE,
    );
    if (open.length !== 2) {
      continue;
    }
    const [[currencyA, netA], [currencyB, netB]] = open;
    if (Math.sign(netA) === Math.sign(netB)) {
      continue;
    }
    // what the entity was owed (its credit side) is the currency converted from
    const [owed, paid] =
      netA < 0
        ? [
            { currency: currencyA, net: netA },
            { currency: currencyB, net: netB },
          ]
        : [
            { currency: currencyB, net: netB },
            { currency: currencyA, net: netA },
          ];
    const entityDates = latestDates.get(entityId)!;
    const dates = [entityDates.get(owed.currency)!, entityDates.get(paid.currency)!].sort();
    settlements.push({
      entityId,
      from: owed.currency,
      to: paid.currency,
      fromAmount: Math.abs(owed.net),
      toAmount: Math.abs(paid.net),
      date: dates[1],
    });
  }
  return settlements;
}

/** The parent of the GraphQL `ExchangeRateGap` type. */
export type ExchangeRateGapProto = CrossCurrencySettlement & {
  appliedRate: number;
  officialRate: number;
  gapPercent: number;
  exceedsThreshold: boolean;
  thresholdPercent: number;
};

/** How far an applied rate is from the official one, as a fraction: 0.04 is 4% above it. */
export function rateGap(appliedRate: number, officialRate: number): number {
  return appliedRate / officialRate - 1;
}
