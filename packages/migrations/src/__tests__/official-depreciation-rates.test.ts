import { describe, expect, it } from 'vitest';
import {
  DEPRECIATION_ASSET_CLASSES,
  EXISTING_ROWS_TO_ADOPT,
  OFFICIAL_DEPRECIATION_CATEGORIES,
} from '../data/official-depreciation-rates.js';

describe('the official depreciation rates list', () => {
  const rows = OFFICIAL_DEPRECIATION_CATEGORIES;

  it('has every item of the second schedule that carries a rate, and goodwill', () => {
    // A deliberate count: adding or dropping a row should be a conscious change here too.
    // 155 rated items of the schedule in force, and goodwill.
    expect(rows).toHaveLength(156);
  });

  it('gives every row a unique key in lower-case kebab form', () => {
    const keys = rows.map(row => row.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(key).toMatch(/^il-(1941-b|2003)-[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it('gives every row a rate above 0 and up to 100, with at most four decimals', () => {
    for (const row of rows) {
      expect(row.rate, row.key).toBeGreaterThan(0);
      expect(row.rate, row.key).toBeLessThanOrEqual(100);
      expect(Number(row.rate.toFixed(4)), row.key).toBe(row.rate);
    }
  });

  it('gives every row its names, its citation and an asset class', () => {
    for (const row of rows) {
      expect(row.name.trim(), row.key).not.toBe('');
      expect(row.nameHe, row.key).toMatch(/[\u0590-\u05FF]/);
      expect(row.legalReference, row.key).toMatch(/^תקנות מס הכנסה \(/);
      expect(DEPRECIATION_ASSET_CLASSES, row.key).toContain(row.assetClass);
    }
  });

  it('gives every row a distinct English name and a distinct Hebrew name', () => {
    expect(new Set(rows.map(row => row.name)).size).toBe(rows.length);
    expect(new Set(rows.map(row => row.nameHe)).size).toBe(rows.length);
  });

  it('holds the rates a small company meets', () => {
    const rateOf = (key: string) => rows.find(row => row.key === key)?.rate;
    expect(rateOf('il-1941-b-electronics-personal-computers')).toBe(33);
    expect(rateOf('il-1941-b-electronics-other-computers')).toBe(25);
    expect(rateOf('il-1941-b-electronics-electronic-equipment')).toBe(15);
    expect(rateOf('il-1941-b-machinery-general')).toBe(7);
    expect(rateOf('il-1941-b-furniture-general')).toBe(6);
    expect(rateOf('il-1941-b-vehicles-m1-n1-l-o')).toBe(15);
    expect(rateOf('il-1941-b-refrigeration-and-other-air-conditioning')).toBe(10);
    expect(rateOf('il-2003-goodwill')).toBe(10);
    // 6 and two thirds
    expect(rateOf('il-1941-b-plantations-carobs')).toBe(6.6667);
  });

  it('adopts existing rows only into keys the list has', () => {
    const keys = new Set(rows.map(row => row.key));
    for (const { key } of EXISTING_ROWS_TO_ADOPT) {
      expect(keys).toContain(key);
    }
  });
});
