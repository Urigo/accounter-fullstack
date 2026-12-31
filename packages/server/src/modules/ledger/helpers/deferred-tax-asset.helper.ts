import type { TaxBasketKey } from '../../reports/helpers/tax.helper.js';

/**
 * The reference a deferred tax record carries for the basket whose loss it stands for. The
 * opening asset is read by it, so a carried loss lowers the tax of its own basket only. A record
 * with no such reference is the `ALL` asset: booked in a year with one rate, or before baskets
 * were kept apart.
 */
export const DEFERRED_TAX_BASKET_REFERENCES = {
  PREFERRED_RATE: 'deferred-tax:preferred-rate',
  REGULAR_RATE: 'deferred-tax:regular-rate',
  CAPITAL: 'deferred-tax:capital-loss',
} as const satisfies Partial<Record<TaxBasketKey, string>>;

const DEFERRED_TAX_BASKET_BY_REFERENCE = new Map<string, TaxBasketKey>(
  Object.entries(DEFERRED_TAX_BASKET_REFERENCES).map(([basket, reference]) => [
    reference,
    basket as TaxBasketKey,
  ]),
);

export const deferredTaxBasketOf = (reference: string | null | undefined): TaxBasketKey =>
  (reference && DEFERRED_TAX_BASKET_BY_REFERENCE.get(reference)) || 'ALL';

type LedgerRecordSides = {
  debit_entity1: string | null;
  debit_local_amount1: string | null;
  debit_entity2: string | null;
  debit_local_amount2: string | null;
  credit_entity1: string | null;
  credit_local_amount1: string | null;
  credit_entity2: string | null;
  credit_local_amount2: string | null;
};

/** What the records net to on an entity in local currency, debits positive */
export function sumEntityDebitBalance(records: readonly LedgerRecordSides[], entityId: string) {
  let balance = 0;
  for (const record of records) {
    if (record.debit_entity1 === entityId) balance += Number(record.debit_local_amount1 ?? 0);
    if (record.debit_entity2 === entityId) balance += Number(record.debit_local_amount2 ?? 0);
    if (record.credit_entity1 === entityId) balance -= Number(record.credit_local_amount1 ?? 0);
    if (record.credit_entity2 === entityId) balance -= Number(record.credit_local_amount2 ?? 0);
  }
  // to the cent, so that a fully used asset nets to zero rather than to floating-point residue
  return Math.round(balance * 100) / 100;
}
