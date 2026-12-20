import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { ledgerGenerationByCharge } from '../../ledger/helpers/ledger-by-charge-type.helper.js';
import { chargeSpansLedgerLock, isChargeLocked } from '../../ledger/helpers/ledger-lock.js';
import { ledgerRecordsGenerationFullMatchComparison } from '../../ledger/helpers/ledgrer-storage.helper.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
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

/**
 * The charge's stored ledger against a fresh generation (`Charge.metadata.invalidLedger`): VALID
 * when they match (or the charge is locked, or empty), DIFF when the generation succeeds but
 * differs, INVALID when it fails or does not balance. Costly: it generates the ledger.
 */
export async function getChargeLedgerValidationStatus(
  DbCharge: IGetChargesByIdsResult,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<'VALID' | 'INVALID' | 'DIFF'> {
  const { injector } = context;

  try {
    const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    if (await isChargeLocked(DbCharge, injector, ledgerLock)) {
      // A charge spanning the lock has open-period entries the lock does not protect; keep it
      // flagged (DIFF) instead of treating it as fully locked and VALID.
      if (await chargeSpansLedgerLock(DbCharge, injector, ledgerLock)) {
        return 'DIFF';
      }
      return 'VALID';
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
      return 'VALID';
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

    if (
      !generated ||
      'message' in generated ||
      generated.balance?.isBalanced === false ||
      generated.errors?.length > 0
    ) {
      return 'INVALID';
    }

    const fullMatching = ledgerRecordsGenerationFullMatchComparison(
      currentRecord,
      generated.records,
    );

    return fullMatching.isFullyMatched ? 'VALID' : 'DIFF';
  } catch (err) {
    console.error(err);
    return 'INVALID';
  }
}
