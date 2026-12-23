import { SecurityTradeType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
  differenceInTimelessDays,
  timelessDateToUtcDate,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SecurityExecutionRow } from '../types.js';
import {
  currencyOfSecurityLabel,
  isDividendInKindDistribution,
  tryToSecurityTradeType,
} from './security-execution-enums.helper.js';

/**
 * The date a securities execution happened on, which is the date both the ledger and the capital
 * gain price it at (the Bank of Israel representative rate of that day). The accountant's rule:
 * the date the event actually happened, not the value date the cash settled on.
 *
 * | Execution                                   | Event date                                     |
 * | ------------------------------------------- | ---------------------------------------------- |
 * | buy, sale, transfer (series exchange too)   | the trade date                                 |
 * | redemption                                  | the redemption date: the payment date, when the bank reports one, else the trade date |
 * | dividend                                    | the trade date, the day the bank credits the account: its payment and value dates are when the bank posted it, which can be days later |
 * | interest                                    | the payment date, when the account is credited: else the value date, else the trade date |
 * | dividend in kind                            | the distribution's value date, else the trade date (as `distributionValueDate`) |
 *
 * A corrected date entered by hand (`SecurityEventDateOverride`) replaces all of these.
 *
 * How the ledger books a cash movement whose debit date differs from its event date: the whole
 * entry, the bank's leg included, is priced at the event date's rate. No exchange-difference line
 * is booked between the two dates; the bank account's own year-end revaluation takes up what its
 * carrying value differs by. So the securities account takes units in, and gives them up, at the
 * rates the capital gain counts them at, and the disposal's exchange-rate entry equals the capital
 * gain's `exchangeRateGain`.
 */

/** Where an execution's event date was read from */
export type SecurityEventDateSource =
  | 'TRADE_DATE'
  | 'REDEMPTION_DATE'
  | 'PAYMENT_DATE'
  | 'VALUE_DATE'
  | 'DISTRIBUTION_DATE'
  | 'OVERRIDE';

/** A corrected event date for one execution, entered by hand, with why */
export type SecurityEventDateOverride = {
  eventDate: TimelessDateString;
  note: string;
};

export type SecurityEventDate = {
  date: TimelessDateString;
  source: SecurityEventDateSource;
  /** The override's note, when the date is an override */
  note?: string;
};

export type EventDateExecution = Pick<
  SecurityExecutionRow,
  'trade_type' | 'payment_type' | 'trade_date' | 'value_date' | 'payment_date'
>;

export function securityExecutionEventDate(
  execution: EventDateExecution,
  override?: SecurityEventDateOverride | null,
): SecurityEventDate {
  if (override) {
    return { date: override.eventDate, source: 'OVERRIDE', note: override.note };
  }
  if (isDividendInKindDistribution(execution)) {
    return execution.value_date
      ? { date: execution.value_date, source: 'DISTRIBUTION_DATE' }
      : { date: execution.trade_date, source: 'TRADE_DATE' };
  }
  switch (tryToSecurityTradeType(execution.trade_type)) {
    case SecurityTradeType.Redemption:
      return execution.payment_date
        ? { date: execution.payment_date, source: 'REDEMPTION_DATE' }
        : { date: execution.trade_date, source: 'TRADE_DATE' };
    case SecurityTradeType.InterestPayment:
      if (execution.payment_date) {
        return { date: execution.payment_date, source: 'PAYMENT_DATE' };
      }
      return execution.value_date
        ? { date: execution.value_date, source: 'VALUE_DATE' }
        : { date: execution.trade_date, source: 'TRADE_DATE' };
    default:
      return { date: execution.trade_date, source: 'TRADE_DATE' };
  }
}

/** A trade settling more than this many business days after its trade date is flagged */
export const MAX_SETTLEMENT_BUSINESS_DAYS = 5;

/** A trade price further than this from the day-end price, either way, is flagged */
export const MAX_PRICE_DEVIATION = 0.25;

/**
 * How many days before the trade date the day-end price may be from: a trade on a day the
 * provider has no close for (a holiday on its exchange) is compared with the last close before it
 */
export const PRICE_LOOKBACK_DAYS = 4;

/**
 * Monday to Friday days after `from` up to and including `to`. The markets the securities trade on
 * close at weekends; their holidays are not known here, so the threshold leaves room for them.
 */
export function businessDaysBetween(from: TimelessDateString, to: TimelessDateString): number {
  let count = 0;
  for (let day = addDaysToTimelessDate(from, 1); day <= to; day = addDaysToTimelessDate(day, 1)) {
    const weekday = timelessDateToUtcDate(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      count += 1;
    }
  }
  return count;
}

/** A security's day-end price from an external source (EODHD) */
export type ExternalDayEndPrice = {
  /** The trading day of the close */
  date: TimelessDateString;
  close: number;
  /** The price unit as the provider reports it, e.g. USD or GBX */
  currency: string | null;
};

export type EventDateCheckExecution = EventDateExecution &
  Pick<
    SecurityExecutionRow,
    'settlement_date' | 'trade_price' | 'trade_currency' | 'symbol' | 'security' | 'isin'
  >;

function describe(execution: EventDateCheckExecution, eventDate: SecurityEventDate): string {
  const name = execution.symbol ?? execution.security;
  const security = execution.isin ? `${name} (${execution.isin})` : name;
  return `the execution of ${security} on ${eventDate.date}`;
}

/** How the accountant clears a flag, as every check's message ends */
const REVIEW_HINT =
  'Check its event date, and set it by hand: to the right date if it is wrong, or to the same date to confirm it.';

const isTrade = (execution: EventDateExecution) => {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return tradeType === SecurityTradeType.Buy || tradeType === SecurityTradeType.Sell;
};

/**
 * Why an execution's event date may be wrong, for the accountant's review, or nothing when it
 * passes every check:
 * - its dates are out of order: the trade date after the settlement or the value date;
 * - a buy or a sale settles more than `MAX_SETTLEMENT_BUSINESS_DAYS` business days after it traded;
 * - a buy or a sale traded at a price more than `MAX_PRICE_DEVIATION` away from the security's
 *   external day-end price on the trade date, when one is known in the same unit.
 *
 * Nothing for an execution whose event date was set by hand: the accountant has reviewed it, and
 * setting it, even to the date read from the bank, is how a flag is dismissed. Each message says so.
 * The override is not reported either: `SecurityExecution.eventDate` (source OVERRIDE) shows it,
 * and reporting it would leave the charge's ledger invalid for good.
 */
export function securityEventDateProblems(
  execution: EventDateCheckExecution,
  eventDate: SecurityEventDate,
  dayEndPrice?: ExternalDayEndPrice | null,
): string[] {
  if (eventDate.source === 'OVERRIDE') {
    return [];
  }
  const problems: string[] = [];
  const subject = describe(execution, eventDate);

  const later: Array<[string, TimelessDateString]> = [];
  for (const [label, date] of [
    ['settlement date', execution.settlement_date],
    ['value date', execution.value_date],
  ] as const) {
    if (date != null && compareTimelessDates(execution.trade_date, date) > 0) {
      later.push([label, date]);
    }
  }
  if (later.length > 0) {
    problems.push(
      `The dates of ${subject} are out of order: its trade date, ${execution.trade_date}, is after its ${later.map(([label, date]) => `${label} (${date})`).join(' and ')}. ${REVIEW_HINT}`,
    );
  }

  if (isTrade(execution)) {
    const settled = execution.settlement_date ?? execution.value_date;
    if (settled && compareTimelessDates(settled, execution.trade_date) > 0) {
      const gap = businessDaysBetween(execution.trade_date, settled);
      if (gap > MAX_SETTLEMENT_BUSINESS_DAYS) {
        problems.push(
          `${capitalize(subject)} settled ${gap} business days after its trade date (traded ${execution.trade_date}, settled ${settled}), more than the usual ${MAX_SETTLEMENT_BUSINESS_DAYS}. ${REVIEW_HINT}`,
        );
      }
    }

    const priceProblem = tradePriceProblem(execution, dayEndPrice);
    if (priceProblem) {
      problems.push(`${capitalize(subject)} ${priceProblem}`);
    }
  }
  return problems;
}

function tradePriceProblem(
  execution: EventDateCheckExecution,
  dayEndPrice: ExternalDayEndPrice | null | undefined,
): string | null {
  const price = Number(execution.trade_price);
  if (!dayEndPrice || !Number.isFinite(price) || price <= 0 || dayEndPrice.close <= 0) {
    return null;
  }
  const daysBefore = differenceInTimelessDays(execution.trade_date, dayEndPrice.date);
  if (daysBefore < 0 || daysBefore > PRICE_LOOKBACK_DAYS) {
    return null;
  }
  // only a price in the same unit compares: a GBX close against a GBP trade price would not
  const tradeCurrency = currencyOfSecurityLabel(execution.trade_currency);
  if (!tradeCurrency || dayEndPrice.currency?.trim().toUpperCase() !== tradeCurrency) {
    return null;
  }
  const deviation = price / dayEndPrice.close - 1;
  if (Math.abs(deviation) <= MAX_PRICE_DEVIATION) {
    return null;
  }
  const closeDay =
    dayEndPrice.date === execution.trade_date
      ? 'that day'
      : `${dayEndPrice.date}, the last trading day before it`;
  return `traded at ${price} ${tradeCurrency}, ${Math.round(Math.abs(deviation) * 100)}% ${deviation > 0 ? 'above' : 'below'} the security's day-end price of ${dayEndPrice.close} ${tradeCurrency} on ${closeDay}. ${REVIEW_HINT}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
