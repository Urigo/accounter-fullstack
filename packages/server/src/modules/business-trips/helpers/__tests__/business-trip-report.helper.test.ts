import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { IGetAllTaxVariablesResult } from '../../types.js';
import {
  addFlight,
  applyCeiling,
  carRentalCeiling,
  emptySummaryCategory,
  getAttendeeTravelAndSubsistenceMaxTax,
  increasedLimitFactor,
} from '../business-trip-report.helper.js';

/** The ceilings of 2026, in dollars */
const CEILINGS_2026 = {
  date: '2026-01-01',
  max_accommodation_per_night_first_7_nights: '365',
  max_accommodation_per_night_nights_8_to_90: '160',
  max_car_rental_per_day: '80',
  max_tns_with_accommodation: '102',
  max_tns_without_accommodation: '171',
} as unknown as IGetAllTaxVariablesResult;

const stop = (country_code: string, from_date: string, to_date: string, business_days?: number) => ({
  country_code,
  from_date: from_date as TimelessDateString,
  to_date: to_date as TimelessDateString,
  business_days: business_days ?? null,
});

describe('increasedLimitFactor', () => {
  it('raises the ceilings by a quarter in a listed country only', () => {
    expect(increasedLimitFactor('GBR')).toBe(1.25);
    expect(increasedLimitFactor('USA')).toBe(1);
    expect(increasedLimitFactor(null)).toBe(1);
  });

  it('counts each day of a trip to several places by the place it was spent in', () => {
    const stops = [
      stop('USA', '2026-03-01', '2026-03-03'),
      stop('GBR', '2026-03-04', '2026-03-04'),
    ];
    expect(increasedLimitFactor('USA', stops)).toBeCloseTo(1 + 0.25 / 4);
  });

  it('goes by the business days of a stop when they are given', () => {
    const stops = [
      stop('USA', '2026-03-01', '2026-03-05', 2),
      stop('GBR', '2026-03-06', '2026-03-20', 2),
    ];
    expect(increasedLimitFactor('USA', stops)).toBeCloseTo(1.125);
  });
});

describe('subsistence ceiling', () => {
  it('is higher on days without lodging, and raised in a listed country', () => {
    expect(getAttendeeTravelAndSubsistenceMaxTax(5, 0, 1, CEILINGS_2026)).toBe(-510);
    expect(getAttendeeTravelAndSubsistenceMaxTax(5, 5, 1, CEILINGS_2026)).toBe(-855);
    expect(getAttendeeTravelAndSubsistenceMaxTax(5, 0, 1.25, CEILINGS_2026)).toBe(-637.5);
  });
});

describe('car rental ceiling', () => {
  it('is the same everywhere for a trip that ended since 2026', () => {
    expect(carRentalCeiling(3, 'GBR', '2026-01-01', CEILINGS_2026)).toBe(-240);
    expect(carRentalCeiling(3, 'USA', '2026-01-01', CEILINGS_2026)).toBe(-240);
  });

  it('keeps the figure that earlier trips were reported with', () => {
    expect(carRentalCeiling(3, 'GBR', '2025-12-31', CEILINGS_2026)).toBe(-300);
    expect(carRentalCeiling(3, 'USA', '2025-12-31', CEILINGS_2026)).toBe(-240);
  });
});

describe('addFlight', () => {
  const amounts = { localAmount: -8000, usdAmount: -2000 };

  it('recognises a ticket up to business class in full', () => {
    const category = emptySummaryCategory();
    addFlight(category, { id: 'f', class: 'BUSINESS', business_class_price_usd: null }, amounts);
    expect(category.usd).toEqual({ total: -2000, taxable: -2000, maxTaxable: -2000 });
  });

  it('recognises first class up to the business class price of the flight', () => {
    const category = emptySummaryCategory();
    addFlight(category, { id: 'f', class: 'FIRST_CLASS', business_class_price_usd: '1500' }, amounts);
    expect(category.usd.taxable).toBe(-1500);
    expect(category.local).toEqual({ total: -8000, taxable: -6000, maxTaxable: -6000 });
  });

  it('asks for that price when it is missing', () => {
    expect(() =>
      addFlight(
        emptySummaryCategory(),
        { id: 'f', class: 'FIRST_CLASS', business_class_price_usd: null },
        amounts,
      ),
    ).toThrow(/needs the business class price/);
  });

  describe('a refund', () => {
    const NO_CLASS = { id: 'r', class: null, business_class_price_usd: null };
    const back = (usd: number) => ({ localAmount: usd * 4, usdAmount: usd });
    const firstClass = () => {
      const category = emptySummaryCategory();
      const flight = { id: 'f', class: 'FIRST_CLASS', business_class_price_usd: '1500' } as const;
      addFlight(category, flight, amounts);
      return category;
    };

    it('needs no class, and lowers what is not recognised first', () => {
      const category = firstClass();
      addFlight(category, NO_CLASS, back(300));
      expect(category.usd).toEqual({ total: -1700, taxable: -1500, maxTaxable: -1500 });
      expect(category.local).toEqual({ total: -6800, taxable: -6000, maxTaxable: -6000 });
      addFlight(category, NO_CLASS, back(300));
      expect(category.usd).toEqual({ total: -1400, taxable: -1400, maxTaxable: -1400 });
    });

    it('lowers what is recognised when it is for a ticket up to business class', () => {
      const category = firstClass();
      addFlight(category, { ...NO_CLASS, class: 'ECONOMY' }, back(300));
      expect(category.usd).toEqual({ total: -1700, taxable: -1200, maxTaxable: -1200 });
    });

    it('leaves nothing of a flight that was paid back', () => {
      const category = firstClass();
      addFlight(category, NO_CLASS, back(2000));
      expect(category.usd.taxable).toBeCloseTo(0);
      expect(category.local.taxable).toBeCloseTo(0);
      expect(category.local.total).toBe(0);
    });
  });

  it('asks for the class of a flight that was paid for', () => {
    const flight = { id: 'f', class: null, business_class_price_usd: null };
    expect(() => addFlight(emptySummaryCategory(), flight, amounts)).toThrow(
      /is missing its flight class/,
    );
  });

  it("adds a traveller's part of a ticket for several", () => {
    const category = emptySummaryCategory();
    addFlight(
      category,
      { id: 'f', class: 'ECONOMY', business_class_price_usd: null },
      amounts,
      0.5,
    );
    expect(category.local.total).toBe(-4000);
  });
});

describe('applyCeiling', () => {
  it('recognises what is within the ceiling in full', () => {
    const category = emptySummaryCategory();
    Object.assign(category.usd, { total: -100 });
    Object.assign(category.local, { total: -400 });
    applyCeiling(category, -150, 4);
    expect(category.usd.taxable).toBe(-100);
    expect(category.local).toEqual({ total: -400, taxable: -400, maxTaxable: -600 });
  });

  it('recognises the ceiling when more was spent', () => {
    const category = emptySummaryCategory();
    Object.assign(category.usd, { total: -200 });
    Object.assign(category.local, { total: -800 });
    applyCeiling(category, -150, 3.5);
    expect(category.local.taxable).toBe(-600);
    expect(category.local.maxTaxable).toBe(-525);
  });
});
