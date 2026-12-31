import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { periodToYearMonth } from '../../price-indexes/helpers/price-index.helper.js';
import { PriceIndexesProvider } from '../../price-indexes/providers/price-indexes.provider.js';
import { ForeignSecuritiesProvider } from '../providers/foreign-securities.provider.js';
import { SecurityEventDatesProvider } from '../providers/security-event-dates.provider.js';
import type { SecurityCapitalGainProto, SecurityExecutionRow } from '../types.js';
import { pairCancellations } from './security-cancellations.helper.js';
import { calculateFifoCostBasis } from './security-cost-basis.helper.js';
import {
  calculateCpiCapitalGain,
  calculateDisposalPnL,
  costBasisProblem,
  describeSecurity,
  getDisposalProceeds,
  isDisposalExecution,
} from './security-disposal.helper.js';
import {
  currencyOfSecurityLabel,
  isCancelledExecution,
} from './security-execution-enums.helper.js';
import {
  ownerSeriesExchangeSource,
  resolveSeriesExchanges,
  seriesExchangeSourceExecutions,
} from './security-series-exchange.helper.js';

/** Why a disposal's capital gain cannot be worked out, in words for the user */
export class SecurityCapitalGainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityCapitalGainError';
  }
}

/** A disposal and the FIFO lots it draws on, priced in both currencies, before any index */
export type PricedDisposal = Omit<
  SecurityCapitalGainProto,
  'inflationaryAmount' | 'realGain' | 'lots'
> & {
  lots: Pick<
    SecurityCapitalGainProto['lots'][number],
    | 'purchaseExecutionId'
    | 'purchaseDate'
    | 'quantity'
    | 'cost'
    | 'costLocal'
    | 'purchaseRate'
    | 'consideration'
  >[];
};

/**
 * What a sale or a redemption fetched and what its lots cost, as `getSecurityCapitalGain` takes
 * them. It needs no price index, so it also answers for a purchase from before the index table.
 */
export async function priceSecurityDisposal(
  injector: Injector,
  execution: SecurityExecutionRow,
): Promise<PricedDisposal | null> {
  if (!isDisposalExecution(execution) || isCancelledExecution(execution)) {
    return null;
  }
  const security = describeSecurity(execution);
  const currency =
    currencyOfSecurityLabel(execution.settlement_currency) ??
    currencyOfSecurityLabel(execution.trade_currency);
  if (!currency) {
    throw new SecurityCapitalGainError(
      `The execution of ${security} on ${execution.trade_date} reports no currency`,
    );
  }

  const [{ defaultLocalCurrency }, history] = await Promise.all([
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
    injector.get(ForeignSecuritiesProvider).getSecurityOwnerHistory(execution, execution.owner_id),
  ]);
  // a sale a later cancellation row cancels never happened either
  if (pairCancellations(history).pairs.some(({ original }) => original.id === execution.id)) {
    return null;
  }
  // units that came from a fund series exchange carry the old series' lots
  const seriesExchanges = await resolveSeriesExchanges(
    history,
    currency,
    ownerSeriesExchangeSource(injector, execution.owner_id),
  );
  const costBasis = calculateFifoCostBasis(history, execution, currency, seriesExchanges);
  const problem = costBasisProblem(execution, costBasis);
  if (problem) {
    throw new SecurityCapitalGainError(problem);
  }
  const proceeds = getDisposalProceeds(execution, currency);
  if (proceeds == null) {
    throw new SecurityCapitalGainError(
      `The execution of ${security} on ${execution.trade_date} reports no proceeds in ${currency}`,
    );
  }

  const rateOn = async (date: TimelessDateString) =>
    currency === defaultLocalCurrency
      ? 1
      : injector.get(ExchangeProvider).getExchangeRates(currency, defaultLocalCurrency, date);
  // a lot's acquisition is in the history, or in that of the old series of a series exchange
  const acquisitions = new Map(
    [...history, ...seriesExchangeSourceExecutions(seriesExchanges)].map(row => [row.id, row]),
  );
  const eventDates = injector.get(SecurityEventDatesProvider);
  const eventDateOf = async (
    row: SecurityExecutionRow | undefined,
    fallback: TimelessDateString,
  ) => (row ? (await eventDates.getEventDate(row)).date : fallback);
  const [saleRate, ...purchaseRates] = await Promise.all([
    eventDateOf(execution, execution.trade_date).then(rateOn),
    ...costBasis.lots.map(lot =>
      eventDateOf(acquisitions.get(lot.executionId), lot.tradeDate).then(rateOn),
    ),
  ]);

  const pnl = calculateDisposalPnL({
    proceedsForeign: proceeds,
    saleRate: saleRate!,
    lots: costBasis.lots.map((lot, index) => ({ ...lot, rate: purchaseRates[index]! })),
  });

  return {
    id: execution.id,
    currency,
    localCurrency: defaultLocalCurrency,
    quantity: costBasis.redeemedUnits,
    proceeds,
    saleRate: saleRate!,
    cost: pnl.costForeign,
    originCurrencyGain: pnl.originCurrencyPnL,
    nominalGain: pnl.localPnL,
    priceGain: pnl.pricePnL,
    exchangeRateGain: pnl.ratePnL,
    acquisitions,
    lots: costBasis.lots.map((lot, index) => ({
      purchaseExecutionId: lot.executionId,
      purchaseDate: lot.tradeDate,
      quantity: lot.units,
      cost: lot.costForeign,
      costLocal: pnl.lots[index]!.costLocal,
      purchaseRate: purchaseRates[index]!,
      consideration: pnl.lots[index]!.proceedsForeign * saleRate!,
    })),
  };
}

/**
 * The capital gain of a sale or a redemption, from the FIFO lots of the account it was made in;
 * lots moved in from another of the owner's accounts keep their cost, and so do lots a fund series
 * exchange brought over from the old series (`resolveSeriesExchanges`). Null for any other execution,
 * and for a cancelled one: the cancellation row, or the sale it cancels.
 *
 * Everything is in the local currency at the Bank of Israel representative rate of the event dates
 * (`securityExecutionEventDate`) — the disposal's (a sale's trade date, a redemption's redemption
 * date) and each lot's acquisition's (a buy's trade date, a dividend in kind's distribution date),
 * or a corrected date entered by hand — the same rates the ledger books them at. Split two ways:
 * - price vs. exchange rate, as the ledger books it;
 * - real vs. inflationary under s.88 of the Income Tax Ordinance, with the CPI known on the trade
 *   dates as the index: a company's split (an individual's foreign-currency securities take the
 *   exchange rate as the index instead, which is what the bank reports).
 *
 * Commissions are left out: the ledger books them as fees when they are paid, which the accountant
 * confirmed — it only brings the expense forward from the disposal to the purchase. The bank adds
 * the purchase commission to the cost instead; adding it here as well would deduct it twice.
 */
export async function getSecurityCapitalGain(
  injector: Injector,
  execution: SecurityExecutionRow,
): Promise<SecurityCapitalGainProto | null> {
  const disposal = await priceSecurityDisposal(injector, execution);
  if (!disposal) {
    return null;
  }
  const { currency, localCurrency, lots } = disposal;
  const priceIndexes = injector.get(PriceIndexesProvider);
  const linkages = await Promise.all(
    lots.map(lot =>
      priceIndexes.linkAmount(
        lot.costLocal,
        { date: lot.purchaseDate },
        { date: execution.trade_date },
      ),
    ),
  );
  const cpi = calculateCpiCapitalGain(
    lots.map((lot, index) => ({
      originalLocal: lot.costLocal,
      considerationLocal: lot.consideration,
      indexRatio: linkages[index]!.ratio,
    })),
  );

  return {
    ...disposal,
    inflationaryAmount: cpi.inflationaryAmount,
    realGain: cpi.realGain,
    lots: lots.map((lot, index) => ({
      ...lot,
      id: `${execution.id}:${lot.purchaseExecutionId}:${index}`,
      currency,
      localCurrency,
      purchaseIndexPeriod: periodToYearMonth(linkages[index]!.fromIndex.period),
      saleIndexPeriod: periodToYearMonth(linkages[index]!.toIndex.period),
      indexRatio: linkages[index]!.ratio,
      nominalGain: cpi.lots[index]!.gain,
      inflationaryAmount: cpi.lots[index]!.inflationaryAmount,
      realGain: cpi.lots[index]!.realGain,
    })),
  };
}
