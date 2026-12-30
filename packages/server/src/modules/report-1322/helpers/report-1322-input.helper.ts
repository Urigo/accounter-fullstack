import type { Injector } from 'graphql-modules';
import { SecurityTradeType, type Currency } from '../../../shared/enums.js';
import { addMonthsToTimelessDate } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { executionAmountInCurrency } from '../../foreign-securities/helpers/match-security-executions.helper.js';
import { pairCancellations } from '../../foreign-securities/helpers/security-cancellations.helper.js';
import {
  priceSecurityDisposal,
  type PricedDisposal,
} from '../../foreign-securities/helpers/security-capital-gain.helper.js';
import {
  isDividendInKindDistribution,
  tryToSecurityTradeType,
} from '../../foreign-securities/helpers/security-execution-enums.helper.js';
import { getSecurityLocality } from '../../foreign-securities/helpers/security-locality.helper.js';
import { getWithheldTaxParts } from '../../foreign-securities/helpers/security-withheld-tax.helper.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../foreign-securities/providers/security-businesses.provider.js';
import type { SecurityExecutionRow } from '../../foreign-securities/types.js';
import {
  periodToYearMonth,
  PriceIndexNotAvailableError,
} from '../../price-indexes/helpers/price-index.helper.js';
import { PriceIndexesProvider } from '../../price-indexes/providers/price-indexes.provider.js';
import {
  collectSecuritiesAnnualTurnover,
  type SecuritiesAnnualTurnover,
} from '../../reports/helpers/securities-annual-turnover.helper.js';
import {
  isDataError,
  type SemiAnnualSale,
} from '../../reports/helpers/securities-semi-annual-report-data.helper.js';
import { getCommissionLocal } from '../../reports/helpers/security-commission.helper.js';
import type { Report1322Sale } from './form-1322.helper.js';
import type { SoldLot } from './form-1325.helper.js';

/*
 * What forms 1322 and 1325 read: the sales the year's turnover counts (`collectSecuritiesAnnualTurnover`,
 * which form 1214 code 029 is filled from), each with the purchases it drew on, its commissions,
 * the tax the bank withheld and where its issuer is.
 */

/** The dividends of this many months before a sale reduce its loss (s.94ג) */
const DIVIDEND_MONTHS = 24;

export type Report1322Input = {
  turnover: SecuritiesAnnualTurnover;
  sales: Report1322Sale[];
  /** Sales whose purchase, rate or index is missing, with the reason */
  incomplete: { saleId: string; reason: string }[];
  /** Lines with no index: the index table does not reach their purchase or their sale */
  unindexedLotIds: string[];
  /** Lines linked by an older index than the one known on their days, and the months (YYYY-MM) missing */
  outdatedIndexes: { lotId: string; missingMonths: string[] }[];
  /** Sales with a commission, theirs or a purchase's, that could not be worked out */
  missingCommissionSaleIds: string[];
  /** Sales of securities that paid a dividend in the 24 months before them */
  dividendSaleIds: string[];
  /** Sales foreign tax was withheld on */
  foreignTaxSaleIds: string[];
  /** Counted sales whose security has no security business, so nothing says whether it is traded */
  unmarkedSaleIds: string[];
};

type OwnedExecution = SecurityExecutionRow & { security_business_id?: string | null };

/** What a security is known by: its business, or the bank's key when it has none */
const securityKeyOf = (execution: OwnedExecution) =>
  execution.security_business_id ?? execution.security;

export async function loadReport1322Input(
  injector: Injector,
  params: { ownerId: string; year: number; localCurrency: Currency; locality: string },
): Promise<Report1322Input> {
  const { ownerId, year, localCurrency, locality } = params;
  const turnover = await collectSecuritiesAnnualTurnover(injector, {
    ownerId,
    year,
    localCurrency,
  });

  const loaded = await Promise.all(
    turnover.sales.map(async sale => {
      const execution = turnover.executionsById.get(sale.id);
      if (!execution) {
        throw new Error(`The execution of the sale ${sale.id} was not read with the year's sales`);
      }
      return loadSale(injector, { ownerId, sale, execution, localCurrency, locality });
    }),
  );
  const idsWhere = (matches: (item: (typeof loaded)[number]) => boolean) =>
    loaded.filter(matches).map(({ sale }) => sale.id);

  return {
    turnover,
    sales: loaded.map(({ sale }) => sale),
    incomplete: loaded.flatMap(({ sale, error }) =>
      error == null ? [] : [{ saleId: sale.id, reason: error }],
    ),
    unindexedLotIds: loaded.flatMap(item => item.unindexedLotIds),
    outdatedIndexes: loaded.flatMap(item => item.outdatedIndexes),
    missingCommissionSaleIds: idsWhere(item => item.commissionMissing),
    foreignTaxSaleIds: idsWhere(item => item.foreignTax),
    unmarkedSaleIds: idsWhere(item => item.unmarked),
    dividendSaleIds: await findSalesAfterDividends(
      injector,
      ownerId,
      loaded.map(({ execution }) => execution),
    ),
  };
}

async function loadSale(
  injector: Injector,
  params: {
    ownerId: string;
    sale: SemiAnnualSale;
    execution: SecurityExecutionRow;
    localCurrency: Currency;
    locality: string;
  },
) {
  const { ownerId, sale, execution, localCurrency, locality } = params;
  const [disposal, saleCommission, business] = await Promise.all([
    // a sale whose gain is not known for want of an index still has its purchases and their cost
    priceSecurityDisposal(injector, execution).catch((error: unknown) => {
      if (sale.error != null && isDataError(error)) {
        return null;
      }
      throw error;
    }),
    getCommissionLocal(injector, execution, localCurrency),
    injector.get(SecurityBusinessesProvider).getSecurityBusinessOfExecution(ownerId, execution),
  ]);
  const { lots, commissionMissing, unindexedLotIds, outdatedIndexes } = await soldLots(injector, {
    sale,
    disposal,
    saleCommission: saleCommission ?? 0,
    localCurrency,
  });
  const issuer = getSecurityLocality(execution, locality);
  const withheld = getWithheldTaxParts(execution);
  const result: Report1322Sale = {
    id: sale.id,
    security: sale.security,
    date: sale.tradeDate,
    turnover: sale.consideration,
    taxWithheld: withheld.israeli !== 0,
    foreignIssuer: issuer == null ? null : issuer === 'FOREIGN',
    account: {
      bank: execution.bank_number,
      branch: execution.branch_number,
      account: execution.account_number,
    },
    lots,
  };
  return {
    sale: result,
    execution,
    error: sale.error,
    unindexedLotIds,
    outdatedIndexes,
    commissionMissing: commissionMissing || saleCommission == null,
    foreignTax: withheld.foreign !== 0,
    unmarked: business == null,
  };
}

/** The part of a purchase that a lot is */
function lotShare(
  lot: PricedDisposal['lots'][number],
  currency: Currency,
  acquisition: SecurityExecutionRow,
): number {
  // by cost, not by units: a split changes how many units a purchase stands for, not what it cost
  const paid = Math.abs(
    Number(
      isDividendInKindDistribution(acquisition)
        ? acquisition.trade_gross_value_trade_currency
        : executionAmountInCurrency(acquisition, currency),
    ),
  );
  return Number.isFinite(paid) && paid > 0 ? Math.min(lot.cost / paid, 1) : 0;
}

/**
 * How much the consumer price index rose from a purchase to its sale, and the months whose index
 * should have been used and is not in Accounter. No ratio when the table has no index for a day.
 */
async function linkToIndex(
  injector: Injector,
  purchaseDate: TimelessDateString,
  saleDate: TimelessDateString,
): Promise<{ ratio: number | null; missingMonths: string[] }> {
  const priceIndexes = injector.get(PriceIndexesProvider);
  try {
    const [{ ratio }, ...missing] = await Promise.all([
      priceIndexes.linkAmount(1, { date: purchaseDate }, { date: saleDate }),
      priceIndexes.getMissingKnownPeriod(purchaseDate),
      priceIndexes.getMissingKnownPeriod(saleDate),
    ]);
    const months = missing.flatMap(period => (period ? [periodToYearMonth(period)] : []));
    return { ratio, missingMonths: [...new Set(months)] };
  } catch (error) {
    if (error instanceof PriceIndexNotAvailableError) {
      return { ratio: null, missingMonths: [] };
    }
    throw error;
  }
}

/**
 * The purchases a sale drew on, each with its part of the two commissions: the purchase's by the
 * part of its cost that was sold, the sale's by the part of its consideration. A sale whose
 * purchases are not known is one line with no purchase figures, for a person to fill in.
 */
async function soldLots(
  injector: Injector,
  params: {
    sale: SemiAnnualSale;
    disposal: PricedDisposal | null;
    saleCommission: number;
    localCurrency: Currency;
  },
): Promise<{
  lots: SoldLot[];
  commissionMissing: boolean;
  unindexedLotIds: string[];
  outdatedIndexes: Report1322Input['outdatedIndexes'];
}> {
  const { sale, disposal, saleCommission, localCurrency } = params;
  if (!disposal || disposal.lots.length === 0) {
    return {
      lots: [
        {
          id: `${sale.id}/unknown`,
          quantity: sale.quantity,
          purchaseDate: null,
          cost: null,
          purchaseCommission: 0,
          indexRatio: null,
          // a sale left out of the turnover has no consideration to state
          consideration: sale.consideration > 0 ? sale.consideration : null,
          saleCommission,
        },
      ],
      commissionMissing: false,
      unindexedLotIds: [],
      outdatedIndexes: [],
    };
  }

  let commissionMissing = false;
  const unindexedLotIds: string[] = [];
  const outdatedIndexes: Report1322Input['outdatedIndexes'] = [];
  const considerationTotal = disposal.lots.reduce((total, lot) => total + lot.consideration, 0);
  const timesSeen = new Map<string, number>();
  const lots = await Promise.all(
    disposal.lots.map(async (lot): Promise<SoldLot> => {
      // the same purchase can come in two parts, when units of it moved between accounts
      const seen = timesSeen.get(lot.purchaseExecutionId) ?? 0;
      timesSeen.set(lot.purchaseExecutionId, seen + 1);
      const id = `${sale.id}/${lot.purchaseExecutionId}${seen === 0 ? '' : `/${seen + 1}`}`;

      const acquisition = disposal.acquisitions.get(lot.purchaseExecutionId);
      const commission = acquisition
        ? await getCommissionLocal(injector, acquisition, localCurrency)
        : null;
      if (commission == null) {
        commissionMissing = true;
      }
      const index = await linkToIndex(injector, lot.purchaseDate, sale.tradeDate);
      if (index.ratio == null) {
        unindexedLotIds.push(id);
      } else if (index.missingMonths.length > 0) {
        outdatedIndexes.push({ lotId: id, missingMonths: index.missingMonths });
      }
      return {
        id,
        quantity: lot.quantity,
        purchaseDate: lot.purchaseDate,
        cost: lot.costLocal,
        purchaseCommission:
          acquisition && commission
            ? commission * lotShare(lot, disposal.currency, acquisition)
            : 0,
        indexRatio: index.ratio,
        consideration: lot.consideration,
        saleCommission:
          considerationTotal > 0 ? (saleCommission * lot.consideration) / considerationTotal : 0,
      };
    }),
  );
  return { lots, commissionMissing, unindexedLotIds, outdatedIndexes };
}

/** The sales of securities the owner had a dividend on in the 24 months before them */
async function findSalesAfterDividends(
  injector: Injector,
  ownerId: string,
  sales: readonly OwnedExecution[],
): Promise<string[]> {
  if (sales.length === 0) {
    return [];
  }
  const windowStart = (date: TimelessDateString) => addMonthsToTimelessDate(date, -DIVIDEND_MONTHS);
  const dates = sales.map(sale => sale.trade_date).sort();
  const distributions = await injector
    .get(ForeignSecuritiesProvider)
    .getOwnerExecutionsByTradeDates({
      ownerId,
      fromDate: windowStart(dates[0]!),
      toDate: dates.at(-1)!,
      tradeTypes: [SecurityTradeType.DividendPayment, SecurityTradeType.StockDistribution],
    });
  // other stock distributions, such as bonus shares and splits, are no dividend
  const dividends = pairCancellations(distributions).live.filter(
    execution =>
      tryToSecurityTradeType(execution.trade_type) === SecurityTradeType.DividendPayment ||
      isDividendInKindDistribution(execution),
  );
  return sales
    .filter(sale =>
      dividends.some(
        dividend =>
          securityKeyOf(dividend) === securityKeyOf(sale) &&
          dividend.trade_date <= sale.trade_date &&
          dividend.trade_date >= windowStart(sale.trade_date),
      ),
    )
    .map(sale => sale.id);
}
