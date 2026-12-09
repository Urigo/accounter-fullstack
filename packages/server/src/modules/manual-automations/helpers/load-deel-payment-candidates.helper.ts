import type { Injector } from 'graphql-modules';
import { timelessDateToTenantInstant } from '../../../shared/helpers/tenant-timezone.js';
import {
  addDaysToTimelessDate,
  maxTimelessDate,
  minTimelessDate,
  timelessDateToUtcDate,
} from '../../../shared/helpers/timeless-date.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { getDeelBusinessId } from '../../deel/helpers/deel.helper.js';
import { DeelInvoicesProvider } from '../../deel/providers/deel-invoices.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { FinancialAccountsProvider } from '../../financial-accounts/providers/financial-accounts.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { suggestTransactionBusinessId } from '../../transactions/resolvers/transaction-suggestions.resolver.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import {
  buildDeelReceiptCandidate,
  DEEL_PAYMENT_MATCH_WINDOW,
  getDeelPaymentMatchRanges,
  isDeelPaymentMatch,
  toDeelTransferCandidate,
  type DeelPaymentMatchWindow,
  type DeelReceiptCandidate,
  type DeelTransferCandidate,
} from './merge-deel-payments.helper.js';

export type DeelPaymentMergeCandidates = {
  receipts: DeelReceiptCandidate[];
  transfers: DeelTransferCandidate[];
  /** Every transaction of the transfer charges, to describe them once they are merged away */
  transferTransactions: IGetTransactionsByChargeIdsResult[];
};

function isLoaded<T>(value: T | Error | null | undefined): value is T {
  return value != null && !(value instanceof Error);
}

/**
 * The owner's Deel receipt charges that have no transactions yet, and the bank transfers to Deel
 * that could have paid them (see `loadDeelTransferCandidates`).
 */
export async function loadDeelPaymentMergeCandidates(
  injector: Injector,
  ownerId: string,
  window: DeelPaymentMatchWindow = DEEL_PAYMENT_MATCH_WINDOW,
): Promise<DeelPaymentMergeCandidates> {
  // The business that represents Deel in this tenant's books (see `getDeelBusinessId`)
  const deelBusinessId = await getDeelBusinessId(injector);
  const receipts = await loadDeelReceiptCandidates(injector, ownerId, deelBusinessId);
  if (receipts.length === 0) {
    return { receipts, transfers: [], transferTransactions: [] };
  }
  return {
    receipts,
    ...(await loadDeelTransferCandidates(injector, ownerId, deelBusinessId, receipts, window)),
  };
}

/**
 * The charges the Deel sync filed receipts in (one per Deel payment) that have no transactions,
 * each described by the Deel invoice records of its documents.
 */
async function loadDeelReceiptCandidates(
  injector: Injector,
  ownerId: string,
  deelBusinessId: string,
): Promise<DeelReceiptCandidate[]> {
  const receiptChargeMap = await injector.get(DeelInvoicesProvider).getReceiptToCharge();
  const receiptChargeIds = [...new Set(receiptChargeMap.values())];
  if (receiptChargeIds.length === 0) {
    return [];
  }

  const [charges, chargesTransactions] = await Promise.all([
    injector.get(ChargesProvider).getChargeByIdLoader.loadMany(receiptChargeIds),
    injector.get(TransactionsProvider).transactionsByChargeIDLoader.loadMany(receiptChargeIds),
  ]);
  const unpaidChargeIds = receiptChargeIds.filter((_, index) => {
    const charge = charges[index];
    const transactions = chargesTransactions[index];
    return (
      isLoaded(charge) &&
      charge.owner_id === ownerId &&
      isLoaded(transactions) &&
      transactions.length === 0
    );
  });
  if (unpaidChargeIds.length === 0) {
    return [];
  }

  const chargesDocuments = await injector
    .get(DocumentsProvider)
    .getDocumentsByChargeIdLoader.loadMany(unpaidChargeIds);
  const documentDates = chargesDocuments.flatMap(documents =>
    isLoaded(documents) ? documents.map(document => document.date) : [],
  );
  const firstDate = minTimelessDate(...documentDates);
  const lastDate = maxTimelessDate(...documentDates);
  if (!firstDate || !lastDate) {
    return [];
  }

  // A Deel invoice document is dated the tenant's calendar day its invoice was issued on, and one
  // recorded before that was so the UTC day (see `getDeelInvoicesIssuedOn`). So the records of these
  // documents were all issued within these days, in either sense. They are matched to their
  // documents by `document_id`, so a wider range only adds records that are left out.
  const afterLastDate = addDaysToTimelessDate(lastDate, 1);
  const from = Math.min(
    timelessDateToTenantInstant(firstDate).getTime(),
    timelessDateToUtcDate(firstDate).getTime(),
  );
  const to = Math.max(
    timelessDateToTenantInstant(afterLastDate).getTime(),
    timelessDateToUtcDate(afterLastDate).getTime(),
  );
  const records = await injector
    .get(DeelInvoicesProvider)
    .getInvoicesByIssueDates(new Date(from), new Date(to - 1));
  const recordByDocumentId = new Map<string, (typeof records)[number]>();
  for (const record of records) {
    if (record.document_id && record.owner_id === ownerId) {
      recordByDocumentId.set(record.document_id, record);
    }
  }

  return unpaidChargeIds.flatMap((chargeId, index) => {
    const documents = chargesDocuments[index];
    if (!isLoaded(documents)) {
      return [];
    }
    const chargeRecords = documents.flatMap(document => {
      const record = recordByDocumentId.get(document.id);
      return record ? [record] : [];
    });
    const receipt = buildDeelReceiptCandidate(chargeId, documents, chargeRecords, deelBusinessId);
    return receipt ? [receipt] : [];
  });
}

/**
 * Bank transfers that could have paid one of the receipts: charges with no documents whose one
 * transaction, besides fees, is an outgoing transaction of a bank account, matching a receipt (see
 * `isDeelPaymentMatch`), whose counterparty is the tenant's Deel business. A transaction without a
 * counterparty counts when the transaction suggestions would give it that business, by the phrases
 * of its suggestion data.
 */
async function loadDeelTransferCandidates(
  injector: Injector,
  ownerId: string,
  deelBusinessId: string,
  receipts: readonly DeelReceiptCandidate[],
  window: DeelPaymentMatchWindow,
): Promise<Omit<DeelPaymentMergeCandidates, 'receipts'>> {
  // One query per run of overlapping windows, so an old receipt that is still unpaid does not pull
  // in every transaction since
  const transactionsProvider = injector.get(TransactionsProvider);
  const transactions = (
    await Promise.all(
      getDeelPaymentMatchRanges(receipts, window).map(({ from, to }) =>
        transactionsProvider.getTransactionsByFilters({
          ownerIDs: [ownerId],
          fromEventDate: from,
          toEventDate: to,
        }),
      ),
    )
  ).flat();

  // Cheap checks first: only a transaction that could pay one of the receipts is looked into
  const possibleTransfers = transactions.flatMap(transaction => {
    if (transaction.is_fee) {
      return [];
    }
    const transfer = toDeelTransferCandidate(transaction);
    return transfer && receipts.some(receipt => isDeelPaymentMatch(receipt, transfer, window))
      ? [{ transaction, transfer }]
      : [];
  });
  if (possibleTransfers.length === 0) {
    return { transfers: [], transferTransactions: [] };
  }

  const chargeIds = [...new Set(possibleTransfers.map(({ transfer }) => transfer.chargeId))];
  const accountIds = [
    ...new Set(possibleTransfers.map(({ transaction }) => transaction.account_id)),
  ];
  const [chargesTransactions, chargesDocuments, accounts] = await Promise.all([
    transactionsProvider.transactionsByChargeIDLoader.loadMany(chargeIds),
    injector.get(DocumentsProvider).getDocumentsByChargeIdLoader.loadMany(chargeIds),
    injector
      .get(FinancialAccountsProvider)
      .getFinancialAccountByAccountIDLoader.loadMany(accountIds),
  ]);
  const transactionsByChargeId = new Map(
    chargeIds.map((chargeId, index) => {
      const chargeTransactions = chargesTransactions[index];
      return [chargeId, isLoaded(chargeTransactions) ? chargeTransactions : null];
    }),
  );
  const documentCountByChargeId = new Map(
    chargeIds.map((chargeId, index) => {
      const documents = chargesDocuments[index];
      return [chargeId, isLoaded(documents) ? documents.length : null];
    }),
  );
  const accountTypeById = new Map(
    accountIds.map((accountId, index) => {
      const account = accounts[index];
      return [accountId, isLoaded(account) ? account.type : null];
    }),
  );

  const bankTransfers = possibleTransfers.filter(({ transaction, transfer }) => {
    const mainTransactions =
      transactionsByChargeId.get(transfer.chargeId)?.filter(({ is_fee }) => !is_fee) ?? [];
    return (
      mainTransactions.length === 1 &&
      mainTransactions[0].id === transaction.id &&
      documentCountByChargeId.get(transfer.chargeId) === 0 &&
      accountTypeById.get(transaction.account_id) === 'BANK_ACCOUNT'
    );
  });
  const isToDeel = await Promise.all(
    bankTransfers.map(({ transaction }) =>
      isDeelCounterparty(injector, transaction, deelBusinessId),
    ),
  );
  const deelTransfers = bankTransfers.filter((_, index) => isToDeel[index]);

  return {
    transfers: deelTransfers.map(({ transfer }) => transfer),
    transferTransactions: deelTransfers.flatMap(
      ({ transfer }) => transactionsByChargeId.get(transfer.chargeId) ?? [],
    ),
  };
}

/**
 * Whether the transaction's counterparty is the tenant's Deel business, or, when it has none,
 * whether the transaction suggestions would make it that business.
 */
async function isDeelCounterparty(
  injector: Injector,
  transaction: Pick<IGetTransactionsByChargeIdsResult, 'id' | 'business_id'>,
  deelBusinessId: string,
): Promise<boolean> {
  if (transaction.business_id) {
    return transaction.business_id === deelBusinessId;
  }
  try {
    return (await suggestTransactionBusinessId(injector, transaction.id)) === deelBusinessId;
  } catch (error) {
    // the suggestions throw when a bank business they need is not set; then it is not a match
    console.error(`Failed to suggest a counterparty for transaction ID=${transaction.id}:`, error);
    return false;
  }
}
