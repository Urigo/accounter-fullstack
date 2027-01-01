import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import type { RawVatReportRecord } from '../../helpers/vat-report.helper.js';
import { reportsResolvers } from '../reports.resolver.js';
import { vatReportRecordMapper } from '../reports/vat-report.resolver.js';

type AnyResolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;
const idResolver = vatReportRecordMapper.id as unknown as AnyResolver;
const chargeResolver = vatReportRecordMapper.charge as unknown as AnyResolver;
const imageResolver = (reportsResolvers.VatReportRecord as { image: AnyResolver }).image;

function record(overrides: Partial<RawVatReportRecord> = {}): RawVatReportRecord {
  return {
    businessId: 'business-1',
    chargeAccountantStatus: 'PENDING' as RawVatReportRecord['chargeAccountantStatus'],
    chargeDate: '2024-01-10' as RawVatReportRecord['chargeDate'],
    chargeId: 'charge-1',
    currencyCode: 'ILS' as RawVatReportRecord['currencyCode'],
    documentAmount: '117',
    documentId: 'document-1',
    documentDate: '2024-01-10' as RawVatReportRecord['documentDate'],
    documentSerial: '1001',
    documentUrl: null,
    isExpense: false,
    isProperty: false,
    foreignVat: null,
    localVat: 17,
    ...overrides,
  };
}

function contextWith(load: (id: string) => Promise<unknown>) {
  const provider = { getChargeByIdLoader: { load: vi.fn(load) } };
  const injector = {
    get: (token: unknown) => {
      if (token === ChargesProvider) {
        return provider;
      }
      throw new Error('unexpected provider');
    },
  } as unknown as Injector;
  return { context: { injector }, load: provider.getChargeByIdLoader.load };
}

describe('VatReportRecord', () => {
  describe('id', () => {
    it('names the document and its side of the report', () => {
      expect(idResolver(record(), {}, {}, {})).toBe('document-1:income');
      expect(idResolver(record({ isExpense: true }), {}, {}, {})).toBe('document-1:expense');
    });

    it('is the same for the same document on another report', () => {
      expect(idResolver(record({ chargeDate: '2024-02-01' as never }), {}, {}, {})).toBe(
        idResolver(record(), {}, {}, {}),
      );
    });
  });

  describe('image', () => {
    it('is an encrypted address, also when it was recorded without', () => {
      const documentUrl = 'http://res.cloudinary.com/demo/image/upload/v1/abc.jpg';
      expect(imageResolver(record({ documentUrl }), {}, {}, {})).toBe(
        'https://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
      );
      expect(imageResolver(record(), {}, {}, {})).toBeNull();
    });
  });

  describe('charge', () => {
    it("loads the record's charge through the charges loader", async () => {
      const charge = { id: 'charge-1', owner_id: 'owner' };
      const { context, load } = contextWith(async () => charge);
      await expect(chargeResolver(record(), {}, context, {})).resolves.toBe(charge);
      expect(load).toHaveBeenCalledWith('charge-1');
    });

    it('fails when the charge is gone', async () => {
      const { context } = contextWith(async () => undefined);
      await expect(chargeResolver(record(), {}, context, {})).rejects.toThrow(
        'Charge ID="charge-1" not found',
      );
    });
  });
});
