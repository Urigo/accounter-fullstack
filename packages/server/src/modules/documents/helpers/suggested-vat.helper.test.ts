import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { DocumentType } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { VatProvider } from '../../vat/providers/vat.provider.js';
import type { IGetAllDocumentsResult } from '../types.js';
import { getSuggestedVatAmount, vatIncludedInAmount } from './suggested-vat.helper.js';

const OWNER = 'owner';
const LOCAL = 'local';
const FOREIGN = 'foreign';
const EXEMPT = 'exempt';

const businesses: Record<string, { country: string; exempt_dealer: boolean }> = {
  [OWNER]: { country: 'ISR', exempt_dealer: false },
  [LOCAL]: { country: 'ISR', exempt_dealer: false },
  [FOREIGN]: { country: 'USA', exempt_dealer: false },
  [EXEMPT]: { country: 'ISR', exempt_dealer: true },
};

function makeInjector(vatRate: number | null = 0.18): Injector {
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ locality: 'ISR' }) }],
    [BusinessesProvider, { getBusinessByIdLoader: { load: async (id: string) => businesses[id] } }],
    [VatProvider, { getVatValueByDateLoader: { load: async () => vatRate } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

function suggest(fields: Partial<IGetAllDocumentsResult> = {}, vatRate?: number | null) {
  return getSuggestedVatAmount(
    {
      id: 'doc-1',
      type: DocumentType.Invoice,
      owner_id: OWNER,
      creditor_id: LOCAL,
      debtor_id: OWNER,
      total_amount: 118,
      vat_amount: null,
      no_vat_amount: null,
      date: '2026-01-15',
      ...fields,
    } as IGetAllDocumentsResult,
    makeInjector(vatRate),
  );
}

describe('vatIncludedInAmount', () => {
  it('is amount / 1.18 * 0.18, rounded to 2 decimals', () => {
    expect(vatIncludedInAmount(118, 0.18)).toBe(18);
    expect(vatIncludedInAmount(100, 0.18)).toBe(15.25);
    expect(vatIncludedInAmount(-118, 0.18)).toBe(-18);
  });
});

describe('getSuggestedVatAmount', () => {
  it('suggests the VAT included in the amount of a local business invoice', async () => {
    expect(await suggest()).toBe(18);
  });

  it('suggests it for an invoice-receipt and for an income document', async () => {
    expect(await suggest({ type: DocumentType.InvoiceReceipt })).toBe(18);
    expect(await suggest({ creditor_id: OWNER, debtor_id: LOCAL })).toBe(18);
  });

  it('uses the rate of the document date', async () => {
    expect(await suggest({ total_amount: 117 }, 0.17)).toBe(17);
  });

  it('leaves the no-VAT part of the amount out', async () => {
    expect(await suggest({ total_amount: 128, no_vat_amount: '10' })).toBe(18);
  });

  it('suggests nothing when VAT is already stored, zero included', async () => {
    expect(await suggest({ vat_amount: 0 })).toBeNull();
    expect(await suggest({ vat_amount: 5 })).toBeNull();
  });

  it('suggests nothing for a receipt or a proforma', async () => {
    expect(await suggest({ type: DocumentType.Receipt })).toBeNull();
    expect(await suggest({ type: DocumentType.Proforma })).toBeNull();
  });

  it('suggests nothing for a foreign counterparty', async () => {
    expect(await suggest({ creditor_id: FOREIGN })).toBeNull();
  });

  it('suggests nothing when an exempt dealer issued the invoice', async () => {
    expect(await suggest({ creditor_id: EXEMPT })).toBeNull();
    // an invoice issued to an exempt dealer still carries VAT
    expect(await suggest({ creditor_id: OWNER, debtor_id: EXEMPT })).toBe(18);
  });

  it('suggests nothing without a counterparty, an amount, a date or a rate', async () => {
    expect(await suggest({ creditor_id: null })).toBeNull();
    expect(await suggest({ creditor_id: LOCAL, debtor_id: FOREIGN })).toBeNull();
    expect(await suggest({ total_amount: null })).toBeNull();
    expect(await suggest({ date: null })).toBeNull();
    expect(await suggest({}, null)).toBeNull();
  });
});
