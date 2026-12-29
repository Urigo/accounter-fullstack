import type { Injector } from 'graphql-modules';
import { SecurityTradeType, type Currency } from '../../../shared/enums.js';
import { ExchangeRateNotAvailableError } from '../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { getExpectedCommissionCharge } from '../../ledger/helpers/foreign-securities-ledger.helper.js';
import {
  collectHalfDisposals,
  type SemiAnnualIssue,
  type SemiAnnualSale,
} from './securities-semi-annual-report-data.helper.js';
import {
  getSemiAnnualPeriod,
  summarizeSemiAnnualSales,
} from './securities-semi-annual-report.helper.js';

/*
 * The year's turnover of traded securities: what form 1214 reports in code 029 (סכום המכירות
 * מניירות ערך סחירים), which note 11 of form 1322 defines as the sum of the sales turnovers.
 *
 * The sales are the semi-annual report's own (`collectHalfDisposals`), so the year stands on the
 * same basis as the two halves reported to the Tax Authority.
 *
 * Assumptions, until the accountant confirms them:
 * TODO: the turnover is before trading commissions, as in the semi-annual report. Form 1325 states
 * each sale's consideration after them, so the year's commissions are given next to it.
 * TODO: redemptions count, those of money-market funds included; an exchange of one fund series for
 * another does not.
 */

export type SecuritiesAnnualTurnover = {
  /** The halves in whole shekels, each as its semi-annual report rounds it */
  firstHalf: number;
  secondHalf: number;
  /** The sum of the two rounded halves, so that the lines add up */
  total: number;
  /** The commissions the bank charged on the same sales, in whole shekels; not deducted */
  saleCommissions: number;
  saleCount: number;
  /** Sales whose consideration could not be worked out: the turnover lacks them */
  unpricedSaleCount: number;
  /** Cancellations that match no sale of the year: what they cancel may still be counted */
  unmatchedCancellationCount: number;
  issues: SemiAnnualIssue[];
};

/** A sale left out of the turnover: it is counted at 0, with the reason in `error` */
const isUnpriced = (sale: SemiAnnualSale) => sale.error != null && sale.consideration === 0;

/**
 * The sales are read for the year as a whole, not half by half: a sale of the first half that is
 * cancelled in the second is then dropped, however late the cancellation comes.
 */
export async function collectSecuritiesAnnualTurnover(
  injector: Injector,
  params: { ownerId: string; year: number; localCurrency: Currency },
): Promise<SecuritiesAnnualTurnover> {
  const { ownerId, year, localCurrency } = params;
  const firstHalfPeriod = getSemiAnnualPeriod(year, 'H1');
  const period = {
    fromDate: firstHalfPeriod.fromDate,
    toDate: getSemiAnnualPeriod(year, 'H2').toDate,
  };
  const { sales, issues: disposalIssues } = await collectHalfDisposals(injector, {
    ownerId,
    period,
    localCurrency,
  });
  const commissions = await collectSaleCommissions(injector, {
    ownerId,
    period,
    localCurrency,
    sales,
  });

  const saleIds = new Set(sales.map(sale => sale.id));
  const unpriced = sales.filter(isUnpriced);
  // the only issues about an execution that is not one of the sales
  const unmatchedCancellations = disposalIssues.filter(
    ({ executionId }) => executionId != null && !saleIds.has(executionId),
  );

  const inFirstHalf = (sale: SemiAnnualSale) => sale.tradeDate <= firstHalfPeriod.toDate;
  const firstHalf = summarizeSemiAnnualSales(sales.filter(inFirstHalf)).salesTurnover;
  const secondHalf = summarizeSemiAnnualSales(
    sales.filter(sale => !inFirstHalf(sale)),
  ).salesTurnover;

  return {
    firstHalf,
    secondHalf,
    total: firstHalf + secondHalf,
    saleCommissions: commissions.total,
    saleCount: sales.length,
    unpricedSaleCount: unpriced.length,
    unmatchedCancellationCount: unmatchedCancellations.length,
    issues: [
      ...unpriced.map(sale => ({
        message: `The consideration of ${sale.security} on ${sale.tradeDate} could not be worked out, so the turnover leaves it out`,
        executionId: sale.id,
      })),
      ...unmatchedCancellations,
      ...commissions.issues,
    ],
  };
}

/** The commissions of the given sales, each converted at the rate of its trade date */
async function collectSaleCommissions(
  injector: Injector,
  params: {
    ownerId: string;
    period: Parameters<typeof collectHalfDisposals>[1]['period'];
    localCurrency: Currency;
    sales: readonly SemiAnnualSale[];
  },
): Promise<{ total: number; issues: SemiAnnualIssue[] }> {
  const { ownerId, period, localCurrency, sales } = params;
  if (sales.length === 0) {
    return { total: 0, issues: [] };
  }
  const rows = await injector.get(ForeignSecuritiesProvider).getOwnerExecutionsByTradeDates({
    ownerId,
    ...period,
    tradeTypes: [SecurityTradeType.Sell, SecurityTradeType.Redemption],
  });
  const rowsById = new Map(rows.map(row => [row.id, row]));
  const issues: SemiAnnualIssue[] = [];

  const amounts = await Promise.all(
    sales.map(async sale => {
      const row = rowsById.get(sale.id);
      if (!row) {
        return 0;
      }
      const charge = getExpectedCommissionCharge(row);
      if (!charge) {
        // no commission, unless the bank reports one in a currency it gives no value for
        const isReported = [
          row.trade_commission_value_nis,
          row.trade_commission_value_trade_currency,
        ].some(value => (Number(value) || 0) !== 0);
        if (isReported) {
          issues.push(missingCommission(sale));
        }
        return 0;
      }
      // the charge is signed as the cash moves: money out is negative
      const commission = -charge.amount;
      if (charge.currency === localCurrency) {
        return commission;
      }
      try {
        const rate = await injector
          .get(ExchangeProvider)
          .getExchangeRates(charge.currency, localCurrency, sale.tradeDate);
        return commission * rate;
      } catch (error) {
        if (error instanceof ExchangeRateNotAvailableError) {
          issues.push(missingCommission(sale));
          return 0;
        }
        throw error;
      }
    }),
  );

  return { total: Math.round(amounts.reduce((total, amount) => total + amount, 0)) || 0, issues };
}

const missingCommission = (sale: SemiAnnualSale): SemiAnnualIssue => ({
  message: `The commission on the sale of ${sale.security} on ${sale.tradeDate} could not be worked out, so the year's sale commissions leave it out`,
  executionId: sale.id,
});
