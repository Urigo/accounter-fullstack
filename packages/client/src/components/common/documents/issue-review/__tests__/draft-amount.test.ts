import { expect, it } from 'vitest';
import type { PreviewDocumentInput } from '../../../forms/issue-document/types/document.js';
import { draftAmount, hasVat, totalOf } from '../draft-amount.js';

const draft = (more: object): PreviewDocumentInput =>
  ({ type: 'PROFORMA', currency: 'USD', vatType: 'EXEMPT', ...more }) as PreviewDocumentInput;
const lines = (...income: [number, number][]) => ({
  income: income.map(([price, quantity]) => ({ price, quantity, vatType: 'EXEMPT' })),
});

it('is what the lines add up to, less the discount', () => {
  expect(draftAmount(draft(lines([100, 2], [50, 1]))).raw).toBe(250);
  expect(draftAmount(draft({})).raw).toBe(0);
  const discounted = (type: string) =>
    draftAmount(draft({ ...lines([200, 1]), discount: { type, amount: 10 } })).raw;
  expect(discounted('PERCENTAGE')).toBe(180);
  expect(discounted('SUM')).toBe(190);
});

it('is what was paid, for a receipt', () => {
  const payment = [{ price: 70 }, { price: 30 }];
  expect(draftAmount(draft({ type: 'RECEIPT', payment })).raw).toBe(100);
  expect(draftAmount(draft({ type: 'INVOICE_RECEIPT', payment, ...lines([90, 1]) })).raw).toBe(90);
});

it('totals the documents by currency', () => {
  expect(
    totalOf([
      draft(lines([100, 2], [50, 1])),
      draft({ currency: 'EUR', ...lines([10, 1]) }),
      draft({}),
    ]),
  ).toBe('$250 + €10');
});

it('says when VAT comes on top', () => {
  expect(hasVat(draft(lines([1, 1])))).toBe(false);
  expect(hasVat(draft({ vatType: 'DEFAULT' }))).toBe(true);
  expect(hasVat(draft({ vatType: 'MIXED', ...lines([1, 1]) }))).toBe(false);
  expect(hasVat(draft({ vatType: 'MIXED', income: [{ vatType: 'MIXED' }] }))).toBe(true);
  expect(hasVat(draft({ type: 'RECEIPT', vatType: 'DEFAULT' }))).toBe(false);
});
