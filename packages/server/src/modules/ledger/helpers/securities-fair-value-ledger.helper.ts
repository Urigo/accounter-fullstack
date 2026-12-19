import { GraphQLError } from 'graphql';
import type { SecuritiesTaxCategoryKey } from '../../../__generated__/types.js';
import { EMPTY_UUID } from '../../../shared/constants.js';
import type { Currency } from '../../../shared/enums.js';
import { differenceInTimelessDays } from '../../../shared/helpers/timeless-date.js';
import type { LedgerProto, TimelessDateString } from '../../../shared/types/index.js';
import {
  securitiesTaxCategoryLabel,
  type SecuritiesTaxCategoryIds,
} from '../../admin-context/helpers/securities-context.helper.js';
import {
  calculateFifoHolding,
  type CostBasisExecution,
  type CostBasisOptions,
} from '../../foreign-securities/helpers/security-cost-basis.helper.js';
import {
  currencyOfSecurityLabel,
  isCancelledExecution,
} from '../../foreign-securities/helpers/security-execution-enums.helper.js';

export const SECURITIES_FAIR_VALUE_LEDGER_DESCRIPTION = 'Fair value of marketable security';
export const SECURITIES_FAIR_VALUE_REVERSAL_LEDGER_DESCRIPTION =
  'Reversal of fair value of marketable security';

/** Below this, an amount is float noise rather than something to book */
const MIN_AMOUNT = 0.005;
/** Fractional units (funds, ETFs) leave float residue; anything below this counts as nothing */
const UNITS_EPSILON = 1e-6;

/** The year a fair value charge measures, from its description: the 4-digit year in it */
export function fairValueYearOfDescription(description: string | null): number | null {
  const match = description?.match(/\b(\d{4})\b/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  return Number.isInteger(year) && year >= 2000 ? year : null;
}

/** The charge description `generateSecuritiesFairValueCharge` creates, carrying the year */
export function fairValueChargeDescription(year: number): string {
  return `Securities fair value charge for ${year}`;
}

/** The securities settings a fair value charge books to: the charge is tagged with the first */
export const FAIR_VALUE_TAX_CATEGORY_KEYS = [
  'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
  'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
  'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
] as const satisfies readonly SecuritiesTaxCategoryKey[];

/**
 * The `extensions.code` of the error a financial charge mutation throws when the owner's
 * securities settings lack a tax category it books to. The client keys its "open the settings"
 * notice on it, so keep the two in step.
 */
export const SECURITIES_SETTINGS_MISSING_CODE = 'SECURITIES_SETTINGS_MISSING';

/** The fair value tax categories the owner's securities settings have not set */
export function missingFairValueTaxCategories(
  taxCategories: SecuritiesTaxCategoryIds,
): SecuritiesTaxCategoryKey[] {
  return FAIR_VALUE_TAX_CATEGORY_KEYS.filter(key => !taxCategories[key]);
}

/**
 * Why a fair value charge cannot be generated yet, for the person who asked: which settings are
 * missing and where to set them. `extensions` carries the owner and the missing keys, so the client
 * can link to the owner's securities settings.
 */
export function securitiesSettingsMissingError(
  ownerId: string,
  missingKeys: readonly SecuritiesTaxCategoryKey[],
): GraphQLError {
  const labels = missingKeys.map(key => `"${securitiesTaxCategoryLabel(key)}"`);
  const list =
    labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0];
  const noun = labels.length > 1 ? 'tax categories' : 'tax category';
  return new GraphQLError(
    `The securities fair value charge can't be generated yet: choose the ${list} ${noun} in the Securities settings, on the business's Admin tab.`,
    {
      extensions: {
        code: SECURITIES_SETTINGS_MISSING_CODE,
        ownerId,
        missingTaxCategories: [...missingKeys],
      },
    },
  );
}

/** The day the fair value is measured on, and the day it is reversed on */
export function fairValueDates(year: number): {
  measurementDate: TimelessDateString;
  reversalDate: TimelessDateString;
} {
  return {
    measurementDate: `${year}-12-31` as TimelessDateString,
    reversalDate: `${year + 1}-01-01` as TimelessDateString,
  };
}

/** A Marketable security the owner may hold, with what is needed to measure it */
export type SecurityFairValueInput = {
  securityBusinessId: string;
  name: string;
  /** The security's own currency (`businesses_securities.currency_code`), when known */
  currencyCode: Currency | null;
  /** Every ingested execution of the security across the owner's accounts */
  history: readonly CostBasisExecution[];
  /** Lots fund series exchanges brought into the history from an old series, in the holding currency */
  seriesExchanges?: CostBasisOptions;
  /** The price per unit entered by hand for the measurement date, if any. It wins over the bank's */
  price: { price: number; currency: Currency } | null;
  /**
   * The bank's market price on or before the measurement date, per unit as the executions count
   * units (split factor and currency divider applied). Read only when no price was entered.
   */
  marketPrice?: SecurityMarketPriceInput | null;
  /**
   * When the bank has no price on or before the measurement date: whether the security has a bank
   * security number at all, and the earliest price stored after the date. Says why there is none.
   */
  marketPriceGap?: SecurityMarketPriceGap | null;
};

/** Why the bank has no price of a security on or before the measurement date */
export type SecurityMarketPriceGap = {
  /** False when the security has no Bank Hapoalim security number, so no bank price is read */
  hasBankKey: boolean;
  /** The earliest stored price after the date: a later history start, or a latest-only price */
  firstPriceAfter: { date: TimelessDateString; source: 'HISTORY' | 'LAST_KNOWN' } | null;
};

/**
 * The oldest a bank market price may be, in days before the measurement date, to stand for the
 * year-end price. Covers year-end holidays and a few days with no trade; a last known price that
 * lags further is no fair value of the 31/12 holding.
 *
 * A non-traded fund's month-end NAV reaches the bank weeks late. So its 31/12 price is often too
 * old here, and needs entering by hand. And the bank's year-end holdings statement, printed early
 * in January, can value the fund at an earlier NAV than the 31/12 one stored later. That gap is a
 * reconciling item, not an error: see "The bank's year-end holdings statement" in
 * docs/security-prices/mytrade-api.md.
 */
export const MAX_MARKET_PRICE_AGE_DAYS = 14;

/** A bank market price, as the fair value measurement reads it */
export type SecurityMarketPriceInput = {
  /** Price of one unit, in the main unit of `currency` */
  price: number;
  /** Null when the bank's currency code is missing or unknown */
  currency: Currency | null;
  /** The price's own date: the last trading day on or before the measurement date */
  date: TimelessDateString;
  /** False while a split may not be reflected in the price (see SecurityMarketPrice) */
  splitAdjustmentConfirmed: boolean;
};

/** Where the price a security is measured at comes from */
export type FairValuePriceSource = 'MANUAL' | 'MARKET';

export type FairValuePrice = {
  price: number;
  currency: Currency;
  /** The measurement date for an entered price, the trading day for the bank's */
  date: TimelessDateString;
  source: FairValuePriceSource;
};

/**
 * The bank's market price of the input, when it can stand for the year-end price, or why it
 * cannot: there is none, it is more than `MAX_MARKET_PRICE_AGE_DAYS` old, a split may be missing
 * from it, or its currency is unknown.
 */
export function usableMarketPrice(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
): FairValuePrice | { issue: string } {
  const market = input.marketPrice;
  if (!market) {
    return { issue: missingMarketPriceIssue(input.marketPriceGap, measurementDate) };
  }
  if (differenceInTimelessDays(measurementDate, market.date) > MAX_MARKET_PRICE_AGE_DAYS) {
    return {
      issue: `the bank's latest price is from ${market.date}, more than ${MAX_MARKET_PRICE_AGE_DAYS} days before ${measurementDate}`,
    };
  }
  if (!market.splitAdjustmentConfirmed) {
    return { issue: `the bank's ${market.date} price may not reflect a split of the security yet` };
  }
  if (!market.currency) {
    return { issue: `the bank's ${market.date} price has no known currency` };
  }
  return { price: market.price, currency: market.currency, date: market.date, source: 'MARKET' };
}

/** Why the bank has no price on or before the measurement date, as far as is known */
function missingMarketPriceIssue(
  gap: SecurityMarketPriceGap | null | undefined,
  measurementDate: TimelessDateString,
): string {
  if (gap && !gap.hasBankKey) {
    return 'it is not linked to a Bank Hapoalim security number, so no bank price is read';
  }
  const later = gap?.firstPriceAfter;
  if (later?.source === 'LAST_KNOWN') {
    return `the bank gives only its latest price, from ${later.date}, and no past prices: it keeps no daily price history of funds and bonds`;
  }
  if (later) {
    return `the bank's price history of it starts on ${later.date}, after ${measurementDate}`;
  }
  return 'no bank price is stored for it; check the last securities price scrape';
}

/**
 * The price a holding is measured at: the one entered for the measurement date, else the bank's
 * usable market price. Null, with why the bank's price cannot be used, when there is neither.
 */
export function pickFairValuePrice(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
): FairValuePrice | { issue: string } {
  if (input.price) {
    return { ...input.price, date: measurementDate, source: 'MANUAL' };
  }
  return usableMarketPrice(input, measurementDate);
}

/**
 * The currency the holding was paid in, which its cost is kept in: the cash leg of its earliest
 * live execution that reports one, else the security's own currency
 */
export function holdingCurrencyOf(input: SecurityFairValueInput): Currency | null {
  for (const execution of input.history) {
    if (isCancelledExecution(execution)) {
      continue;
    }
    const currency =
      currencyOfSecurityLabel(execution.settlement_currency) ??
      currencyOfSecurityLabel(execution.trade_currency);
    if (currency) {
      return currency;
    }
  }
  return input.currencyCode;
}

/**
 * A Marketable security as held at the end of the measurement date: the units and their FIFO cost,
 * and, when it cannot be measured whatever its price, why. The year-end prices screen lists these,
 * and the fair value measurement starts from them.
 */
export type YearEndHolding = {
  input: SecurityFairValueInput;
  /** The date the holding is as of */
  measurementDate: TimelessDateString;
  /** The holding currency; null when the security reports none */
  currency: Currency | null;
  /** Units held; null when they are not known (no currency to replay the history in) */
  units: number | null;
  /** FIFO cost of the units held, in the holding currency; null when it is not known */
  costForeign: number | null;
  /** Why the holding cannot be measured whatever its price; null when it can */
  issue: string | null;
};

/**
 * The owner's Marketable holdings at the end of the measurement date, sorted by name: each security
 * with units held, and each whose units cannot be worked out. A security sold off or never bought
 * is left out.
 */
export function assessYearEndHoldings(
  inputs: readonly SecurityFairValueInput[],
  measurementDate: TimelessDateString,
): YearEndHolding[] {
  const holdings: YearEndHolding[] = [];
  for (const input of inputs) {
    const currency = holdingCurrencyOf(input);
    if (!currency) {
      if (input.history.length > 0) {
        holdings.push({
          input,
          measurementDate,
          currency: null,
          units: null,
          costForeign: null,
          issue: 'it reports no currency, so the units held and their cost are not known',
        });
      }
      continue;
    }
    const holding = calculateFifoHolding(
      input.history,
      measurementDate,
      currency,
      input.seriesExchanges,
    );
    if (holding.units <= UNITS_EPSILON) {
      continue;
    }
    let issue: string | null = null;
    if (holding.openingPositionUnknown) {
      issue =
        'the ingested history starts mid-position, so the units held and their cost are not known';
    } else if (holding.unknownCostUnits > UNITS_EPSILON) {
      issue = `${formatUnits(holding.unknownCostUnits)} of the units have no known cost (transferred in or distributed)`;
    }
    holdings.push({
      input,
      measurementDate,
      currency,
      units: holding.units,
      costForeign: issue ? null : holding.costForeign,
      issue,
    });
  }
  return holdings.sort(
    (a, b) =>
      a.input.name.localeCompare(b.input.name) ||
      a.input.securityBusinessId.localeCompare(b.input.securityBusinessId),
  );
}

/** One security measured at fair value on the measurement date */
export type SecurityFairValueMeasurement = {
  securityBusinessId: string;
  name: string;
  currency: Currency;
  units: number;
  price: number;
  /** Entered by hand, or the bank's market price */
  priceSource: FairValuePriceSource;
  /** The date of the price: the measurement date for an entered one, the trading day for the bank's */
  priceDate: TimelessDateString;
  /** Units × price, in the holding currency */
  fairValueForeign: number;
  /** FIFO cost of the units held, in the holding currency */
  costForeign: number;
  /** The holding currency's rate to the local currency on the measurement date */
  rate: number;
  /** (fair value − cost) × rate: positive for a gain, negative for a loss */
  adjustmentLocal: number;
};

/**
 * Measures each Marketable security held at the end of the measurement date at its year-end price
 * (see `pickFairValuePrice`: the entered one, else the bank's market price), against the FIFO cost
 * of the units held. The difference is priced at the measurement date's
 * rate: the holding itself is carried at cost, and the year-end exchange revaluation brings that
 * cost to the same rate, so this is the price part alone.
 *
 * A security that cannot be measured is left out with an error saying why: no usable price, a price in
 * another currency, units of unknown cost, or a history that starts mid-position. Those without a
 * price are also counted, so the charge can point to the year-end prices screen.
 */
export function measureSecuritiesFairValue(params: {
  inputs: readonly SecurityFairValueInput[];
  measurementDate: TimelessDateString;
  /** Rates to the local currency on the measurement date, by holding currency */
  rates: ReadonlyMap<Currency, number>;
}): { measurements: SecurityFairValueMeasurement[]; errors: string[]; missingPriceCount: number } {
  const measurements: SecurityFairValueMeasurement[] = [];
  const errors: string[] = [];
  let missingPriceCount = 0;

  for (const { input, currency, units, costForeign, issue } of assessYearEndHoldings(
    params.inputs,
    params.measurementDate,
  )) {
    if (!currency || units == null) {
      errors.push(`Security "${input.name}" reports no currency, so it cannot be measured`);
      continue;
    }
    const describeHolding = `${formatUnits(units)} units of "${input.name}" held on ${params.measurementDate}`;
    if (issue || costForeign == null) {
      errors.push(`${describeHolding}: ${issue}`);
      continue;
    }
    const price = pickFairValuePrice(input, params.measurementDate);
    if ('issue' in price) {
      missingPriceCount += 1;
      errors.push(
        `${describeHolding}: no price is set for ${params.measurementDate}, and ${price.issue}. Set it on the year-end prices screen`,
      );
      continue;
    }
    if (price.currency !== currency) {
      const whose = price.source === 'MANUAL' ? 'its' : "the bank's";
      errors.push(
        `${describeHolding}: ${whose} ${price.date} price is in ${price.currency}, but the holding is in ${currency}`,
      );
      continue;
    }
    const rate = params.rates.get(currency);
    if (rate == null || !Number.isFinite(rate)) {
      errors.push(`No ${currency} exchange rate for ${params.measurementDate}`);
      continue;
    }

    const fairValueForeign = units * price.price;
    measurements.push({
      securityBusinessId: input.securityBusinessId,
      name: input.name,
      currency,
      units,
      price: price.price,
      priceSource: price.source,
      priceDate: price.date,
      fairValueForeign,
      costForeign,
      rate,
      adjustmentLocal: (fairValueForeign - costForeign) * rate,
    });
  }

  // already in name order: the holdings are
  return { measurements, errors, missingPriceCount };
}

function formatUnits(units: number): string {
  return Number(units.toFixed(6)).toString();
}

function formatForeign(amount: number, currency: Currency): string {
  return `${amount.toFixed(2)} ${currency}`;
}

/**
 * The fair value entries of the measurements: one on the measurement date for each security whose
 * fair value differs from its cost, and its mirror on the reversal date, so the books are back at
 * cost from the next year on. A gain debits the adjustment and credits the gain category; a loss
 * debits the loss category and credits the adjustment. All in the local currency.
 */
export function buildFairValueLedgerEntries(params: {
  measurements: readonly SecurityFairValueMeasurement[];
  measurementDate: TimelessDateString;
  reversalDate: TimelessDateString;
  taxCategories: { adjustment: string; gain: string; loss: string };
  defaultLocalCurrency: Currency;
  ownerId: string;
  chargeId: string;
}): LedgerProto[] {
  const { taxCategories } = params;
  const measurementEntries: LedgerProto[] = [];
  const reversalEntries: LedgerProto[] = [];

  for (const measurement of params.measurements) {
    const amount = Math.abs(measurement.adjustmentLocal);
    if (amount < MIN_AMOUNT) {
      continue;
    }
    const isGain = measurement.adjustmentLocal > 0;
    const debit = isGain ? taxCategories.adjustment : taxCategories.loss;
    const credit = isGain ? taxCategories.gain : taxCategories.adjustment;
    const priceOrigin =
      measurement.priceSource === 'MANUAL'
        ? 'entered price'
        : `bank price of ${measurement.priceDate}`;
    const details = `${formatUnits(measurement.units)} units at ${formatForeign(measurement.price, measurement.currency)} (${priceOrigin}): fair value ${formatForeign(measurement.fairValueForeign, measurement.currency)}, cost ${formatForeign(measurement.costForeign, measurement.currency)}`;

    const base = {
      id: EMPTY_UUID,
      currency: params.defaultLocalCurrency,
      localCurrencyCreditAmount1: amount,
      localCurrencyDebitAmount1: amount,
      ownerId: params.ownerId,
      chargeId: params.chargeId,
      currencyRate: measurement.rate,
    };
    measurementEntries.push({
      ...base,
      invoiceDate: params.measurementDate,
      valueDate: params.measurementDate,
      debitAccountID1: debit,
      creditAccountID1: credit,
      // the adjustment is the counterparty side; it is credited on a loss
      isCreditorCounterparty: !isGain,
      description: `${SECURITIES_FAIR_VALUE_LEDGER_DESCRIPTION} "${measurement.name}" on ${params.measurementDate} (${details})`,
    });
    reversalEntries.push({
      ...base,
      invoiceDate: params.reversalDate,
      valueDate: params.reversalDate,
      debitAccountID1: credit,
      creditAccountID1: debit,
      isCreditorCounterparty: isGain,
      description: `${SECURITIES_FAIR_VALUE_REVERSAL_LEDGER_DESCRIPTION} "${measurement.name}" of ${params.measurementDate}`,
    });
  }

  return [...measurementEntries, ...reversalEntries];
}
