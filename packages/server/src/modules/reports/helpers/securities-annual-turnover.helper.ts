import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import { SecurityTradeType, type Currency } from '../../../shared/enums.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { addDaysToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import { ExchangeRateNotAvailableError } from '../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { isCancelledExecution } from '../../foreign-securities/helpers/security-execution-enums.helper.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityAccountCoverageProvider } from '../../foreign-securities/providers/security-account-coverage.provider.js';
import type { SecurityExecutionRow } from '../../foreign-securities/types.js';
import { getExpectedCommissionCharge } from '../../ledger/helpers/foreign-securities-ledger.helper.js';
import {
  CANCELLATION_LOOKAHEAD_DAYS,
  collectHalfDisposals,
  type SemiAnnualIssue,
  type SemiAnnualSale,
} from './securities-semi-annual-report-data.helper.js';
import {
  getSemiAnnualPeriod,
  summarizeSemiAnnualSales,
  type SemiAnnualPeriod,
} from './securities-semi-annual-report.helper.js';

const { log } = getLogger(import.meta.url);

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
  /**
   * The commissions the bank charged on the same sales, in whole shekels; not deducted. Null when
   * they could not be worked out
   */
  saleCommissions: number | null;
  saleCount: number;
  /** Sales whose consideration could not be worked out: the turnover lacks them */
  unpricedSaleCount: number;
  /** Cancellations that match no sale of the year: what they cancel may still be counted */
  unmatchedCancellationCount: number;
  /** False while the year is still running: more sales can come */
  yearEnded: boolean;
  /** Accounts not known to have been read up to the end of the (ended) year: sales may be missing */
  staleAccountCount: number;
  issues: SemiAnnualIssue[];
};

/** A sale left out of the turnover: it is counted at 0, with the reason in `error` */
const isUnpriced = (sale: SemiAnnualSale) => sale.error != null && sale.consideration === 0;

/**
 * The sales are read for the year as a whole, not half by half: a sale of the first half that is
 * cancelled in the second is then dropped, however late the cancellation comes. When that makes
 * the year differ from the half-year reports, an issue says so.
 */
export async function collectSecuritiesAnnualTurnover(
  injector: Injector,
  params: { ownerId: string; year: number; localCurrency: Currency },
): Promise<SecuritiesAnnualTurnover> {
  const { ownerId, year, localCurrency } = params;
  const halves = {
    H1: getSemiAnnualPeriod(year, 'H1'),
    H2: getSemiAnnualPeriod(year, 'H2'),
  };
  const period = { fromDate: halves.H1.fromDate, toDate: halves.H2.toDate };
  const { sales, issues: disposalIssues } = await collectHalfDisposals(injector, {
    ownerId,
    period,
    localCurrency,
  });
  const rows = await injector.get(ForeignSecuritiesProvider).getOwnerExecutionsByTradeDates({
    ownerId,
    fromDate: period.fromDate,
    toDate: addDaysToTimelessDate(period.toDate, CANCELLATION_LOOKAHEAD_DAYS),
    tradeTypes: [SecurityTradeType.Sell, SecurityTradeType.Redemption],
  });

  const saleIds = new Set(sales.map(sale => sale.id));
  const unpriced = sales.filter(isUnpriced);
  // the only issues about an execution that is not one of the sales
  const unmatchedCancellations = disposalIssues.filter(
    ({ executionId }) => executionId != null && !saleIds.has(executionId),
  );

  const inFirstHalf = (sale: SemiAnnualSale) => sale.tradeDate <= halves.H1.toDate;
  const firstHalf = summarizeSemiAnnualSales(sales.filter(inFirstHalf)).salesTurnover;
  const secondHalf = summarizeSemiAnnualSales(
    sales.filter(sale => !inFirstHalf(sale)),
  ).salesTurnover;

  // only a cancellation can make the year count other sales than the half-year reports
  const halfReportIssues = rows.some(isCancelledExecution)
    ? await compareWithHalfReports(injector, {
        ownerId,
        localCurrency,
        halves: [
          { period: halves.H1, turnover: firstHalf },
          { period: halves.H2, turnover: secondHalf },
        ],
      })
    : [];

  const yearEnded = todayTimelessDate() > period.toDate;
  // before the year ends, no account can have been read to its end
  const staleAccounts = yearEnded
    ? (
        await injector
          .get(SecurityAccountCoverageProvider)
          .getAccountsLastReadDates({ ownerId, ...period })
      ).filter(account => account.last_read_date < period.toDate)
    : [];

  const commissions = await collectSaleCommissions(injector, { localCurrency, sales, rows });

  return {
    firstHalf,
    secondHalf,
    total: firstHalf + secondHalf,
    saleCommissions: commissions.total,
    saleCount: sales.length,
    unpricedSaleCount: unpriced.length,
    unmatchedCancellationCount: unmatchedCancellations.length,
    yearEnded,
    staleAccountCount: staleAccounts.length,
    issues: [
      ...(yearEnded
        ? []
        : [{ message: `${year} has not ended yet, so the turnover is only of the sales so far` }]),
      ...staleAccounts.map(account => ({
        message: `Nothing shows that securities account ${account.branch_number}-${account.account_number} was read after ${account.last_read_date}, so later sales of ${year} may be missing`,
      })),
      ...unpriced.map(sale => ({
        message: `The consideration of ${sale.security} on ${sale.tradeDate} could not be worked out, so the turnover leaves it out`,
        executionId: sale.id,
      })),
      ...unmatchedCancellations,
      ...halfReportIssues,
      ...commissions.issues,
    ],
  };
}

/** An issue for each half whose own report counts another turnover than the year does */
async function compareWithHalfReports(
  injector: Injector,
  params: {
    ownerId: string;
    localCurrency: Currency;
    halves: { period: SemiAnnualPeriod; turnover: number }[];
  },
): Promise<SemiAnnualIssue[]> {
  const { ownerId, localCurrency, halves } = params;
  const issues = await Promise.all(
    halves.map(async ({ period, turnover }): Promise<SemiAnnualIssue[]> => {
      const { sales } = await collectHalfDisposals(injector, { ownerId, period, localCurrency });
      const reported = summarizeSemiAnnualSales(sales).salesTurnover;
      if (reported === turnover) {
        return [];
      }
      const message =
        period.half === 'H1'
          ? `The turnover of the first half is ${turnover} here but ${reported} in its semi-annual report, because of a sale that was cancelled later. Check whether that report has to be corrected`
          : `The turnover of the second half is ${turnover} here but ${reported} in its semi-annual report, because of a sale that was cancelled later. Check whether that report has to be corrected`;
      return [{ message }];
    }),
  );
  return issues.flat();
}

/**
 * The commissions of the given sales, each converted at the rate of its trade date. They are for
 * information, so failing to work them out leaves the turnover as it is: the total is then null.
 */
async function collectSaleCommissions(
  injector: Injector,
  params: Parameters<typeof sumSaleCommissions>[1],
): Promise<{ total: number | null; issues: SemiAnnualIssue[] }> {
  try {
    return await sumSaleCommissions(injector, params);
  } catch (error) {
    log('error', 'securities-sale-commissions-failed', { error });
    return {
      total: null,
      issues: [
        {
          message:
            "The commissions on the year's sales could not be worked out. The turnover does not depend on them",
        },
      ],
    };
  }
}

async function sumSaleCommissions(
  injector: Injector,
  params: {
    localCurrency: Currency;
    sales: readonly SemiAnnualSale[];
    /** The executions of the year, the sales' own among them */
    rows: readonly SecurityExecutionRow[];
  },
): Promise<{ total: number; issues: SemiAnnualIssue[] }> {
  const { localCurrency, sales, rows } = params;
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
