import type { Injector } from 'graphql-modules';
import { Currency, DocumentType } from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargeSpreadProvider } from '../../charges/providers/charge-spread.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';
import type { AnnualAuditCutoffProto } from '../types.js';
import {
  ACCRUAL_ACCOUNT_ROLES,
  billDismissal,
  bookingDocuments,
  clampCutoffMonths,
  computeAccrualBalances,
  CUTOFF_DOCUMENT_TYPES,
  CUTOFF_STEP_ID,
  cutoffWindowEnd,
  cutoffWindowStart,
  deriveCutoffStatus,
  isSwingAcknowledged,
  isSwingFlagged,
  readCutoffEvidence,
  selectCutoffBills,
  swingRatio,
  type AccrualAccountRole,
  type CutoffDocument,
} from './cutoff.helper.js';

/**
 * Everything the cut-off and accruals step shows for one business and year: the four accrual
 * accounts from the ledger, the bills after year end from the documents and the charges' spreads,
 * and the review decisions saved in the step's evidence. Every threshold comes from the business's
 * stored settings, so the step's status follows one rule whoever asks.
 */
export async function loadAnnualAuditCutoff(
  injector: Injector,
  params: { ownerId: string; year: number },
): Promise<AnnualAuditCutoffProto> {
  const { ownerId, year } = params;

  const [adminContext, settings] = await Promise.all([
    injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
    injector.get(AnnualAuditProvider).getCutoffSettings(ownerId),
  ]);
  if (!adminContext) {
    throw new Error(`No admin context for business ${ownerId}`);
  }
  const months = clampCutoffMonths(settings.monthsAfterYearEnd);
  const windowStart = cutoffWindowStart(year);
  const windowEnd = cutoffWindowEnd(year, months);
  const ledgerLock = adminContext.ledgerLock ?? null;

  const { crossYear, defaultLocalCurrency } = adminContext;
  const accountIds: Record<AccrualAccountRole, string | null> = {
    EXPENSES_TO_PAY: crossYear.expensesToPayTaxCategoryId ?? null,
    EXPENSES_IN_ADVANCE: crossYear.expensesInAdvanceTaxCategoryId ?? null,
    INCOME_TO_COLLECT: crossYear.incomeToCollectTaxCategoryId ?? null,
    INCOME_IN_ADVANCE: crossYear.incomeInAdvanceTaxCategoryId ?? null,
  };
  const accounts = ACCRUAL_ACCOUNT_ROLES.map(role => ({ role, taxCategoryId: accountIds[role] }));
  const configuredIds = accounts.map(a => a.taxCategoryId).filter((id): id is string => !!id);

  const [records, windowDocuments, evidence] = await Promise.all([
    configuredIds.length
      ? injector.get(LedgerProvider).getLedgerRecordsByEntities({
          ownerIds: [ownerId],
          entityIds: configuredIds,
          toDate: `${year}-12-31`,
        })
      : Promise.resolve([]),
    injector.get(DocumentsProvider).getDocumentsByExtendedFilters({
      ownerIDs: [ownerId],
      fromDate: windowStart,
      toDate: windowEnd,
      type: CUTOFF_DOCUMENT_TYPES.map(type => type as DocumentType),
    }),
    injector.get(AnnualAuditProvider).getStepEvidence(ownerId, year, CUTOFF_STEP_ID),
  ]);

  // every document and the spread of each charge with a document in the window
  const chargeIds = [
    ...new Set(windowDocuments.map(doc => doc.charge_id).filter((id): id is string => !!id)),
  ];
  const [chargeDocuments, chargeSpreads] = await Promise.all([
    Promise.all(
      chargeIds.map(id => injector.get(DocumentsProvider).getDocumentsByChargeIdLoader.load(id)),
    ),
    Promise.all(
      chargeIds.map(id =>
        injector.get(ChargeSpreadProvider).getChargeSpreadByChargeIdLoader.load(id),
      ),
    ),
  ]);
  const documentsByCharge = new Map<string, readonly CutoffDocument[]>();
  const spreadByCharge = new Map<string, readonly TimelessDateString[]>();
  chargeIds.forEach((chargeId, index) => {
    documentsByCharge.set(chargeId, (chargeDocuments[index] ?? []) as CutoffDocument[]);
    spreadByCharge.set(
      chargeId,
      (chargeSpreads[index] ?? []).map(spread => spread.year_of_relevance),
    );
  });

  const localRateByDocument = await loadLocalRates(
    injector,
    [...documentsByCharge.values()].flatMap(docs => bookingDocuments(docs)),
    defaultLocalCurrency,
  );

  const reviews = readCutoffEvidence(evidence);

  const balances = computeAccrualBalances(records, accounts, year).map(account => {
    const flagged = isSwingFlagged(
      account.priorBalance,
      account.closingBalance,
      settings.swingRatio,
      settings.swingMinimumAmount,
    );
    const review = reviews.swings[account.role];
    const acknowledged = isSwingAcknowledged(review, account);
    return {
      ...account,
      ownerId,
      year,
      localCurrency: defaultLocalCurrency,
      changeRatio: swingRatio(account.priorBalance, account.closingBalance),
      flagged,
      acknowledgement: acknowledged && review ? review : null,
    };
  });

  const bills = selectCutoffBills({
    ownerId,
    year,
    months,
    materialityAmount: settings.materialityAmount,
    ledgerLock,
    documentsByCharge,
    spreadByCharge,
    localRateByDocument,
  }).map(bill => ({
    ...bill,
    ownerId,
    year,
    localCurrency: defaultLocalCurrency,
    dismissal: billDismissal(bill, reviews),
  }));

  const status = deriveCutoffStatus({
    accountsConfigured: configuredIds.length === accounts.length,
    bills: bills.map(bill => ({
      blocking: bill.blocking,
      accrued: bill.accrued,
      dismissed: !!bill.dismissal && !bill.dismissal.bulk,
    })),
    swings: balances.map(account => ({
      flagged: account.flagged,
      acknowledged: !!account.acknowledgement,
    })),
  });

  return {
    ownerId,
    year,
    settings: { ...settings, ownerId, monthsAfterYearEnd: months },
    windowEnd,
    ledgerLock,
    closingYearLocked: !!ledgerLock && `${year}-12-31` <= ledgerLock,
    status,
    localCurrency: defaultLocalCurrency,
    accounts: balances,
    bills,
  };
}

/**
 * The local-currency rate of each document at its date: 1 for the local currency, null when no
 * rate is found (the bill then counts as material).
 */
async function loadLocalRates(
  injector: Injector,
  documents: readonly CutoffDocument[],
  localCurrency: Currency,
): Promise<Map<string, number | null>> {
  const rates = new Map<string, number | null>();
  await Promise.all(
    documents.map(async document => {
      const currency = formatCurrency(document.currency_code ?? localCurrency, true);
      if (!currency) {
        rates.set(document.id, null);
        return;
      }
      if (currency === localCurrency) {
        rates.set(document.id, 1);
        return;
      }
      try {
        const rate = await injector
          .get(ExchangeProvider)
          .getExchangeRates(currency, localCurrency, document.date!);
        rates.set(document.id, Number.isFinite(rate) && rate > 0 ? rate : null);
      } catch {
        rates.set(document.id, null);
      }
    }),
  );
  return rates;
}
