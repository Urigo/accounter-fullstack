import { GraphQLError } from 'graphql';
import type { SecuritiesTaxCategoryKey } from '../../../__generated__/types.js';
import { EMPTY_UUID } from '../../../shared/constants.js';
import type { Currency } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  differenceInTimelessDays,
  maxTimelessDate,
} from '../../../shared/helpers/timeless-date.js';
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
import { SPLIT_EFFECTIVE_WINDOW_DAYS } from '../../foreign-securities/helpers/security-splits.helper.js';
import { stripStornoMark } from './storno-description.helper.js';
import { stripEstimateMark, yearEndRecordDescription } from './year-end-estimate.helper.js';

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
  /**
   * The market-data provider's (EODHD's) close on or before the measurement date, per unit in the
   * main unit of its currency. Measured at only when no price was entered and the bank's cannot be
   * used. Null or absent when the provider has no listing of the security, or no close by then.
   */
  eodPrice?: SecurityEodPriceInput | null;
  /**
   * The dates the bank booked a split of the security on, as far as the executions show (splits of
   * an unreadable ratio included). A provider close near one may count units on the other basis.
   */
  splitDates?: readonly TimelessDateString[];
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

/**
 * The oldest a market-data provider's close of an exchange-traded listing may be, in days before
 * the measurement date, to stand for the year-end price. Shorter than the bank's allowance: the
 * provider keeps a close for every trading day, so the last one before 31/12 is at most a long
 * weekend and the year-end holidays away. An older last close means the listing stopped trading
 * (suspended, delisted, thinly traded), and its price is no fair value of the 31/12 holding
 * without a person's look.
 */
export const MAX_EOD_PRICE_AGE_DAYS = 7;

/**
 * The same for a fund's NAV (a listing on one of `EOD_FUND_EXCHANGES`): a fund may publish a NAV
 * once a week, so its last one on or before 31/12 can be older. The bank's allowance.
 */
export const MAX_EOD_FUND_PRICE_AGE_DAYS = MAX_MARKET_PRICE_AGE_DAYS;

/** The provider's exchange codes (the symbol's suffix) of non-traded funds, priced by NAV */
const EOD_FUND_EXCHANGES = new Set(['EUFUND']);

/**
 * The provider's exchange codes of bonds. A bond's quote is a percent of par, clean of accrued
 * interest on most markets and not on others, so it is never read as a price per unit.
 */
const EOD_BOND_EXCHANGES = new Set(['BOND', 'GBOND']);

/** The exchange code of a provider symbol: what follows its last dot (`VOO.US` → `US`) */
function eodExchangeOf(symbol: string): string {
  return symbol.slice(symbol.lastIndexOf('.') + 1).toUpperCase();
}

/**
 * A split takes effect on the market up to this many days before the bank books it
 * (`SPLIT_EFFECTIVE_WINDOW_DAYS`). Between the two, the provider's close is already on the basis
 * after the split while the books still count the units from before it.
 *
 * So a provider close of day D is refused when the bank booked a split after D and by the later of
 * the measurement date and D plus this window: the close and the units held on the measurement
 * date may then be on different bases. The bank's own price is brought to the books' basis by its
 * split adjustment; a provider close is not. A split booked after the measurement date is only
 * seen once its execution is ingested, so a charge generated before that cannot know of it.
 */
export const EOD_PRICE_SPLIT_WINDOW_DAYS = SPLIT_EFFECTIVE_WINDOW_DAYS;

/** A market-data provider's close, as the fair value measurement reads it */
export type SecurityEodPriceInput = {
  /** The close of one unit as traded on `date`, not adjusted for later splits or dividends */
  price: number;
  /** Null when the listing's price unit is not a currency the app knows */
  currency: Currency | null;
  /** The close's own date: the last trading day on or before the measurement date */
  date: TimelessDateString;
  /**
   * Whether the provider was asked for the listing's closes up to the measurement date. When not,
   * this is only the last close stored so far, and a later one may still come.
   */
  fetchedThroughDate: boolean;
  /** The provider, e.g. EODHD */
  provider: string;
  /** The provider's symbol of the listing the close is of, e.g. VOO.US */
  symbol: string;
};

/**
 * Where the price a security is measured at comes from: entered by hand, the bank's market price,
 * or a market-data provider's close
 */
export type FairValuePriceSource = 'MANUAL' | 'MARKET' | 'EOD';

export type FairValuePrice = {
  price: number;
  currency: Currency;
  /** The measurement date for an entered price, the trading day for the bank's or a provider's */
  date: TimelessDateString;
  source: FairValuePriceSource;
  /** For a provider's close: the provider and its symbol of the listing, e.g. "EODHD VOO.US" */
  listing?: string;
};

export type FairValuePriceOptions = {
  /**
   * The measurement date has not passed, and the latest known price is to stand in for its own:
   * neither its age nor closes still to come rule it out
   */
  estimate?: boolean;
};

/**
 * The bank's market price of the input, when it can stand for the year-end price, or why it
 * cannot: there is none, it is more than `MAX_MARKET_PRICE_AGE_DAYS` old, a split may be missing
 * from it, or its currency is unknown.
 */
export function usableMarketPrice(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
  { estimate = false }: FairValuePriceOptions = {},
): FairValuePrice | { issue: string } {
  const market = input.marketPrice;
  if (!market) {
    return { issue: missingMarketPriceIssue(input.marketPriceGap, measurementDate) };
  }
  if (
    !estimate &&
    differenceInTimelessDays(measurementDate, market.date) > MAX_MARKET_PRICE_AGE_DAYS
  ) {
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
 * The market-data provider's close of the input, when it can stand for the year-end price, or why
 * it cannot: the bank's price may be missing a split (so the units in the books are in doubt), it
 * is a bond quote, it is more than `MAX_EOD_PRICE_AGE_DAYS` old
 * (`MAX_EOD_FUND_PRICE_AGE_DAYS` for a fund's NAV), the closes up to the measurement date are not
 * all fetched yet (so a later one may still come), its currency is unknown or is not the
 * holding's (a close is never converted: another currency means another listing than the one the
 * holding trades on), or the bank booked a split of the security soon after it. Null when the provider
 * has no close of the security at all.
 *
 * The close is the one traded on its day, not the provider's adjusted close: an adjusted close is
 * restated for every later dividend and split, so it is not what a unit was worth on the day.
 */
export function usableEodPrice(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
  { estimate = false }: FairValuePriceOptions = {},
): FairValuePrice | { issue: string } | null {
  const eod = input.eodPrice;
  if (!eod) {
    return null;
  }
  const listing = `${eod.provider} ${eod.symbol}`;
  const whose = `the ${listing} close of ${eod.date}`;
  if (input.marketPrice?.splitAdjustmentConfirmed === false) {
    // the doubt is about the units in the books: a right price times the wrong units is still wrong
    return {
      issue: `${listing} has a close, but the bank's price may not reflect a split of the security yet, so the units held are in doubt`,
    };
  }
  const exchange = eodExchangeOf(eod.symbol);
  if (EOD_BOND_EXCHANGES.has(exchange)) {
    return { issue: `${listing} is a bond quote (a percent of par), not a price per unit` };
  }
  const maxAge = EOD_FUND_EXCHANGES.has(exchange)
    ? MAX_EOD_FUND_PRICE_AGE_DAYS
    : MAX_EOD_PRICE_AGE_DAYS;
  if (!estimate && differenceInTimelessDays(measurementDate, eod.date) > maxAge) {
    return {
      issue: `the latest ${listing} close is from ${eod.date}, more than ${maxAge} days before ${measurementDate}`,
    };
  }
  if (!estimate && !eod.fetchedThroughDate && compareTimelessDates(eod.date, measurementDate) < 0) {
    return {
      issue: `the ${listing} closes up to ${measurementDate} are not all fetched yet (the last stored is of ${eod.date}); they come with the next daily sync`,
    };
  }
  if (!Number.isFinite(eod.price) || eod.price <= 0) {
    return { issue: `${whose} is not a positive price` };
  }
  if (!eod.currency) {
    return { issue: `${whose} has no known currency` };
  }
  const holdingCurrency = holdingCurrencyOf(input);
  if (holdingCurrency && eod.currency !== holdingCurrency) {
    return {
      issue: `${whose} is in ${eod.currency}, but the holding is in ${holdingCurrency}`,
    };
  }
  const splitRiskUntil = maxTimelessDate(
    measurementDate,
    addDaysToTimelessDate(eod.date, EOD_PRICE_SPLIT_WINDOW_DAYS),
  )!;
  const split = input.splitDates?.find(
    date =>
      compareTimelessDates(date, eod.date) > 0 && compareTimelessDates(date, splitRiskUntil) <= 0,
  );
  if (split) {
    return {
      issue: `${whose} may count units on another basis than the books: a split was booked on ${split}`,
    };
  }
  return { price: eod.price, currency: eod.currency, date: eod.date, source: 'EOD', listing };
}

/**
 * The price a holding is measured at, in this order:
 * 1. the one entered for the measurement date;
 * 2. the bank's market price, when usable (`usableMarketPrice`) and in the holding's currency: it
 *    is the price the bank's own year-end holdings statement values the holding at;
 * 3. the market-data provider's close, when usable (`usableEodPrice`). Never when the bank has a
 *    price that may be missing a split: that one waits for a person.
 *
 * With none of them: a bank price in another currency than the holding's, which the measurement
 * reports, else why neither the bank's price nor the provider's can be used.
 *
 * For an estimate, the later of the bank's price and the provider's close is taken, however old.
 */
export function pickFairValuePrice(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
  options: FairValuePriceOptions = {},
): FairValuePrice | { issue: string } {
  if (input.price) {
    return { ...input.price, date: measurementDate, source: 'MANUAL' };
  }
  const market = usableMarketPrice(input, measurementDate, options);
  const holdingCurrency = holdingCurrencyOf(input);
  const eod = usableEodPrice(input, measurementDate, options);
  if (!('issue' in market) && (!holdingCurrency || market.currency === holdingCurrency)) {
    const isEodLater =
      options.estimate &&
      eod &&
      !('issue' in eod) &&
      compareTimelessDates(eod.date, market.date) > 0;
    return isEodLater ? eod : market;
  }
  if (eod && !('issue' in eod)) {
    return eod;
  }
  if (!('issue' in market)) {
    // the bank's price in another currency: the measurement says so
    return market;
  }
  return eod ? { issue: `${market.issue}; and ${eod.issue}` } : market;
}

/**
 * How far the bank's price and the provider's close of one holding are apart, as a share of the
 * bank's: both usable and in one currency. Null when there are not two prices to compare. The two
 * are independent sources of one market price, so a gap means one of them is off (another listing,
 * a missed split, a stale quote, pence read as pounds). It never blocks the charge: the year-end
 * prices screen shows it, for a person to check against the bank's year-end holdings statement.
 */
export function priceSourcesDeviation(
  input: SecurityFairValueInput,
  measurementDate: TimelessDateString,
): number | null {
  const market = usableMarketPrice(input, measurementDate);
  const eod = usableEodPrice(input, measurementDate);
  if (
    'issue' in market ||
    !eod ||
    'issue' in eod ||
    market.currency !== eod.currency ||
    market.price <= 0
  ) {
    return null;
  }
  return Math.abs(eod.price - market.price) / market.price;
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

/** A holding the fair value measurement left out because it has no usable 31/12 price */
export type SecurityMissingFairValuePrice = {
  securityBusinessId: string;
  name: string;
  /** Why the bank's price cannot stand in for it */
  reason: string;
  /** The measurement's error for it, as listed among the charge's ledger errors */
  error: string;
};

/** One security measured at fair value on the measurement date */
export type SecurityFairValueMeasurement = {
  securityBusinessId: string;
  name: string;
  currency: Currency;
  units: number;
  price: number;
  /** Entered by hand, the bank's market price, or a market-data provider's close */
  priceSource: FairValuePriceSource;
  /** The date of the price: the measurement date for an entered one, else its trading day */
  priceDate: TimelessDateString;
  /** For a provider's close: the provider and its symbol of the listing */
  priceListing?: string;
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
 * (see `pickFairValuePrice`: the entered one, else the bank's market price, else a market-data
 * provider's close), against the FIFO cost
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
  /** See `FairValuePriceOptions` */
  estimate?: boolean;
}): {
  measurements: SecurityFairValueMeasurement[];
  errors: string[];
  missingPriceCount: number;
  /** The holdings left out for want of a price, each with its error (also in `errors`) */
  missingPrices: SecurityMissingFairValuePrice[];
} {
  const measurements: SecurityFairValueMeasurement[] = [];
  const errors: string[] = [];
  const missingPrices: SecurityMissingFairValuePrice[] = [];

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
    const price = pickFairValuePrice(input, params.measurementDate, {
      estimate: params.estimate,
    });
    if ('issue' in price) {
      const error = `${describeHolding}: no price is set for ${params.measurementDate}, and ${price.issue}. Set it on the year-end prices screen`;
      missingPrices.push({
        securityBusinessId: input.securityBusinessId,
        name: input.name,
        reason: price.issue,
        error,
      });
      errors.push(error);
      continue;
    }
    if (price.currency !== currency) {
      const whose =
        price.source === 'MANUAL'
          ? 'its'
          : price.source === 'EOD'
            ? `the ${price.listing}`
            : "the bank's";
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
      priceListing: price.listing,
      fairValueForeign,
      costForeign,
      rate,
      adjustmentLocal: (fairValueForeign - costForeign) * rate,
    });
  }

  // already in name order: the holdings are
  return { measurements, errors, missingPriceCount: missingPrices.length, missingPrices };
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
        : measurement.priceSource === 'EOD'
          ? `${measurement.priceListing} close of ${measurement.priceDate}`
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
      description: yearEndRecordDescription(
        `${SECURITIES_FAIR_VALUE_LEDGER_DESCRIPTION} "${measurement.name}" on ${params.measurementDate} (${details})`,
        params.measurementDate,
      ),
    });
    reversalEntries.push({
      ...base,
      invoiceDate: params.reversalDate,
      valueDate: params.reversalDate,
      debitAccountID1: credit,
      creditAccountID1: debit,
      isCreditorCounterparty: isGain,
      description: yearEndRecordDescription(
        `${SECURITIES_FAIR_VALUE_REVERSAL_LEDGER_DESCRIPTION} "${measurement.name}" of ${params.measurementDate}`,
        params.measurementDate,
      ),
    });
  }

  return [...measurementEntries, ...reversalEntries];
}

/** What a fair value charge's stored ledger differs from a fresh generation in */
export type FairValueLedgerDrift = {
  /** The stored ledger matches a fresh generation record for record */
  upToDate: boolean;
  /** Securities a fresh generation books that the stored ledger does not, by name */
  addedSecurities: string[];
  /** Securities the stored ledger books that a fresh generation does not, by name */
  removedSecurities: string[];
  /** Securities both book, at other amounts or prices, by name */
  changedSecurities: string[];
  /** Records of no security differ: the charge's misc expenses */
  otherChanges: boolean;
};

const MEASUREMENT_DESCRIPTION_PATTERN = new RegExp(
  `^${SECURITIES_FAIR_VALUE_LEDGER_DESCRIPTION} "(.*)" on \\d{4}-\\d{2}-\\d{2} \\(`,
);
const REVERSAL_DESCRIPTION_PATTERN = new RegExp(
  `^${SECURITIES_FAIR_VALUE_REVERSAL_LEDGER_DESCRIPTION} "(.*)" of \\d{4}-\\d{2}-\\d{2}$`,
);

/** The security a fair value ledger record books, from its description; null for any other record */
export function fairValueSecurityOfDescription(stored: string | null): string | null {
  // a correction posted for a closed period names its security after the storno mark, and an
  // estimate after its own
  const description = stripEstimateMark(stripStornoMark(stored));
  if (!description) {
    return null;
  }
  return (
    MEASUREMENT_DESCRIPTION_PATTERN.exec(description)?.[1] ??
    REVERSAL_DESCRIPTION_PATTERN.exec(description)?.[1] ??
    null
  );
}

/**
 * Sorts the records the stored ledger and a fresh generation do not share into securities added,
 * removed and changed, by the security each record names. A security with unmatched records on
 * both sides, or on one side while the other side still books it, has changed.
 */
export function describeFairValueLedgerDrift(params: {
  isFullyMatched: boolean;
  storedDescriptions: readonly (string | null)[];
  freshDescriptions: readonly (string | null)[];
  unmatchedStoredDescriptions: readonly (string | null)[];
  unmatchedFreshDescriptions: readonly (string | null)[];
}): FairValueLedgerDrift {
  if (params.isFullyMatched) {
    return {
      upToDate: true,
      addedSecurities: [],
      removedSecurities: [],
      changedSecurities: [],
      otherChanges: false,
    };
  }
  const securitiesOf = (descriptions: readonly (string | null)[]) =>
    new Set(
      descriptions
        .map(fairValueSecurityOfDescription)
        .filter((name): name is string => name != null),
    );
  const stored = securitiesOf(params.storedDescriptions);
  const fresh = securitiesOf(params.freshDescriptions);
  const unmatched = securitiesOf([
    ...params.unmatchedStoredDescriptions,
    ...params.unmatchedFreshDescriptions,
  ]);

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const name of unmatched) {
    if (stored.has(name) && fresh.has(name)) {
      changed.push(name);
    } else if (stored.has(name)) {
      removed.push(name);
    } else {
      added.push(name);
    }
  }
  const byName = (a: string, b: string) => a.localeCompare(b);
  return {
    upToDate: false,
    addedSecurities: added.sort(byName),
    removedSecurities: removed.sort(byName),
    changedSecurities: changed.sort(byName),
    otherChanges: [
      ...params.unmatchedStoredDescriptions,
      ...params.unmatchedFreshDescriptions,
    ].some(description => fairValueSecurityOfDescription(description) == null),
  };
}
