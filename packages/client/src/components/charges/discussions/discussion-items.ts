import {
  ChargeExpansionFieldsFragmentDoc,
  ChargeTableTransactionsFieldsFragmentDoc,
  TableDocumentsFieldsFragmentDoc,
  TableDocumentsRowFieldsFragmentDoc,
  TransactionForTransactionsTableFieldsFragmentDoc,
  type ChargeExpansionFieldsFragment,
} from '../../../gql/graphql.js';
import { getFragmentData, isFragmentReady } from '../../../gql/index.js';
import type { DiscussionItemInput } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import { CHARGE_ITEM_LABEL, documentItemLabel, transactionItemLabel } from './discussion-view.js';

/** One thing a discussion can be started on: the charge, or one of its documents or transactions. */
export type DiscussionItemOption = {
  /** Unique among the options; the value of the picker. */
  key: string;
  /** What the picker shows, named as the discussions name their items. */
  label: string;
  /** What `startDiscussion` takes: exactly one field. */
  item: DiscussionItemInput;
};

export const CHARGE_ITEM_KEY = 'charge';

/** The key of a document among the options of a charge's discussions. */
export const documentItemKey = (documentId: string): string => `document:${documentId}`;

/** The key of a transaction among the options of a charge's discussions. */
export const transactionItemKey = (transactionId: string): string => `transaction:${transactionId}`;

/**
 * The key of the item a discussion is on, as the options of the charge name it. Null for a
 * discussion whose document is gone: it moved up to the charge, and names its item by a label.
 */
export function discussionItemKeyOf(discussion: {
  onCharge?: { id: string } | null;
  onDocument?: { id: string } | null;
  onTransaction?: { id: string } | null;
}): string | null {
  if (discussion.onDocument) {
    return documentItemKey(discussion.onDocument.id);
  }
  if (discussion.onTransaction) {
    return transactionItemKey(discussion.onTransaction.id);
  }
  return discussion.onCharge ? CHARGE_ITEM_KEY : null;
}

/** The options for a charge that has not brought its documents and transactions yet. */
export function chargeOnlyItems(chargeId: string): DiscussionItemOption[] {
  return [{ key: CHARGE_ITEM_KEY, label: CHARGE_ITEM_LABEL, item: { chargeId } }];
}

/**
 * The items of a charge a discussion can be started on: the charge first, then the documents and
 * the transactions the charge's details already hold. A part that has not arrived yet (the details
 * stream in) adds nothing until it does.
 */
export function discussionItemsOf(
  charge: ChargeExpansionFieldsFragment | undefined,
): DiscussionItemOption[] {
  if (!charge) {
    return [];
  }
  const options = chargeOnlyItems(charge.id);

  if (isFragmentReady(ChargeExpansionFieldsFragmentDoc, TableDocumentsFieldsFragmentDoc, charge)) {
    const documents = getFragmentData(TableDocumentsFieldsFragmentDoc, charge)?.additionalDocuments;
    for (const documentData of documents ?? []) {
      const document = getFragmentData(TableDocumentsRowFieldsFragmentDoc, documentData);
      options.push({
        key: documentItemKey(document.id),
        label:
          documentItemLabel({
            documentType: document.documentType,
            serialNumber: 'serialNumber' in document ? document.serialNumber : null,
            date: 'date' in document ? document.date : null,
          }) || t('Document'),
        item: { documentId: document.id },
      });
    }
  }

  if (
    isFragmentReady(
      ChargeExpansionFieldsFragmentDoc,
      ChargeTableTransactionsFieldsFragmentDoc,
      charge,
    )
  ) {
    const transactions = getFragmentData(
      ChargeTableTransactionsFieldsFragmentDoc,
      charge,
    )?.transactions;
    for (const transactionData of transactions ?? []) {
      const transaction = getFragmentData(
        TransactionForTransactionsTableFieldsFragmentDoc,
        transactionData,
      );
      options.push({
        key: transactionItemKey(transaction.id),
        label: transactionItemLabel({
          eventDate: transaction.eventDate,
          amountFormatted: transaction.amount.formatted,
          sourceDescription: transaction.sourceDescription,
        }),
        item: { transactionId: transaction.id },
      });
    }
  }

  return options;
}
