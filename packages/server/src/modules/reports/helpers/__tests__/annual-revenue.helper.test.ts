import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import {
  groupRevenueByClient,
  groupRevenueByCountry,
  isAttributedRevenueRecord,
  partitionRevenueRecords,
  sumRevenueDefaultForeign,
  sumRevenueLocal,
  type AnnualRevenueRecord,
} from '../annual-revenue.helper.js';

let counter = 0;
function record(overrides: Partial<AnnualRevenueRecord> = {}): AnnualRevenueRecord {
  counter += 1;
  return {
    id: `record-${counter}`,
    chargeId: `charge-${counter}`,
    businessId: 'client-a',
    country: 'ISR',
    amountLocal: 100,
    amountOriginal: 100,
    currency: Currency.Ils,
    date: '2025-01-15',
    description: null,
    reference: null,
    ...overrides,
  };
}

describe('annual revenue helper', () => {
  describe('partitionRevenueRecords', () => {
    it('separates records with a customer and country from the rest', () => {
      const withCustomer = record();
      const noBusiness = record({ businessId: null, country: null });
      const noCountry = record({ country: null });

      const { attributed, unattributed } = partitionRevenueRecords([
        withCustomer,
        noBusiness,
        noCountry,
      ]);

      expect(attributed).toEqual([withCustomer]);
      expect(unattributed).toEqual([noBusiness, noCountry]);
    });

    it('is a type guard on attribution', () => {
      expect(isAttributedRevenueRecord(record())).toBe(true);
      expect(isAttributedRevenueRecord(record({ businessId: null, country: null }))).toBe(false);
    });
  });

  describe('groupRevenueByClient', () => {
    it('sums amounts per customer, keeping records and first-appearance order', () => {
      const a1 = record({ businessId: 'a', country: 'ISR', amountLocal: 100, amountDefaultForeign: 30 });
      const b1 = record({ businessId: 'b', country: 'USA', amountLocal: 50, amountDefaultForeign: 14 });
      const a2 = record({ businessId: 'a', country: 'ISR', amountLocal: -20, amountDefaultForeign: -6 });

      const clients = groupRevenueByClient([a1, b1, a2]);

      expect(clients).toEqual([
        { businessId: 'a', country: 'ISR', amountLocal: 80, amountDefaultForeign: 24, records: [a1, a2] },
        { businessId: 'b', country: 'USA', amountLocal: 50, amountDefaultForeign: 14, records: [b1] },
      ]);
    });

    it('counts a missing default foreign amount as 0 and skips unattributed records', () => {
      const clients = groupRevenueByClient([
        record({ businessId: 'a', amountLocal: 10 }),
        record({ businessId: null, country: null, amountLocal: 999 }),
      ]);

      expect(clients).toHaveLength(1);
      expect(clients[0].amountLocal).toBe(10);
      expect(clients[0].amountDefaultForeign).toBe(0);
    });
  });

  describe('groupRevenueByCountry', () => {
    it('groups customers by country and sums each level', () => {
      const records = [
        record({ businessId: 'il-1', country: 'ISR', amountLocal: 1000 }),
        record({ businessId: 'us-1', country: 'USA', amountLocal: 300 }),
        record({ businessId: 'il-2', country: 'ISR', amountLocal: 500 }),
        record({ businessId: 'us-1', country: 'USA', amountLocal: 200 }),
        record({ businessId: 'de-1', country: 'DEU', amountLocal: 50 }),
      ];

      const countries = groupRevenueByCountry(records);

      expect(countries.map(c => [c.country, c.amountLocal])).toEqual([
        ['ISR', 1500],
        ['USA', 500],
        ['DEU', 50],
      ]);
      expect(countries[0].clients.map(c => [c.businessId, c.amountLocal])).toEqual([
        ['il-1', 1000],
        ['il-2', 500],
      ]);
      expect(countries[1].clients).toHaveLength(1);
      expect(countries[1].clients[0].records).toHaveLength(2);
    });

    it('keeps country totals equal to the sum of the attributed records', () => {
      const records = [
        record({ businessId: 'a', country: 'ISR', amountLocal: 0.1 }),
        record({ businessId: 'b', country: 'USA', amountLocal: 0.2 }),
        record({ businessId: 'c', country: 'ISR', amountLocal: -0.05 }),
        record({ businessId: null, country: null, amountLocal: 7 }),
      ];
      const { attributed, unattributed } = partitionRevenueRecords(records);

      const countryTotal = groupRevenueByCountry(attributed).reduce(
        (sum, country) => sum + country.amountLocal,
        0,
      );

      expect(countryTotal + sumRevenueLocal(unattributed)).toBeCloseTo(sumRevenueLocal(records), 10);
    });

    it('returns nothing for no records', () => {
      expect(groupRevenueByCountry([])).toEqual([]);
    });
  });

  describe('sums', () => {
    it('sums local and default foreign amounts', () => {
      const records = [
        record({ amountLocal: 10, amountDefaultForeign: 3 }),
        record({ amountLocal: -4 }),
      ];
      expect(sumRevenueLocal(records)).toBe(6);
      expect(sumRevenueDefaultForeign(records)).toBe(3);
      expect(sumRevenueLocal([])).toBe(0);
    });
  });
});
