import type { Injector } from 'graphql-modules';
import { DocumentType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ChargeSpreadProvider } from '../../charges/providers/charge-spread.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { AnnualAuditProvider } from '../providers/annual-audit.provider.js';
import type { AnnualAuditCutoffProto } from '../types.js';
import {
  ACCRUAL_ACCOUNT_ROLES,
  clampCutoffMonths,
  computeAccrualBalances,
  CUTOFF_DOCUMENT_TYPES,
  CUTOFF_STEP_ID,
  cutoffWindowEnd,
  cutoffWindowStart,
  DEFAULT_SWING_MINIMUM_AMOUNT,
  DEFAULT_SWING_RATIO,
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
 * and the review decisions saved in the step's evidence.
 */
export async function loadAnnualAuditCutoff(
  injector: Injector,
  params: {
    ownerId: string;
    year: number;
    monthsAfterYearEnd?: number | null;
    swingRatio?: number | null;
    swingMinimumAmount?: number | null;
  },
): Promise<AnnualAuditCutoffProto> {
  const { ownerId, year } = params;
  const months = clampCutoffMonths(params.monthsAfterYearEnd);
  const ratio = params.swingRatio ?? DEFAULT_SWING_RATIO;
  const minimumAmount = params.swingMinimumAmount ?? DEFAULT_SWING_MINIMUM_AMOUNT;
  const windowStart = cutoffWindowStart(year);
  const windowEnd = cutoffWindowEnd(year, months);

  const adminContext = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId);
  if (!adminContext) {
    throw new Error(`No admin context for business ${ownerId}`);
  }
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

  const reviews = readCutoffEvidence(evidence);

  const balances = computeAccrualBalances(records, accounts, year).map(account => {
    const flagged = isSwingFlagged(
      account.priorBalance,
      account.closingBalance,
      ratio,
      minimumAmount,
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
    documentsByCharge,
    spreadByCharge,
  }).map(bill => ({ ...bill, ownerId, year, dismissal: reviews.bills[bill.chargeId] ?? null }));

  const status = deriveCutoffStatus({
    accountsConfigured: configuredIds.length === accounts.length,
    bills: bills.map(bill => ({ accrued: bill.accrued, dismissed: !!bill.dismissal })),
    swings: balances.map(account => ({
      flagged: account.flagged,
      acknowledged: !!account.acknowledgement,
    })),
  });

  return {
    ownerId,
    year,
    monthsAfterYearEnd: months,
    windowEnd,
    status,
    localCurrency: defaultLocalCurrency,
    accounts: balances,
    bills,
  };
}
