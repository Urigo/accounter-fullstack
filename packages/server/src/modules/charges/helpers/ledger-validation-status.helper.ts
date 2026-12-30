import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { getChargeLedgerContext } from '../../ledger/helpers/charge-business.helper.js';
import { ledgerGenerationByCharge } from '../../ledger/helpers/ledger-by-charge-type.helper.js';
import { ledgerRecordsGenerationFullMatchComparison } from '../../ledger/helpers/ledgrer-storage.helper.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../ledger/types.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import type { IGetChargesByIdsResult } from '../types.js';
import { getChargeType } from './charge-type.js';
import { isEnrichedFilteredCharge } from './common.helper.js';

/**
 * Whether a charge holds no transactions, documents, ledger records or misc
 * expenses. Counts only: enriched rows (from `getChargesByFilters`) carry the
 * aggregates, and otherwise the per-charge loaders are read for their length
 * alone — the meta helpers would additionally re-derive amounts, dates and
 * validation flags this check has no use for.
 */
async function isChargeEmptyForLedger(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<boolean> {
  const isEnriched = isEnrichedFilteredCharge(charge);

  const [transactionsCount, documentsCount, ledgerCount, miscExpensesCount] = await Promise.all([
    isEnriched
      ? Number(charge.transactions_count ?? 0)
      : injector
          .get(TransactionsProvider)
          .transactionsByChargeIDLoader.load(charge.id)
          .then(transactions => transactions.length),
    isEnriched
      ? Number(charge.documents_count ?? 0)
      : injector
          .get(DocumentsProvider)
          .getDocumentsByChargeIdLoader.load(charge.id)
          .then(documents => documents.length),
    isEnriched
      ? Number(charge.ledger_count ?? 0)
      : injector
          .get(LedgerProvider)
          .getLedgerRecordsByChargesIdLoader.load(charge.id)
          .then(records => records.length),
    injector
      .get(MiscExpensesProvider)
      .getExpensesByChargeIdLoader.load(charge.id)
      .then(expenses => expenses.length),
  ]);

  return (
    transactionsCount === 0 && documentsCount === 0 && ledgerCount === 0 && miscExpensesCount === 0
  );
}

export type ChargeLedgerValidation = {
  status: 'VALID' | 'INVALID' | 'DIFF' | 'NOT_CHECKED';
  /** the stored records the generation does not produce, and the generated ones not stored (DIFF) */
  differences?: {
    storedRecordsCount: number;
    unmatchedStoredRecords: IGetLedgerRecordsByChargesIdsResult[];
    unmatchedGeneratedRecords: IGetLedgerRecordsByChargesIdsResult[];
  };
  /**
   * Why the status is INVALID, as the generation reported it. Not text for a user as it is: a
   * `message` can carry an error of the code or the database (see `ledgerFailureReasons`).
   */
  failure?:
    | { kind: 'message'; message: string }
    | { kind: 'errors'; errors: string[] }
    | { kind: 'unbalanced' }
    | { kind: 'unexpected' };
};

/**
 * The charge's stored ledger against a fresh generation (`Charge.metadata.invalidLedger`): VALID
 * when they match (or the charge is empty), DIFF when the generation succeeds but differs, INVALID
 * when it fails or does not balance, NOT_CHECKED when the charge is of another business than the
 * one the request works in. Costly: it generates the ledger.
 */
export async function getChargeLedgerValidationStatus(
  DbCharge: IGetChargesByIdsResult,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<ChargeLedgerValidation['status']> {
  return (await getChargeLedgerValidation(DbCharge, context, info)).status;
}

/** `getChargeLedgerValidationStatus`, with the records that differ when the status is DIFF. */
export async function getChargeLedgerValidation(
  DbCharge: IGetChargesByIdsResult,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<ChargeLedgerValidation> {
  const { injector } = context;

  try {
    const { canGenerate } = await getChargeLedgerContext(DbCharge, injector);
    if (!canGenerate) {
      return { status: 'NOT_CHECKED' };
    }

    // An empty common-type charge (no transactions, documents, ledger
    // records or misc expenses) generates an empty, error-free ledger that
    // trivially matches the empty stored ledger — skip the expensive
    // generation. Scoped to common-type charges: specialized types may
    // legitimately report errors on missing data.
    const chargeType = await getChargeType(DbCharge, injector);
    if (
      (chargeType === ChargeTypeEnum.Common ||
        chargeType === ChargeTypeEnum.CreditcardBankCharge) &&
      (await isChargeEmptyForLedger(DbCharge, injector))
    ) {
      return { status: 'VALID' };
    }

    const generatedLedgerPromise = ledgerGenerationByCharge(
      DbCharge,
      { insertLedgerRecordsIfNotExists: false },
      context,
      info,
    );

    const currentRecordPromise = injector
      .get(LedgerProvider)
      .getLedgerRecordsByChargesIdLoader.load(DbCharge.id);

    const [currentRecord, generated] = await Promise.all([
      currentRecordPromise,
      generatedLedgerPromise,
    ]);

    if (!generated) {
      return { status: 'INVALID', failure: { kind: 'unexpected' } };
    }
    if ('message' in generated) {
      return { status: 'INVALID', failure: { kind: 'message', message: generated.message } };
    }
    if (generated.errors?.length > 0) {
      return { status: 'INVALID', failure: { kind: 'errors', errors: [...generated.errors] } };
    }
    if (generated.balance?.isBalanced === false) {
      return { status: 'INVALID', failure: { kind: 'unbalanced' } };
    }

    const fullMatching = ledgerRecordsGenerationFullMatchComparison(
      currentRecord,
      generated.records,
    );

    if (fullMatching.isFullyMatched) {
      return { status: 'VALID' };
    }
    return {
      status: 'DIFF',
      differences: {
        storedRecordsCount: currentRecord.length,
        unmatchedStoredRecords: fullMatching.unmatchedStorageRecords,
        unmatchedGeneratedRecords: fullMatching.unmatchedNewRecords,
      },
    };
  } catch (err) {
    console.error(err);
    return { status: 'INVALID', failure: { kind: 'unexpected' } };
  }
}
