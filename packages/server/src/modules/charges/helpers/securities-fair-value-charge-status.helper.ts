import type { Injector } from 'graphql-modules';
import type { SecuritiesTaxCategoryKey } from '../../../__generated__/types.js';
import { securitiesTaxCategoryLabel } from '../../admin-context/helpers/securities-context.helper.js';
import type { AdminContext } from '../../admin-context/types.js';
import { isChargeLocked } from '../../ledger/helpers/ledger-lock.js';
import { ledgerRecordsGenerationFullMatchComparison } from '../../ledger/helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../ledger/helpers/misc-expenses-ledger.helper.js';
import { buildSecuritiesFairValueLedger } from '../../ledger/helpers/securities-fair-value-inputs.helper.js';
import {
  describeFairValueLedgerDrift,
  fairValueDates,
  fairValueYearOfDescription,
  type FairValueLedgerDrift,
  type SecurityMissingFairValuePrice,
} from '../../ledger/helpers/securities-fair-value-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../ledger/helpers/utils.helper.js';
import { isYearEndEstimate } from '../../ledger/helpers/year-end-estimate.helper.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';

/** GraphQL `SecuritiesFairValueChargeStatus` parent */
export type SecuritiesFairValueChargeStatusProto = FairValueLedgerDrift & {
  chargeId: string;
  /** Holdings left out of the charge for want of a 31/12 price */
  missingPrices: SecurityMissingFairValuePrice[];
  /** Why other holdings cannot be measured, and fair value tax categories that are not set */
  issues: string[];
  missingTaxCategories: SecuritiesTaxCategoryKey[];
  /** The charge is on or before the ledger lock: its ledger can no longer be regenerated */
  locked: boolean;
  /** The year has not ended: the charge is booked at the latest known prices and rates */
  estimate: boolean;
  /** Up to date, with every holding measured, after the year ended: nothing left to do on it */
  final: boolean;
};

/**
 * Whether a booked securities fair value charge still matches what generating it now would book:
 * its stored ledger against a fresh generation from the current holdings, executions and 31/12
 * prices, as ledger validation compares other charges. Says which securities differ, and lists the
 * holdings that still have no price, so the charge is not taken as final while any is missing.
 * Costly: it measures every holding.
 */
export async function assessSecuritiesFairValueCharge(
  injector: Injector,
  charge: IGetChargesByIdsResult,
  /**
   * The reported business's own admin context, loaded by its owner id: `annualFinancialCharges`
   * reads it for the requested business, `generateFinancialCharges` for the write target
   */
  ownerAdminContext: AdminContext,
  /** The year asked for; the year in the charge's description wins, as the generation reads it */
  requestedYear: number,
): Promise<SecuritiesFairValueChargeStatusProto> {
  const year = fairValueYearOfDescription(charge.user_description) ?? requestedYear;

  const [built, miscExpensesEntries, storedRecords, locked] = await Promise.all([
    buildSecuritiesFairValueLedger(injector, {
      ownerId: charge.owner_id,
      chargeId: charge.id,
      year,
      defaultLocalCurrency: ownerAdminContext.defaultLocalCurrency,
      taxCategories: ownerAdminContext.foreignSecurities.taxCategories,
    }),
    generateMiscExpensesLedger(charge, injector),
    injector.get(LedgerProvider).getLedgerRecordsByChargesIdLoader.load(charge.id),
    isChargeLocked(charge, injector, ownerAdminContext.ledgerLock),
  ]);

  for (const entry of miscExpensesEntries) {
    entry.ownerId = charge.owner_id;
  }
  const freshRecords = ledgerProtoToRecordsConverter([
    ...built.ledgerEntries,
    ...miscExpensesEntries,
  ]);
  const matching = ledgerRecordsGenerationFullMatchComparison(storedRecords, freshRecords);
  const drift = describeFairValueLedgerDrift({
    isFullyMatched: matching.isFullyMatched,
    storedDescriptions: storedRecords.map(record => record.description),
    freshDescriptions: freshRecords.map(record => record.description),
    unmatchedStoredDescriptions: matching.unmatchedStorageRecords.map(record => record.description),
    unmatchedFreshDescriptions: matching.unmatchedNewRecords.map(record => record.description),
  });

  const estimate = isYearEndEstimate(fairValueDates(year).measurementDate);
  const missingPriceErrors = new Set(built.missingPrices.map(missing => missing.error));
  const issues = [
    ...built.missingTaxCategories.map(
      key => `The "${securitiesTaxCategoryLabel(key)}" securities tax category is not set`,
    ),
    ...built.errors.filter(error => !missingPriceErrors.has(error)),
  ];

  return {
    chargeId: charge.id,
    ...drift,
    missingPrices: built.missingPrices,
    issues,
    missingTaxCategories: built.missingTaxCategories,
    locked,
    estimate,
    final: !estimate && drift.upToDate && built.missingPrices.length === 0 && issues.length === 0,
  };
}
