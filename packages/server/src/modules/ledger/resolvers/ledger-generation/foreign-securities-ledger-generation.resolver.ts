import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { SecuritiesTaxCategoryKey } from '../../../../__generated__/types.js';
import { SecurityTradeType, type Currency } from '../../../../shared/enums.js';
import { formatStringifyAmount } from '../../../../shared/helpers/amount.js';
import { utcDateToTimelessDate } from '../../../../shared/helpers/timeless-date.js';
import type { LedgerProto, StrictLedgerProto } from '../../../../shared/types/index.js';
import {
  securitiesTaxCategoryLabel,
  type SecuritiesTaxCategoryIds,
} from '../../../admin-context/helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { getChargeBusinesses } from '../../../charges/helpers/common.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { FinancialAccountsProvider } from '../../../financial-accounts/providers/financial-accounts.provider.js';
import {
  cancelledTradeType,
  pairCancellations,
} from '../../../foreign-securities/helpers/security-cancellations.helper.js';
import {
  calculateFifoCostBasis,
  classifyUnitRemoval,
  type FifoCostBasis,
  type UnitRemovalKind,
} from '../../../foreign-securities/helpers/security-cost-basis.helper.js';
import {
  calculateDisposalPnL,
  compareWithBankProfitLoss,
  costBasisProblem,
  describeSecurity,
  getExecutionBankRate,
  type BankProfitLossMismatch,
} from '../../../foreign-securities/helpers/security-disposal.helper.js';
import {
  isCancelledExecution,
  isCashlessUnitExpiration,
  tryToSecurityTradeType,
} from '../../../foreign-securities/helpers/security-execution-enums.helper.js';
import {
  getSecurityLocality,
  type SecurityLocality,
} from '../../../foreign-securities/helpers/security-locality.helper.js';
import {
  ownerSeriesExchangeSource,
  resolveSeriesExchanges,
  seriesExchangeSourceExecutions,
  type SeriesExchanges,
} from '../../../foreign-securities/helpers/security-series-exchange.helper.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityEventDatesProvider } from '../../../foreign-securities/providers/security-event-dates.provider.js';
import type { SecurityExecutionRow } from '../../../foreign-securities/types.js';
import { MiscExpensesProvider } from '../../../misc-expenses/providers/misc-expenses.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import type { IGetTransactionsByChargeIdsResult } from '../../../transactions/types.js';
import { ledgerEntryFromMainTransaction } from '../../helpers/common-charge-ledger.helper.js';
import { splitFeeTransactions } from '../../helpers/fee-transactions.js';
import {
  buildDisposalEntry,
  buildDistributionEntry,
  buildIncomeEntry,
  buildIncomeReversalEntry,
  buildSaleRevaluationEntry,
  calculateDisposalGain,
  classifySecurityExecution,
  currencyOfLabel,
  displayDate,
  findCancelledPayment,
  findDistributionCancellation,
  getBankRateMismatch,
  getDistributionWithheldTax,
  getWithheldTax,
  INCOME_TAX_CATEGORY_KEYS,
  isDividendInKindDistribution,
  priceEntryAtRate,
  splitThroughClearingAccount,
  toAmount,
  validateSecurityCommissions,
  WITHHOLDING_TAX_CATEGORY_KEYS,
  withRateDateNote,
} from '../../helpers/foreign-securities-ledger.helper.js';
import { storeInitialGeneratedRecords } from '../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../helpers/misc-expenses-ledger.helper.js';
import {
  getFinancialAccountNonTradableTaxCategoryId,
  getFinancialAccountTaxCategoryId,
  getLedgerBalanceInfo,
  LedgerError,
  ledgerProtoToRecordsConverter,
  updateLedgerBalanceByEntry,
  validateTransactionBasicVariables,
} from '../../helpers/utils.helper.js';
import type { LedgerGenerator } from '../../types.js';

/** Below this, an amount is float noise rather than something to book */
const MIN_AMOUNT = 0.005;

/**
 * The account number of the tenant's foreign-securities account: what the securities side of
 * every cash movement is booked to, through its tax category in the movement's currency.
 */
const FOREIGN_SECURITIES_ACCOUNT_NUMBER = 'foreign_securities';

/**
 * Whether an execution's security is marked non-tradable (לא סחיר). A cash movement with no matched
 * execution, or a security ingestion has not created a business for yet, counts as tradable.
 */
async function isNonTradable(
  injector: Injector,
  ownerId: string,
  execution: SecurityExecutionRow | undefined,
): Promise<boolean> {
  if (!execution) {
    return false;
  }
  const security = await injector
    .get(SecurityBusinessesProvider)
    .getSecurityBusinessOfExecution(ownerId, execution);
  return security?.is_tradable === false;
}

/**
 * The tax category a security is held under in a currency: the securities account's usual one, or
 * its non-tradable one when the security is marked so
 */
async function securitiesTaxCategoryIdOf(
  injector: Injector,
  ownerId: string,
  securitiesAccount: Pick<IGetTransactionsByChargeIdsResult, 'account_id' | 'currency'>,
  execution: SecurityExecutionRow | undefined,
): Promise<string> {
  return (await isNonTradable(injector, ownerId, execution))
    ? getFinancialAccountNonTradableTaxCategoryId(injector, securitiesAccount)
    : getFinancialAccountTaxCategoryId(injector, securitiesAccount);
}

/**
 * A main transaction's entry with the security held under another tax category. The holding is the
 * entry's counterparty side: credited when the entry is creditor-counterparty, debited otherwise.
 */
function withHoldingTaxCategory(
  entry: StrictLedgerProto,
  taxCategoryId: string,
): StrictLedgerProto {
  return entry.isCreditorCounterparty
    ? { ...entry, creditAccountID1: taxCategoryId }
    : { ...entry, debitAccountID1: taxCategoryId };
}

/** How a ledger error names a cash movement, so the user can find it in the charge */
function describeTransaction(transaction: IGetTransactionsByChargeIdsResult): string {
  const date = transaction.debit_date_override ?? transaction.debit_date ?? transaction.event_date;
  return `"${transaction.source_description ?? transaction.id}" (${date}, ${transaction.amount} ${transaction.currency})`;
}

/**
 * The tax categories an entry needs, or null after recording the missing ones — those are the
 * tenant's to configure, so the charge's error panel offers to pick or create them.
 */
function requireTaxCategories<TKey extends SecuritiesTaxCategoryKey>(
  keys: readonly TKey[],
  taxCategories: SecuritiesTaxCategoryIds,
  errors: Set<string>,
  missingTaxCategories: Set<SecuritiesTaxCategoryKey>,
): Record<TKey, string> | null {
  const missing = keys.filter(key => !taxCategories[key]);
  if (missing.length) {
    for (const key of missing) {
      missingTaxCategories.add(key);
      errors.add(
        `Missing securities tax category "${securitiesTaxCategoryLabel(key)}" — set it from the charge's ledger errors to book securities income, sales and redemptions`,
      );
    }
    return null;
  }
  return Object.fromEntries(keys.map(key => [key, taxCategories[key]])) as Record<TKey, string>;
}

/** The bank's commission on an execution, in shekels — what the bank may deduct from its PnL */
function commissionLocal(execution: SecurityExecutionRow): number {
  return Math.abs(toAmount(execution.trade_commission_value_nis));
}

type DisposalKind = 'SALE' | 'REDEMPTION';

function describeDisposal(kind: DisposalKind, execution: SecurityExecutionRow): string {
  return `the ${kind === 'SALE' ? 'sale' : 'redemption'} of ${describeSecurity(execution)} on ${execution.trade_date}`;
}

/**
 * How the bank's own PnL report of a disposal disagrees with its FIFO lots, both at the bank's
 * own rates — so a difference points at the lots (or the bank's figures), not at a rate. Nothing
 * is checked when the bank reports no rate for the disposal or one of its lots.
 */
function bankProfitLossProblems(params: {
  kind: DisposalKind;
  execution: SecurityExecutionRow;
  history: readonly SecurityExecutionRow[];
  costBasis: FifoCostBasis;
  proceedsForeign: number;
  /** The currency the disposal was paid in, which its lots' costs are in */
  currency: Currency;
  isForeign: boolean;
}): string[] {
  const { execution, costBasis, isForeign } = params;
  const historyById = new Map(params.history.map(row => [row.id, row]));
  const bankRate = (row: SecurityExecutionRow | undefined) =>
    isForeign ? (row ? getExecutionBankRate(row)?.rate : undefined) : 1;

  const saleRate = bankRate(execution);
  const lotRates = costBasis.lots.map(lot => bankRate(historyById.get(lot.executionId)));
  if (saleRate == null || lotRates.some(rate => rate == null)) {
    return [];
  }

  const pnl = calculateDisposalPnL({
    proceedsForeign: params.proceedsForeign,
    saleRate,
    lots: costBasis.lots.map((lot, index) => ({ ...lot, rate: lotRates[index]! })),
  });
  // each lot's share of its purchase's commission, by units: in shekels, and in the lot's currency
  // when the purchase reports it in that currency
  const lotCommissions = costBasis.lots.map(lot => {
    const acquisition = historyById.get(lot.executionId);
    const units = Number(acquisition?.nv);
    if (!acquisition || !Number.isFinite(units) || units <= 0) {
      return { local: 0, foreign: 0 };
    }
    const share = lot.units / units;
    const foreign =
      currencyOfLabel(acquisition.trade_currency) === params.currency
        ? Math.abs(toAmount(acquisition.trade_commission_value_trade_currency))
        : 0;
    return { local: commissionLocal(acquisition) * share, foreign: foreign * share };
  });
  const mismatches = compareWithBankProfitLoss({
    execution,
    pnl,
    commissions: { disposalLocal: commissionLocal(execution), lots: lotCommissions },
    isForeign,
  });
  if (!mismatches.length) {
    return [];
  }

  const disposal = describeDisposal(params.kind, execution);
  const lots = costBasis.lots
    .map(
      (lot, index) =>
        `${lot.units} bought on ${lot.tradeDate} for ${formatStringifyAmount(lot.costForeign)} at ${lotRates[index]}`,
    )
    .join('; ');
  const describe = ({ field, ours, oursWithCommissions, bank }: BankProfitLossMismatch) => {
    const withCommissions =
      oursWithCommissions != null && Math.abs(oursWithCommissions - ours) >= MIN_AMOUNT
        ? `, or ${formatStringifyAmount(oursWithCommissions)} ₪ with the purchase commissions in the cost and the ${params.kind === 'SALE' ? 'sale' : 'redemption'} commission off the proceeds`
        : '';
    switch (field) {
      case 'NOMINAL':
        return `a nominal profit/loss of ${formatStringifyAmount(bank)} ₪, where its FIFO lots come to ${formatStringifyAmount(ours)} ₪${withCommissions}`;
      case 'RATE':
        return `linkage of ${formatStringifyAmount(bank)} ₪ (the size of the exchange-rate profit/loss, which it reports without a sign), where its FIFO lots come to an exchange-rate profit/loss of ${formatStringifyAmount(ours)} ₪${withCommissions}`;
      case 'REAL':
        return `a real profit/loss of ${formatStringifyAmount(bank)} ₪, where its FIFO lots come to ${formatStringifyAmount(ours)} ₪ (the lower of the price and nominal profit/loss)${withCommissions}`;
    }
  };
  return mismatches.map(
    mismatch =>
      `The bank reports ${describe(mismatch)} on ${disposal}, at the bank's own rates (sold at ${saleRate}; lots: ${lots}). It is booked from the lots.`,
  );
}

/**
 * The trade types whose cash movement is priced at the execution's event date
 * (`securityExecutionEventDate`) rather than at its debit date: the purchases, disposals and income
 * the securities account books. A cancellation is priced at the event date of what it cancels, so
 * the two net out: a cancelled buy here (`eventDatePricedExecution`), the reversal of a payment by
 * `priceAtCancelledPaymentRate`. A cancelled sale or redemption is not booked.
 */
const PRICED_AT_EVENT_DATE: ReadonlySet<SecurityTradeType> = new Set([
  SecurityTradeType.Buy,
  SecurityTradeType.Sell,
  SecurityTradeType.Redemption,
  SecurityTradeType.DividendPayment,
  SecurityTradeType.InterestPayment,
]);

/** A dividend or an interest payment, or the cancellation of one */
function isIncomePayment(execution: SecurityExecutionRow): boolean {
  const kind = classifySecurityExecution(
    isCancelledExecution(execution) ? { trade_type: cancelledTradeType(execution) } : execution,
  );
  return kind === 'DIVIDEND' || kind === 'INTEREST';
}

function isPricedAtEventDate(execution: SecurityExecutionRow): boolean {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return !!tradeType && PRICED_AT_EVENT_DATE.has(tradeType) && !isCancelledExecution(execution);
}

/**
 * The execution whose event date a cash movement is priced at: its own (`isPricedAtEventDate`), or,
 * for a cancelled buy, the buy it cancels (`pairCancellations` over the owner's history), so the
 * buy and its cancellation net out in the local currency. Null when the movement keeps its debit
 * date: any other cancellation (a payment's reversal is priced by `priceAtCancelledPaymentRate`),
 * a cancelled buy whose buy is not found, and the trade types not priced at an event date.
 */
async function eventDatePricedExecution(
  injector: Injector,
  ownerId: string,
  execution: SecurityExecutionRow,
): Promise<SecurityExecutionRow | null> {
  if (isPricedAtEventDate(execution)) {
    return execution;
  }
  if (
    !isCancelledExecution(execution) ||
    tryToSecurityTradeType(cancelledTradeType(execution)) !== SecurityTradeType.Buy
  ) {
    return null;
  }
  const history = await injector
    .get(ForeignSecuritiesProvider)
    .getSecurityOwnerHistory(execution, ownerId);
  return (
    pairCancellations(history).pairs.find(({ cancellation }) => cancellation.id === execution.id)
      ?.original ?? null
  );
}

/**
 * A cash movement's base entry priced at the representative rate of an event date, as the capital
 * gain prices it (`eventDatePricedExecution`): the whole entry, the bank's leg included, so it
 * stays balanced with no exchange-difference line between the event date and the debit date (see
 * `security-event-date.helper.ts`). Unchanged for a movement in the local currency, and for one
 * that keeps its debit date.
 */
async function priceAtEventDate(params: {
  injector: Injector;
  defaultLocalCurrency: Currency;
  baseEntry: StrictLedgerProto;
  /** the execution whose event date prices it (`eventDatePricedExecution`) */
  priced: SecurityExecutionRow | null;
}): Promise<StrictLedgerProto> {
  const { injector, defaultLocalCurrency, baseEntry, priced } = params;
  if (!priced || baseEntry.currency === defaultLocalCurrency || baseEntry.debitAmount1 == null) {
    return baseEntry;
  }
  const { date } = await injector.get(SecurityEventDatesProvider).getEventDate(priced);
  const rate = await injector
    .get(ExchangeProvider)
    .getExchangeRates(baseEntry.currency, defaultLocalCurrency, date);
  // booked on the event date, the day its rate belongs to; the cash keeps its value date
  return priceEntryAtRate(baseEntry, rate, {
    exchangeRateDate: date,
    currencyRate: baseEntry.currencyRate,
    invoiceDate: date,
  });
}

/**
 * The days the rates of the units sold were taken from (each lot's acquisition), so a reader can
 * check the exchange difference against the representative rates. The sale's own rate day is the
 * entry's invoice date.
 */
function revaluationCostRatesNote(purchaseDates: readonly string[]): string {
  const costDates = [...new Set(purchaseDates)].sort();
  if (!costDates.length) {
    return '';
  }
  return ` (cost ${costDates.length > 1 ? 'rates' : 'rate'} of ${costDates.map(displayDate).join(', ')})`;
}

async function saleRevaluationEntry(params: {
  injector: Injector;
  defaultLocalCurrency: Currency;
  kind: DisposalKind;
  execution: SecurityExecutionRow;
  disposalEntry: StrictLedgerProto;
  history: readonly SecurityExecutionRow[];
  costBasis: FifoCostBasis;
  proceedsForeign: number;
  taxCategories: SecuritiesTaxCategoryIds;
  errors: Set<string>;
  missingTaxCategories: Set<SecuritiesTaxCategoryKey>;
}): Promise<StrictLedgerProto | null> {
  const { injector, defaultLocalCurrency, kind, execution, disposalEntry, costBasis } = params;
  const disposal = describeDisposal(kind, execution);

  try {
    const historyById = new Map(params.history.map(row => [row.id, row]));
    const purchaseDates: string[] = [];
    const purchaseRates = await Promise.all(
      costBasis.lots.map(async (lot, index) => {
        const acquisition = historyById.get(lot.executionId);
        if (!acquisition) {
          throw new LedgerError(
            `the acquisition of ${lot.units} units on ${lot.tradeDate} was not found, so the rate they were bought at is unknown`,
          );
        }
        const { date } = await injector.get(SecurityEventDatesProvider).getEventDate(acquisition);
        purchaseDates[index] = date;
        return injector
          .get(ExchangeProvider)
          .getExchangeRates(disposalEntry.currency, defaultLocalCurrency, date);
      }),
    );

    const { ratePnL } = calculateDisposalPnL({
      proceedsForeign: params.proceedsForeign,
      saleRate: disposalEntry.localCurrencyDebitAmount1 / disposalEntry.debitAmount1!,
      lots: costBasis.lots.map((lot, index) => ({ ...lot, rate: purchaseRates[index]! })),
    });
    if (Math.abs(ratePnL) < MIN_AMOUNT) {
      return null;
    }
    const exchangeKey: SecuritiesTaxCategoryKey =
      ratePnL > 0
        ? 'FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN'
        : 'FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS';
    if (
      !requireTaxCategories(
        [exchangeKey],
        params.taxCategories,
        params.errors,
        params.missingTaxCategories,
      )
    ) {
      return null;
    }

    return buildSaleRevaluationEntry(disposalEntry, {
      ratePnL,
      exchangeGainTaxCategoryId: params.taxCategories.FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN,
      exchangeLossTaxCategoryId: params.taxCategories.FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS,
      localCurrency: defaultLocalCurrency,
      description: `${kind === 'SALE' ? 'Sale' : 'Redemption'} revaluation: ${costBasis.redeemedUnits} × ${describeSecurity(execution)}${revaluationCostRatesNote(purchaseDates)}`,
    });
  } catch (e) {
    params.errors.add(
      `Could not book the exchange-rate part of ${disposal}: ${(e as Error)?.message ?? e}. It is left to the year-end revaluation.`,
    );
    return null;
  }
}

/**
 * A disposal that draws on lots a fund series exchange brought over from an old series held under
 * another securities tax category (tradable vs. non-tradable): the exchange moved their cost from
 * one account to the other, which needs a reclassification entry at cost. Not booked: reported, so
 * the accountant books it. Null when every old series the lots came from is held like this one.
 */
async function seriesExchangeReclassificationProblem(params: {
  injector: Injector;
  ownerId: string;
  kind: DisposalKind;
  execution: SecurityExecutionRow;
  costBasis: FifoCostBasis;
  seriesExchanges: SeriesExchanges<SecurityExecutionRow>;
}): Promise<string | null> {
  const { injector, ownerId, execution, costBasis, seriesExchanges } = params;
  const lotIds = new Set(costBasis.lots.map(lot => lot.executionId));
  const oldSeries = [...seriesExchanges.sources.values()].filter(({ history }) =>
    history.some(row => lotIds.has(row.id)),
  );
  if (oldSeries.length === 0) {
    return null;
  }
  const nonTradable = await isNonTradable(injector, ownerId, execution);
  const differing: SecurityExecutionRow[] = [];
  for (const { transferOut } of oldSeries) {
    if ((await isNonTradable(injector, ownerId, transferOut)) !== nonTradable) {
      differing.push(transferOut);
    }
  }
  if (differing.length === 0) {
    return null;
  }
  const held = (nonTradableHolding: boolean) => (nonTradableHolding ? 'non-tradable' : 'tradable');
  return `${describeDisposal(params.kind, execution)} draws on lots a fund series exchange brought over from ${differing.map(row => `${describeSecurity(row)} (${held(!nonTradable)}, exchanged on ${row.trade_date})`).join(', ')}, while ${describeSecurity(execution)} is ${held(nonTradable)}: the exchange needs a reclassification entry at cost between the two securities accounts, which is not booked automatically.`;
}

/**
 * The entries of a disposal — a sale or a redemption — from the FIFO lots it draws on: the
 * disposal entry (cost out, price PnL, withheld tax) and, for a foreign-currency one, the sale
 * revaluation entry (rate PnL). Throws a `LedgerError` for anything that prevents the disposal
 * entry; the sale revaluation entry is left out, with its own error, when it cannot be booked.
 */
async function disposalLedgerEntries(params: {
  injector: Injector;
  ownerId: string;
  defaultLocalCurrency: Currency;
  kind: DisposalKind;
  execution: SecurityExecutionRow;
  baseEntry: StrictLedgerProto;
  withheldTax: number;
  requireLocality: () => SecurityLocality;
  taxCategories: SecuritiesTaxCategoryIds;
  errors: Set<string>;
  missingTaxCategories: Set<SecuritiesTaxCategoryKey>;
}): Promise<StrictLedgerProto[]> {
  const { injector, ownerId, defaultLocalCurrency, kind, execution, baseEntry, withheldTax } =
    params;
  const cashCurrency = baseEntry.currency;
  const isForeign = cashCurrency !== defaultLocalCurrency;
  const hasWithheldTax = Math.abs(withheldTax) >= MIN_AMOUNT;

  if (kind === 'SALE' && hasWithheldTax) {
    throw new LedgerError(
      `The bank reports ${withheldTax} ${cashCurrency} tax withheld on ${describeDisposal(kind, execution)}, and booking tax withheld on a sale is not supported yet`,
    );
  }
  if (isForeign && !baseEntry.debitAmount1) {
    throw new LedgerError(
      `The cash leg of ${describeDisposal(kind, execution)} has no ${cashCurrency} amount, so its rate cannot be worked out`,
    );
  }
  // only withheld tax depends on locality, so a redemption without it books as is even when the
  // execution has no issuer country or ISIN
  const withholdingKeys = hasWithheldTax
    ? [WITHHOLDING_TAX_CATEGORY_KEYS.REDEMPTION[params.requireLocality()]]
    : [];

  const ownHistory = await injector
    .get(ForeignSecuritiesProvider)
    .getSecurityOwnerHistory(execution, ownerId);
  // units that came from a fund series exchange carry the old series' lots
  const seriesExchanges = await resolveSeriesExchanges(
    ownHistory,
    cashCurrency,
    ownerSeriesExchangeSource(injector, ownerId),
  );
  const costBasis = calculateFifoCostBasis(ownHistory, execution, cashCurrency, seriesExchanges);
  const problem = costBasisProblem(execution, costBasis);
  if (problem) {
    throw new LedgerError(problem);
  }
  // where the lots' acquisitions are looked up: the old series' purchases too
  const history = [...ownHistory, ...seriesExchangeSourceExecutions(seriesExchanges)];
  const reclassification = await seriesExchangeReclassificationProblem({
    injector,
    ownerId,
    kind,
    execution,
    costBasis,
    seriesExchanges,
  });
  if (reclassification) {
    params.errors.add(reclassification);
  }

  const gain = calculateDisposalGain(baseEntry, {
    costForeign: costBasis.costForeign,
    withheldTax,
  });
  const gainOrLossKeys: SecuritiesTaxCategoryKey[] =
    gain >= MIN_AMOUNT
      ? ['FOREIGN_SECURITIES_SALE_GAIN']
      : gain <= -MIN_AMOUNT
        ? ['FOREIGN_SECURITIES_SALE_LOSS']
        : [];
  const ids = requireTaxCategories(
    [...gainOrLossKeys, ...withholdingKeys],
    params.taxCategories,
    params.errors,
    params.missingTaxCategories,
  );
  if (!ids) {
    return [baseEntry];
  }

  const disposalEntry = buildDisposalEntry(baseEntry, {
    costForeign: costBasis.costForeign,
    withheldTax,
    gainTaxCategoryId: params.taxCategories.FOREIGN_SECURITIES_SALE_GAIN,
    lossTaxCategoryId: params.taxCategories.FOREIGN_SECURITIES_SALE_LOSS,
    withholdingTaxCategoryId: withholdingKeys.length ? ids[withholdingKeys[0]] : undefined,
  });
  const proceedsForeign =
    (baseEntry.debitAmount1 ?? baseEntry.localCurrencyDebitAmount1) + withheldTax;
  const revaluationEntry = isForeign
    ? await saleRevaluationEntry({
        injector,
        defaultLocalCurrency,
        kind,
        execution,
        disposalEntry,
        history,
        costBasis,
        proceedsForeign,
        taxCategories: params.taxCategories,
        errors: params.errors,
        missingTaxCategories: params.missingTaxCategories,
      })
    : null;

  for (const problem of bankProfitLossProblems({
    kind,
    execution,
    history,
    costBasis,
    proceedsForeign,
    currency: cashCurrency,
    isForeign,
  })) {
    params.errors.add(problem);
  }

  return revaluationEntry ? [disposalEntry, revaluationEntry] : [disposalEntry];
}

/**
 * The entries for one cash movement: the base entry (bank ↔ securities account), reshaped by the
 * execution behind it for dividends, bond interest, sales and redemptions — a disposal adds a
 * second entry for its rate PnL. Anything that prevents that is recorded as a ledger error and
 * leaves the base entry as it is.
 */
async function securitiesLedgerEntries(params: {
  injector: Injector;
  ownerId: string;
  locality: string;
  defaultLocalCurrency: Currency;
  transaction: IGetTransactionsByChargeIdsResult;
  baseEntry: StrictLedgerProto;
  execution: SecurityExecutionRow | undefined;
  /** The payment a cancelled execution cancels, when it is in this charge */
  cancelledPaymentOf: (execution: SecurityExecutionRow) => {
    transaction: IGetTransactionsByChargeIdsResult;
    execution: SecurityExecutionRow;
  } | null;
  taxCategories: SecuritiesTaxCategoryIds;
  errors: Set<string>;
  missingTaxCategories: Set<SecuritiesTaxCategoryKey>;
}): Promise<StrictLedgerProto[]> {
  const { injector, locality, transaction, baseEntry, execution, taxCategories, errors } = params;
  const transactionDescription = describeTransaction(transaction);

  if (!execution) {
    errors.add(
      `Transaction ${transactionDescription} has no matched security execution — make sure the securities transactions of its account were scraped for that day`,
    );
    return [baseEntry];
  }

  // A cancellation sends the cash back the other way, and is booked by what it cancels. A cancelled
  // buy (which the bank may report as a sale) needs only the base entry, as the buy did. A
  // cancelled dividend or interest payment books as the mirror of its income entry; a cancelled
  // sale or redemption would also have to restore the units' cost, which is not supported.
  const isCancellation = isCancelledExecution(execution);
  const kind = classifySecurityExecution(
    isCancellation ? { trade_type: cancelledTradeType(execution) } : execution,
  );
  if (kind === 'OTHER') {
    return [baseEntry];
  }

  if (isCancellation && (kind === 'SALE' || kind === 'REDEMPTION')) {
    errors.add(
      `Transaction ${transactionDescription} reverses a cancelled ${kind === 'SALE' ? 'sale' : 'redemption'} of ${describeSecurity(execution)}, and booking the reversal is not supported yet`,
    );
    return [baseEntry];
  }

  try {
    const cashCurrency = baseEntry.currency;
    const tax = getWithheldTax(execution, cashCurrency);
    if (!tax.isConsistent) {
      errors.add(
        `Withheld tax of ${tax.withheld} ${cashCurrency} reported for transaction ${transactionDescription} does not match ${isCancellation ? 'the reversed gross minus net' : 'gross minus net'} (${tax.deduced} ${cashCurrency})`,
      );
    }
    const hasWithheldTax = Math.abs(tax.withheld) >= MIN_AMOUNT;
    const requireLocality = (): SecurityLocality => {
      const securityLocality = getSecurityLocality(execution, locality);
      if (!securityLocality) {
        throw new LedgerError(
          `Cannot tell whether ${describeSecurity(execution)} of transaction ${transactionDescription} is local or foreign: its execution has no issuer country or ISIN`,
        );
      }
      return securityLocality;
    };

    // A reversal is priced at the rate of the payment it cancels — its event date's — so its income
    // and withheld tax net out in the local currency too, rather than leaving a currency
    // difference on them.
    const priceAtCancelledPaymentRate = async (): Promise<StrictLedgerProto> => {
      const original = params.cancelledPaymentOf(execution);
      const pricing = original ? validateTransactionBasicVariables(original.transaction) : null;
      if (!original || pricing?.currency !== cashCurrency) {
        errors.add(
          `Transaction ${transactionDescription} cancels ${kind === 'DIVIDEND' ? 'a dividend' : 'an interest payment'} of ${describeSecurity(execution)} that is not in this charge, so its reversal is priced at the cancellation day's rate; any exchange difference stays on its income and withheld tax`,
        );
        return baseEntry;
      }
      const { date: exchangeRateDate } = await injector
        .get(SecurityEventDatesProvider)
        .getEventDate(original.execution);
      const rate = await injector
        .get(ExchangeProvider)
        .getExchangeRates(cashCurrency, params.defaultLocalCurrency, exchangeRateDate);
      // booked on the cancelled payment's event date, the day its rate belongs to, as the payment is
      return priceEntryAtRate(baseEntry, rate, {
        exchangeRateDate,
        currencyRate: original.transaction.currency_rate
          ? Number(original.transaction.currency_rate)
          : undefined,
        invoiceDate: exchangeRateDate,
      });
    };

    if (kind === 'DIVIDEND' || kind === 'INTEREST') {
      const securityLocality = requireLocality();
      const incomeKey = INCOME_TAX_CATEGORY_KEYS[kind][securityLocality];
      const withholdingKey = hasWithheldTax
        ? WITHHOLDING_TAX_CATEGORY_KEYS[kind][securityLocality]
        : undefined;
      const ids = requireTaxCategories(
        withholdingKey ? [incomeKey, withholdingKey] : [incomeKey],
        taxCategories,
        errors,
        params.missingTaxCategories,
      );
      if (!ids) {
        return [baseEntry];
      }
      const incomeParams = {
        incomeTaxCategoryId: ids[incomeKey],
        withholdingTaxCategoryId: withholdingKey ? ids[withholdingKey] : undefined,
        withheldTax: tax.withheld,
      };
      if (!isCancellation) {
        return [buildIncomeEntry(baseEntry, incomeParams)];
      }
      // money coming in is no reversal, which building it reports; there is nothing to price
      const reversalBase =
        cashCurrency === params.defaultLocalCurrency || baseEntry.isCreditorCounterparty
          ? baseEntry
          : await priceAtCancelledPaymentRate();
      return [buildIncomeReversalEntry(reversalBase, incomeParams)];
    }

    return await disposalLedgerEntries({
      injector: params.injector,
      ownerId: params.ownerId,
      defaultLocalCurrency: params.defaultLocalCurrency,
      kind,
      execution,
      baseEntry,
      withheldTax: tax.withheld,
      requireLocality,
      taxCategories,
      errors,
      missingTaxCategories: params.missingTaxCategories,
    });
  } catch (e) {
    errors.add(
      e instanceof LedgerError
        ? e.message
        : `Failed to book the security execution of transaction ${transactionDescription}: ${(e as Error)?.message ?? e}`,
    );
    return [baseEntry];
  }
}

/**
 * The entry for an execution the charge books directly (see `charges_securities_executions`):
 * so far only a stock distribution paid as a dividend in kind, booked as dividend income at the
 * value of the shares received. Null after recording why it cannot be booked.
 */
async function distributionLedgerEntry(params: {
  injector: Injector;
  ownerId: string;
  chargeId: string;
  locality: string;
  defaultLocalCurrency: Currency;
  execution: SecurityExecutionRow;
  /** The owner's foreign-securities account */
  securitiesAccountId: string;
  /** The executions of the distribution's security in its account, shared across distributions */
  getHistory: (execution: SecurityExecutionRow) => Promise<SecurityExecutionRow[]>;
  taxCategories: SecuritiesTaxCategoryIds;
  errors: Set<string>;
  missingTaxCategories: Set<SecuritiesTaxCategoryKey>;
}): Promise<StrictLedgerProto | null> {
  const { injector, ownerId, execution, errors } = params;
  const distribution = `the stock distribution of ${describeSecurity(execution)} on ${execution.trade_date}`;

  if (!isDividendInKindDistribution(execution)) {
    // Bonus issues and splits are not income — they move the cost of the existing holding — and
    // none has been seen yet; they are to be handled when one is.
    errors.add(
      `Cannot book the securities execution of ${describeSecurity(execution)} on ${execution.trade_date}: only stock distributions paid as a dividend in kind are booked without a cash transaction so far`,
    );
    return null;
  }
  if (isCancelledExecution(execution)) {
    errors.add(`Booking the cancellation of ${distribution} is not supported yet`);
    return null;
  }

  try {
    const withheldTax = getDistributionWithheldTax(execution);
    if (Math.abs(withheldTax) >= MIN_AMOUNT) {
      throw new LedgerError(
        `The bank reports ${withheldTax} withheld tax on ${distribution}, and booking tax withheld on a stock distribution is not supported yet`,
      );
    }

    const currency = currencyOfLabel(execution.trade_currency);
    if (!currency) {
      throw new LedgerError(`Cannot book ${distribution}: its execution reports no trade currency`);
    }

    const securityLocality = getSecurityLocality(execution, params.locality);
    if (!securityLocality) {
      throw new LedgerError(
        `Cannot tell whether ${describeSecurity(execution)} of ${distribution} is local or foreign: its execution has no issuer country or ISIN`,
      );
    }
    const incomeKey = INCOME_TAX_CATEGORY_KEYS.DIVIDEND[securityLocality];
    const ids = requireTaxCategories(
      [incomeKey],
      params.taxCategories,
      errors,
      params.missingTaxCategories,
    );
    if (!ids) {
      return null;
    }

    const securitiesTaxCategoryId = await securitiesTaxCategoryIdOf(
      injector,
      ownerId,
      { account_id: params.securitiesAccountId, currency },
      execution,
    );

    // a dividend in kind's event date is its distribution date, unless corrected by hand
    const eventDates = injector.get(SecurityEventDatesProvider);
    const eventDate = await eventDates.getEventDate(execution);
    for (const problem of await eventDates.getEventDateProblems(ownerId, execution)) {
      errors.add(problem);
    }
    const rate =
      currency === params.defaultLocalCurrency
        ? 1
        : await injector
            .get(ExchangeProvider)
            .getExchangeRates(currency, params.defaultLocalCurrency, eventDate.date);

    if (currency !== params.defaultLocalCurrency) {
      const mismatch = getBankRateMismatch(execution, rate);
      if (mismatch) {
        // Reported, not fatal: the ledger's rate is the one booked, the difference is for the user
        // to look into.
        errors.add(
          `${distribution[0]!.toUpperCase()}${distribution.slice(1)} is booked at the ledger rate of ${mismatch.ledgerRate} ${params.defaultLocalCurrency} per ${currency}, but the bank priced it at ${mismatch.bankRate}`,
        );
      }
    }

    // A cancellation is a row of its own, which no charge links — so it is looked for here.
    // Ingestion skips distributions cancelled by then; this catches a cancellation that came later.
    if (findDistributionCancellation(execution, await params.getHistory(execution))) {
      errors.add(
        `The bank reports a cancellation of ${distribution}, and booking the reversal is not supported yet`,
      );
    }

    return withRateDateNote({
      ...buildDistributionEntry({
        execution,
        securitiesTaxCategoryId,
        incomeTaxCategoryId: ids[incomeKey],
        currency,
        defaultLocalCurrency: params.defaultLocalCurrency,
        rate,
        ownerId,
        chargeId: params.chargeId,
      }),
      invoiceDate: eventDate.date,
      exchangeRateDate: eventDate.date,
    });
  } catch (e) {
    errors.add(
      e instanceof LedgerError
        ? e.message
        : `Failed to book ${distribution}: ${(e as Error)?.message ?? e}`,
    );
    return null;
  }
}

/** Why a cash-less removal the history explains otherwise is not a removal */
const UNBOOKED_REMOVAL_REASONS: Record<Exclude<UnitRemovalKind, 'LEFT_OWNER'>, string> = {
  CANCELLED: 'the bank cancelled it',
  UNIT_RESTATEMENT: 'it restates the holding in place, as a reverse split',
  MOVED_BETWEEN_ACCOUNTS: "a transfer in to another of the owner's accounts took the units in",
  AWAITING_TRANSFER_IN:
    "a transfer in to another of the owner's accounts may still take the units in",
};

/** How far a removal's misc expenses may be from its FIFO cost: they are booked in cents */
const REMOVAL_COST_TOLERANCE = 0.01;

/**
 * Checks units the bank removed with no cash (`isCashlessUnitExpiration`), which a charge books
 * through a misc expense that ingestion creates with it
 * (`SecurityExecutionChargesProvider.ensureCashlessRemovalCharges`). The misc expense is booked
 * like any other; this only records what needs the user's attention:
 * - the history shows the units did not leave the owner after all;
 * - the charge has no misc expense for the removal, with the reason when its cost is unknown;
 * - the misc expenses book another amount than the units' FIFO cost now comes to.
 *
 * A removal that is booked as it should be reports nothing: its misc expense shows on the charge,
 * and the charge awaits the accountant's approval like any other.
 */
async function checkCashlessRemoval(params: {
  injector: Injector;
  ownerId: string;
  chargeId: string;
  execution: SecurityExecutionRow;
  errors: Set<string>;
}): Promise<void> {
  const { injector, ownerId, execution, errors } = params;
  const removal = `the removal of ${Number(execution.nv ?? 0)} units of ${describeSecurity(execution)} without cash on ${execution.trade_date}`;
  const Removal = `${removal[0]!.toUpperCase()}${removal.slice(1)}`;

  try {
    const currency = currencyOfLabel(execution.trade_currency);
    if (!currency) {
      throw new LedgerError(`Cannot check ${removal}: its execution reports no trade currency`);
    }

    const [history, expenses] = await Promise.all([
      injector.get(ForeignSecuritiesProvider).getSecurityOwnerHistory(execution, ownerId),
      injector.get(MiscExpensesProvider).getExpensesByChargeIdLoader.load(params.chargeId),
    ]);
    const kind = classifyUnitRemoval(history, execution, utcDateToTimelessDate(new Date()));
    if (kind !== 'LEFT_OWNER') {
      throw new LedgerError(
        `${Removal} is not a removal: ${kind ? UNBOOKED_REMOVAL_REASONS[kind] : 'it is not a transfer out'}. Delete the charge's misc expense; if the charge holds nothing else, it can be deleted.`,
      );
    }

    // the same cost the removal's misc expense was created at: lots a fund series exchange
    // brought over from an old series included
    const seriesExchanges = await resolveSeriesExchanges(
      history,
      currency,
      ownerSeriesExchangeSource(injector, ownerId),
    );
    const costBasis = calculateFifoCostBasis(history, execution, currency, seriesExchanges);
    const problem = costBasisProblem(execution, costBasis);
    if (expenses.length === 0) {
      throw new LedgerError(
        `${Removal} is not booked: the charge has no misc expense for it. ${problem ?? `Add one of ${formatStringifyAmount(costBasis.costForeign)} ${currency}, its FIFO cost, debiting foreign securities fees and crediting the securities account the units were held in.`}`,
      );
    }

    const booked = expenses
      .filter(expense => expense.currency === currency)
      .reduce((sum, expense) => sum + Number(expense.amount), 0);
    if (problem) {
      errors.add(problem);
    } else if (Math.abs(booked - costBasis.costForeign) >= REMOVAL_COST_TOLERANCE) {
      errors.add(
        `The misc expenses of ${removal} book ${formatStringifyAmount(booked)} ${currency}, but the FIFO cost of the units comes to ${formatStringifyAmount(costBasis.costForeign)} ${currency}`,
      );
    }
  } catch (e) {
    errors.add(
      e instanceof LedgerError
        ? e.message
        : `Failed to check ${removal}: ${(e as Error)?.message ?? e}`,
    );
  }
}

export const generateLedgerRecordsForForeignSecurities: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  const chargeId = charge.id;
  const {
    ownerId,
    defaultLocalCurrency,
    locality,
    ledgerLock,
    foreignSecurities: { taxCategories },
    general: {
      taxCategories: { exchangeRateTaxCategoryId },
    },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const errors: Set<string> = new Set();
  const missingTaxCategories = new Set<SecuritiesTaxCategoryKey>();

  try {
    // validate ledger records are balanced
    const ledgerBalance = new Map<
      string,
      {
        amount: number;
        entityId: string;
        foreignAmounts?: Partial<Record<Currency, { local: number; foreign: number }>>;
      }
    >();

    const transactionsPromise = injector
      .get(TransactionsProvider)
      .transactionsByChargeIDLoader.load(chargeId);

    const financialAccountsPromise = injector
      .get(FinancialAccountsProvider)
      .getFinancialAccountsByOwnerIdLoader.load(ownerId);

    const executionsPromise = injector
      .get(ForeignSecuritiesProvider)
      .getChargeExecutionsByTransactionId(chargeId, charge.owner_id);

    // executions with no cash leg, which the charge books directly
    const linkedExecutionsPromise = injector
      .get(ForeignSecuritiesProvider)
      .executionsByChargeIdLoader.load(chargeId);

    const [
      transactions,
      financialAccounts,
      { mainBusinessId },
      executionsByTransactionId,
      linkedExecutions,
    ] = await Promise.all([
      transactionsPromise,
      financialAccountsPromise,
      getChargeBusinesses(chargeId, injector),
      executionsPromise,
      linkedExecutionsPromise,
    ]);
    const ownExecutions = linkedExecutions.filter(
      execution => execution.owner_id === charge.owner_id,
    );
    // units removed with no cash are booked by the charge's misc expense, and only checked here;
    // everything else linked is a distribution
    const cashlessRemovals = ownExecutions.filter(isCashlessUnitExpiration);
    const distributions = ownExecutions.filter(execution => !isCashlessUnitExpiration(execution));

    const foreignSecuritiesAccountId = financialAccounts.find(
      account => account.type === 'FOREIGN_SECURITIES',
    )?.id;

    if (!foreignSecuritiesAccountId) {
      throw new GraphQLError('Foreign securities account is missing');
    }

    const entriesPromises: Array<Promise<unknown>> = [];
    const financialAccountLedgerEntries: StrictLedgerProto[] = [];
    const saleRevaluationLedgerEntries: StrictLedgerProto[] = [];
    const distributionLedgerEntries: StrictLedgerProto[] = [];
    const feeFinancialAccountLedgerEntries: LedgerProto[] = [];
    const miscExpensesLedgerEntries: LedgerProto[] = [];

    // generate ledger from transactions
    const { mainTransactions, feeTransactions } = splitFeeTransactions(transactions);

    // The bank charges an execution's commission as a fee row of its own, which lands in this
    // charge by reference. The fees are booked as they are either way; this only reports a
    // commission the bank says it took on an income payment that the charge does not show. Every
    // matched execution is counted, since every fee of the security is; only income payments are
    // reported, as the commission convention of trades is not established yet. A distribution's
    // commission is a fee row in a charge of its own until the user merges it into this one, which
    // the error says.
    const isIncome = (execution: SecurityExecutionRow) => {
      const kind = classifySecurityExecution(execution);
      return kind === 'DIVIDEND' || kind === 'INTEREST' || isDividendInKindDistribution(execution);
    };
    const commissionMismatches = validateSecurityCommissions(
      // A merged-in transaction can also be matched to a linked distribution; count it once, or
      // its commission would be expected twice.
      [
        ...new Map(
          [...executionsByTransactionId.values(), ...distributions].map(execution => [
            execution.id,
            execution,
          ]),
        ).values(),
      ],
      feeTransactions,
    ).filter(mismatch => mismatch.executions.some(isIncome));
    for (const mismatch of commissionMismatches) {
      const security = describeSecurity(mismatch.executions[0]!);
      const isDistribution = mismatch.executions.some(execution =>
        distributions.some(distribution => distribution.id === execution.id),
      );
      errors.add(
        mismatch.charged === 0
          ? `A commission of ${formatStringifyAmount(-mismatch.expected)} ${mismatch.currency} was reported for ${security}, but the charge has no fee transaction for it${isDistribution ? ' — merge the charge holding the commission fee into this one' : ''}`
          : `Fee transactions for ${security} charge ${formatStringifyAmount(-mismatch.charged)} ${mismatch.currency}, but the bank reported a commission of ${formatStringifyAmount(-mismatch.expected)} ${mismatch.currency}`,
      );
    }

    // A cancelled payment is priced at the rate of the payment it cancels, looked for among the
    // charge's other matched executions.
    const matchedPayments = mainTransactions.flatMap(transaction => {
      const execution = executionsByTransactionId.get(transaction.id);
      return execution ? [{ transaction, execution }] : [];
    });
    const cancelledPaymentOf = (execution: SecurityExecutionRow) => {
      if (!isCancelledExecution(execution) || !isIncomePayment(execution)) {
        return null;
      }
      const original = findCancelledPayment(
        execution,
        matchedPayments.map(payment => payment.execution),
      );
      return matchedPayments.find(payment => payment.execution === original) ?? null;
    };

    // Each resolves to its entries (the main one, then a sale's revaluation) rather than pushing
    // them, so the entries keep the transactions' order however the lookups interleave.
    const mainTransactionsPromises = mainTransactions.map(async transaction => {
      const execution = executionsByTransactionId.get(transaction.id);
      let baseEntry: StrictLedgerProto;
      // the bank row's own entry, at its own rate and dates: the cash leg of a split action
      let cashEntry: StrictLedgerProto;
      let pricedExecution: SecurityExecutionRow | null;
      try {
        baseEntry = await ledgerEntryFromMainTransaction(
          { ...transaction, source_reference: FOREIGN_SECURITIES_ACCOUNT_NUMBER },
          injector,
          chargeId,
          charge.owner_id,
          mainBusinessId ?? undefined,
        );
        if (await isNonTradable(injector, charge.owner_id, execution)) {
          // the entry holds the security under the account's usual tax category: move it to the
          // non-tradable one
          baseEntry = withHoldingTaxCategory(
            baseEntry,
            await getFinancialAccountNonTradableTaxCategoryId(injector, {
              account_id: foreignSecuritiesAccountId,
              currency: transaction.currency,
            }),
          );
        }
        cashEntry = baseEntry;
        pricedExecution = execution
          ? await eventDatePricedExecution(injector, charge.owner_id, execution)
          : null;
        baseEntry = await priceAtEventDate({
          injector,
          defaultLocalCurrency,
          baseEntry,
          priced: pricedExecution,
        });
      } catch (e) {
        if (e instanceof LedgerError) {
          errors.add(e.message);
          return;
        }
        throw e;
      }
      if (execution && isPricedAtEventDate(execution)) {
        for (const problem of await injector
          .get(SecurityEventDatesProvider)
          .getEventDateProblems(charge.owner_id, execution)) {
          errors.add(problem);
        }
      }

      const [ledgerEntry, ...revaluationEntries] = await securitiesLedgerEntries({
        injector,
        ownerId: charge.owner_id,
        locality,
        defaultLocalCurrency,
        transaction,
        baseEntry,
        execution,
        cancelledPaymentOf,
        taxCategories,
        errors,
        missingTaxCategories,
      });
      let mainEntries = [ledgerEntry!];
      let revaluations = revaluationEntries;
      // Booked on the event date it is priced at: a cancelled buy on its buy's and a cancelled
      // payment on its payment's, so the two net out there. The bank row's own record keeps the
      // row's dates (its event date as the invoice date, its debit date as the value date), so
      // the action is cleared through the clearing account whenever its event date is not both.
      const bookedExecution =
        pricedExecution ?? (execution ? (cancelledPaymentOf(execution)?.execution ?? null) : null);
      const eventDate = bookedExecution
        ? (await injector.get(SecurityEventDatesProvider).getEventDate(bookedExecution)).date
        : null;
      if (eventDate && (eventDate !== cashEntry.valueDate || eventDate !== cashEntry.invoiceDate)) {
        const ids = requireTaxCategories(
          ['FOREIGN_SECURITIES_CLEARING'],
          taxCategories,
          errors,
          missingTaxCategories,
        );
        if (ids) {
          try {
            mainEntries = splitThroughClearingAccount({
              entry: ledgerEntry!,
              cashEntry,
              clearingTaxCategoryId: ids.FOREIGN_SECURITIES_CLEARING,
              exchangeRateTaxCategoryId,
              eventDate,
              defaultLocalCurrency,
            });
            // the revaluation belongs to the sale itself, on its event date
            revaluations = revaluations.map(entry => ({
              ...entry,
              invoiceDate: eventDate,
              valueDate: eventDate,
            }));
          } catch (e) {
            if (!(e instanceof LedgerError)) {
              throw e;
            }
            errors.add(e.message);
          }
        }
      }
      for (const entry of [...mainEntries, ...revaluations]) {
        updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
      }
      return { mainEntries, revaluations };
    });

    // create a ledger record for fee transactions
    const feeTransactionsPromises = feeTransactions.map(async transaction => {
      const ids = requireTaxCategories(
        ['FOREIGN_SECURITIES_FEES'],
        taxCategories,
        errors,
        missingTaxCategories,
      );
      if (!ids) {
        return;
      }
      const foreignSecuritiesFeesCategoryId = ids.FOREIGN_SECURITIES_FEES;

      try {
        // for each transaction, create a ledger record
        const { currency, valueDate, exchangeRateDate } =
          validateTransactionBasicVariables(transaction);

        let amount = Number(transaction.amount);
        let foreignAmount: number | undefined = undefined;

        if (currency !== defaultLocalCurrency) {
          // get exchange rate for currency
          const exchangeRate = await injector
            .get(ExchangeProvider)
            .getExchangeRates(currency, defaultLocalCurrency, exchangeRateDate);

          foreignAmount = amount;
          // calculate amounts in ILS:
          amount = exchangeRate * amount;
        }

        const accountTaxCategoryId = await getFinancialAccountTaxCategoryId(injector, transaction);

        const isCreditorCounterparty = amount > 0;

        const ledgerEntry: StrictLedgerProto = {
          id: transaction.id,
          invoiceDate: transaction.event_date,
          valueDate,
          currency,
          creditAccountID1: isCreditorCounterparty
            ? foreignSecuritiesFeesCategoryId
            : accountTaxCategoryId,
          creditAmount1: foreignAmount ? Math.abs(foreignAmount) : undefined,
          localCurrencyCreditAmount1: Math.abs(amount),
          debitAccountID1: isCreditorCounterparty
            ? accountTaxCategoryId
            : foreignSecuritiesFeesCategoryId,
          debitAmount1: foreignAmount ? Math.abs(foreignAmount) : undefined,
          localCurrencyDebitAmount1: Math.abs(amount),
          description: transaction.source_description ?? undefined,
          reference: transaction.origin_key,
          isCreditorCounterparty,
          ownerId: charge.owner_id,
          currencyRate: transaction.currency_rate ? Number(transaction.currency_rate) : undefined,
          chargeId,
        };

        feeFinancialAccountLedgerEntries.push(ledgerEntry);
        updateLedgerBalanceByEntry(ledgerEntry, ledgerBalance, defaultLocalCurrency);
      } catch (e) {
        if (e instanceof LedgerError) {
          errors.add(e.message);
          return;
        }
        throw e;
      }
    });

    // generate ledger from misc expenses
    const expensesLedgerPromise = generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        miscExpensesLedgerEntries.push(entry);
        updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
      });
    });

    // Executions the charge books directly. The history of a security's account is read once, however
    // many of its distributions the charge holds.
    const historyBySecurityAccount = new Map<string, Promise<SecurityExecutionRow[]>>();
    const getHistory = (execution: SecurityExecutionRow) => {
      const key = [
        execution.security,
        execution.bank_number,
        execution.branch_number,
        execution.account_number,
      ].join(':');
      const history = historyBySecurityAccount.getOrInsertComputed(key, () =>
        injector
          .get(ForeignSecuritiesProvider)
          .getSecurityAccountHistory(execution, charge.owner_id),
      );
      return history;
    };
    const distributionsPromises = distributions.map(async execution => {
      const entry = await distributionLedgerEntry({
        injector,
        ownerId: charge.owner_id,
        chargeId,
        locality,
        defaultLocalCurrency,
        execution,
        // owner-scoped, unlike a lookup by account number across the request's business scope
        securitiesAccountId: foreignSecuritiesAccountId,
        getHistory,
        taxCategories,
        errors,
        missingTaxCategories,
      });
      if (entry) {
        distributionLedgerEntries.push(entry);
        updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
      }
    });

    const cashlessRemovalsPromises = cashlessRemovals.map(execution =>
      checkCashlessRemoval({
        injector,
        ownerId: charge.owner_id,
        chargeId,
        execution,
        errors,
      }),
    );

    entriesPromises.push(
      ...mainTransactionsPromises,
      ...feeTransactionsPromises,
      expensesLedgerPromise,
      ...distributionsPromises,
      ...cashlessRemovalsPromises,
    );

    await Promise.all(entriesPromises);

    // the entry of each action that holds the security (its own, or its trade leg when split)
    const holdingEntries: StrictLedgerProto[] = [];
    for (const entries of await Promise.all(mainTransactionsPromises)) {
      if (entries) {
        holdingEntries.push(entries.mainEntries[0]!);
        financialAccountLedgerEntries.push(...entries.mainEntries);
        saleRevaluationLedgerEntries.push(...entries.revaluations);
      }
    }

    // booked concurrently; keep the charge's own order so regenerations match
    const distributionOrder = new Map(
      ownExecutions.map((execution, index) => [execution.id, index]),
    );
    distributionLedgerEntries.sort(
      (a, b) => (distributionOrder.get(a.id) ?? 0) - (distributionOrder.get(b.id) ?? 0),
    );

    const records = [
      ...financialAccountLedgerEntries,
      ...saleRevaluationLedgerEntries,
      ...distributionLedgerEntries,
      ...feeFinancialAccountLedgerEntries,
      ...miscExpensesLedgerEntries,
    ];
    // An entry is booked on its event date, which can be earlier than the charge's own dates: one
    // that lands in the locked period would change a closed period's books.
    if (ledgerLock) {
      for (const record of records) {
        if (record.invoiceDate <= ledgerLock) {
          errors.add(
            `"${record.description ?? record.id}" is booked on its event date, ${record.invoiceDate}, in the locked period (up to ${ledgerLock})`,
          );
        }
      }
    }
    if (insertLedgerRecordsIfNotExists) {
      await storeInitialGeneratedRecords(charge.id, records, injector);
    }

    // A bought security keeps its balance as a holding, and a charge can buy more than one. Allow
    // each account a main entry bought into, but only while its balance across the whole charge
    // is still a debit (debits are negative in the balance map): a security sold beyond what the
    // charge bought is reported. A charge of fees only has no main entry.
    const allowedUnbalancedBusinesses = new Set<string>(
      holdingEntries
        .filter(entry => !entry.isCreditorCounterparty)
        .map(entry => entry.debitAccountID1)
        .filter(accountId => (ledgerBalance.get(accountId)?.amount ?? 0) < 0),
    );
    const ledgerBalanceInfo = await getLedgerBalanceInfo(
      injector,
      ledgerBalance,
      errors,
      allowedUnbalancedBusinesses,
    );
    return {
      records: ledgerProtoToRecordsConverter(records),
      charge,
      balance: ledgerBalanceInfo,
      errors: Array.from(errors),
      missingSecuritiesTaxCategories: Array.from(missingTaxCategories),
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${chargeId}"\n${e}`,
    };
  }
};
