import {
  DocumentDiscountType,
  DocumentType,
  DocumentVatType,
} from '../../../../gql/schema-types.js';
import { sumByCurrency, type CurrencyAmount } from '../../../contracts/contracts-model.js';
import { wholeAmount } from '../../../contracts/contracts-totals.js';
import type { PreviewDocumentInput } from '../../forms/issue-document/types/document.js';

/**
 * What a document is for, as the server reckons it: its lines before VAT, less the discount, or the
 * payments of a receipt.
 */
export function draftAmount({
  type,
  currency,
  income,
  payment,
  discount,
}: Pick<
  PreviewDocumentInput,
  'type' | 'currency' | 'income' | 'payment' | 'discount'
>): CurrencyAmount {
  if (type === DocumentType.Receipt) {
    return { currency, raw: (payment ?? []).reduce((sum, { price }) => sum + price, 0) };
  }
  const lines = (income ?? []).reduce((sum, { price, quantity }) => sum + price * quantity, 0);
  if (!discount) {
    return { currency, raw: lines };
  }
  return {
    currency,
    raw:
      discount.type === DocumentDiscountType.Percentage
        ? lines * (1 - discount.amount / 100)
        : lines - discount.amount,
  };
}

/** Whether Green Invoice adds VAT to what {@link draftAmount} says. */
export const hasVat = ({
  type,
  vatType,
  income,
}: Pick<PreviewDocumentInput, 'type' | 'vatType' | 'income'>): boolean =>
  type !== DocumentType.Receipt &&
  (vatType === DocumentVatType.Default ||
    (vatType === DocumentVatType.Mixed &&
      (income ?? []).some(line => line.vatType !== DocumentVatType.Exempt)));

/** What the documents bill together, before VAT: an amount for each currency. */
export const totalOf = (drafts: readonly PreviewDocumentInput[]): string =>
  sumByCurrency(drafts.map(draftAmount)).map(wholeAmount).join(' + ');
