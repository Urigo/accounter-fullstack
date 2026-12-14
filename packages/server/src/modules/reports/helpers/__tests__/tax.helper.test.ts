import { describe, expect, it } from 'vitest';
import { computeCurrentTax, computeDeferredTax } from '../tax.helper.js';

const rates = { taxRate: 0.12, specialTaxRate: 0.23 };

describe('computeCurrentTax', () => {
  it('books no tax in a loss year and reports the taxable loss', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: -1_000_000,
      specialTaxableIncomeAmount: 0,
    });
    expect(result.annualTaxExpenseAmount).toBeCloseTo(-120_000);
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(1_000_000);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('books no tax and no loss when taxable income is exactly zero', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 0,
      specialTaxableIncomeAmount: 0,
    });
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('keeps profit-year amounts unchanged', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 1_000_000,
      specialTaxableIncomeAmount: 100_000,
    });
    expect(result.annualTaxExpenseAmount).toBeCloseTo(143_000);
    expect(result.currentTaxExpense).toBeCloseTo(143_000);
    expect(result.taxableLoss).toBe(0);
    expect(result.mixedRateLoss).toBe(false);
  });

  it('flags a preferred-rate loss with a sort-991 profit', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: -500_000,
      specialTaxableIncomeAmount: 100_000,
    });
    expect(result.mixedRateLoss).toBe(true);
    expect(result.currentTaxExpense).toBe(0);
    expect(result.taxableLoss).toBe(400_000);
  });

  it('flags a preferred-rate profit with a sort-991 loss', () => {
    const result = computeCurrentTax({
      ...rates,
      taxableIncomeAmount: 500_000,
      specialTaxableIncomeAmount: -100_000,
    });
    expect(result.mixedRateLoss).toBe(true);
    expect(result.currentTaxExpense).toBeCloseTo(37_000);
    expect(result.taxableLoss).toBe(0);
  });
});

describe('computeDeferredTax', () => {
  it('creates a deferred tax asset of the negative tax of a loss year', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: -120_000, openingDeferredTaxAsset: 30_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 120_000,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('uses the whole carried asset when the tax of the year covers it', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 143_000, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 23_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 120_000,
    });
  });

  it('uses the carried asset only up to the tax of the year', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 50_000, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 50_000,
    });
  });

  it('books the whole tax as current tax with no carried asset', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 143_000, openingDeferredTaxAsset: 0 }),
    ).toEqual({
      currentTaxExpense: 143_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('ignores a credit balance on the asset', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 10_000, openingDeferredTaxAsset: -5_000 }),
    ).toEqual({
      currentTaxExpense: 10_000,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });

  it('books nothing when the tax is exactly zero', () => {
    expect(
      computeDeferredTax({ annualTaxExpenseAmount: 0, openingDeferredTaxAsset: 120_000 }),
    ).toEqual({
      currentTaxExpense: 0,
      deferredTaxAssetCreated: 0,
      deferredTaxAssetUtilized: 0,
    });
  });
});
