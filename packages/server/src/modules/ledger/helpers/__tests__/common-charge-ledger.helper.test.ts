import { describe, expect, it } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import {
  DocumentsProvider,
  type DocumentAllocationStatus,
} from '../../../documents/providers/documents.provider.js';
import type { IGetDocumentsByChargeIdResult } from '../../../documents/types.js';
import { VatProvider } from '../../../vat/providers/vat.provider.js';
import { isZeroAmountDocument, ledgerEntryFromDocument } from '../common-charge-ledger.helper.js';

/* All IDs, amounts and dates below are made up. */

const OWNER_ID = 'owner-business';

function document(totalAmount: number | null): IGetDocumentsByChargeIdResult {
  return {
    id: 'document',
    charge_id: 'charge',
    serial_number: 'INV-1',
    type: 'INVOICE',
    date: '2025-03-12',
    debtor_id: OWNER_ID,
    creditor_id: 'business-supplier',
    currency_code: 'USD',
    total_amount: totalAmount,
    vat_amount: null,
  } as unknown as IGetDocumentsByChargeIdResult;
}

// both cases fail before any provider is reached
const injector = {} as Injector;
const charge = {} as IGetChargesByIdsResult;

describe('isZeroAmountDocument', () => {
  it('is true only for a total of exactly zero', () => {
    expect(isZeroAmountDocument({ total_amount: 0 })).toBe(true);
    expect(isZeroAmountDocument({ total_amount: -0 })).toBe(true);
    expect(isZeroAmountDocument({ total_amount: null })).toBe(false);
    expect(isZeroAmountDocument({ total_amount: 0.01 })).toBe(false);
    expect(isZeroAmountDocument({ total_amount: -5 })).toBe(false);
  });
});

describe('ledgerEntryFromDocument', () => {
  it('reports a document with no amount as missing its amount', async () => {
    await expect(
      ledgerEntryFromDocument(injector, document(null), charge, OWNER_ID, 'tax-category'),
    ).rejects.toThrow('Document serial "INV-1" is missing amount');
  });

  it('refuses a zero-amount document, which callers skip', async () => {
    await expect(
      ledgerEntryFromDocument(injector, document(0), charge, OWNER_ID, 'tax-category'),
    ).rejects.toThrow('Document serial "INV-1" has a zero amount');
  });

  describe('an invoice with VAT', () => {
    // 10,000 before VAT, at 18%
    const invoice = {
      ...document(11_800),
      currency_code: 'ILS',
      vat_amount: 1800,
    } as IGetDocumentsByChargeIdResult;

    /** Providers for the VAT and allocation checks, with the allocation status given */
    function injectorWithStatus(status: DocumentAllocationStatus): Injector {
      const providers = new Map<unknown, unknown>([
        [
          AdminContextProvider,
          {
            getVerifiedAdminContext: async () => ({
              defaultLocalCurrency: 'ILS',
              authorities: {
                inputVatTaxCategoryId: 'input-vat',
                outputVatTaxCategoryId: 'output-vat',
                propertyOutputVatTaxCategoryId: 'property-output-vat',
              },
            }),
          },
        ],
        [VatProvider, { getVatValueByDateLoader: { load: async () => 0.18 } }],
        [DocumentsProvider, { getAllocationStatusByDocumentIdLoader: { load: async () => status } }],
      ]);
      return { get: (token: unknown) => providers.get(token) } as Injector;
    }

    it('fails when it lacks the allocation number it needs', async () => {
      await expect(
        ledgerEntryFromDocument(
          injectorWithStatus('MISSING'),
          invoice,
          charge,
          OWNER_ID,
          'tax-category',
        ),
      ).rejects.toThrow('Allocation number missing for document [INV-1]');
    });

    it('fails when no rate tells whether it needs one', async () => {
      await expect(
        ledgerEntryFromDocument(
          injectorWithStatus('NO_RATE'),
          { ...invoice, currency_code: 'SEK' } as IGetDocumentsByChargeIdResult,
          charge,
          OWNER_ID,
          'tax-category',
        ),
      ).rejects.toThrow('No SEK exchange rate is stored on or before 2025-03-12');
    });
  });
});
