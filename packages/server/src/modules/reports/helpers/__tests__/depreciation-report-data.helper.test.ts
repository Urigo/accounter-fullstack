import { describe, expect, it } from 'vitest';
import { currentTenantYear } from '../../../../shared/helpers/index.js';
import {
  DEPRECIATION_REPORT_AMOUNT_KEYS,
  roundDepreciationReportAmounts,
  roundOptionalReportAmount,
  roundReportAmount,
  validateDepreciationReportYear,
  type DepreciationReportAmounts,
} from '../depreciation-report-data.helper.js';

describe('roundReportAmount', () => {
  it('rounds to whole shekels and keeps 0', () => {
    expect(roundReportAmount(1234.5)).toBe(1235);
    expect(roundReportAmount(1234.49)).toBe(1234);
    expect(roundReportAmount(-10.6)).toBe(-11);
    expect(roundReportAmount(0)).toBe(0);
  });
});

describe('roundOptionalReportAmount', () => {
  it('rounds to whole shekels', () => {
    expect(roundOptionalReportAmount(7172.4)).toBe(7172);
    expect(roundOptionalReportAmount(-0.6)).toBe(-1);
  });

  it('turns 0 and missing amounts into null', () => {
    expect(roundOptionalReportAmount(0)).toBeNull();
    expect(roundOptionalReportAmount(null)).toBeNull();
    expect(roundOptionalReportAmount(undefined)).toBeNull();
  });
});

describe('roundDepreciationReportAmounts', () => {
  it('rounds every amount the way its GraphQL field does', () => {
    const zeros = Object.fromEntries(
      DEPRECIATION_REPORT_AMOUNT_KEYS.map(key => [key, 0]),
    ) as DepreciationReportAmounts;

    expect(roundDepreciationReportAmounts(zeros)).toEqual({
      originalCost: null,
      reportYearDelta: null,
      reportYearDisposedCost: null,
      reportYearRefundedCost: null,
      reportYearDisposedDepreciation: null,
      reportYearDepreciationCorrection: null,
      reportYearDisposalProceeds: null,
      reportYearDisposalGainLoss: null,
      totalDepreciableCosts: 0,
      reportYearClaimedDepreciation: 0,
      pastYearsAccumulatedDepreciation: 0,
      totalDepreciation: 0,
      netValue: 0,
    });

    const amounts: DepreciationReportAmounts = {
      originalCost: 592_000,
      reportYearDelta: 100.5,
      reportYearDisposedCost: 0.4,
      reportYearRefundedCost: 59_200,
      totalDepreciableCosts: 532_800.2,
      reportYearClaimedDepreciation: 175_824.6,
      pastYearsAccumulatedDepreciation: 71_720.5,
      reportYearDisposedDepreciation: 0,
      reportYearDepreciationCorrection: 7172.1,
      totalDepreciation: 240_373.4,
      netValue: 292_426.8,
      reportYearDisposalProceeds: 0,
      reportYearDisposalGainLoss: -12.5,
    };
    expect(roundDepreciationReportAmounts(amounts)).toEqual({
      originalCost: 592_000,
      reportYearDelta: 101,
      // a non-zero amount that rounds to 0 is 0, not null, as the field resolver returns it
      reportYearDisposedCost: 0,
      reportYearRefundedCost: 59_200,
      totalDepreciableCosts: 532_800,
      reportYearClaimedDepreciation: 175_825,
      pastYearsAccumulatedDepreciation: 71_721,
      reportYearDisposedDepreciation: null,
      reportYearDepreciationCorrection: 7172,
      totalDepreciation: 240_373,
      netValue: 292_427,
      reportYearDisposalProceeds: null,
      reportYearDisposalGainLoss: -12,
    });
  });
});

describe('validateDepreciationReportYear', () => {
  it('accepts 2000 up to five years past the current tenant year', () => {
    expect(() => validateDepreciationReportYear(2000)).not.toThrow();
    expect(() => validateDepreciationReportYear(currentTenantYear() + 5)).not.toThrow();
  });

  it('rejects a missing or out-of-range year', () => {
    expect(() => validateDepreciationReportYear(undefined)).toThrow('Year filter is required');
    expect(() => validateDepreciationReportYear(0)).toThrow('Year filter is required');
    expect(() => validateDepreciationReportYear(1999)).toThrow('Invalid year provided');
    expect(() => validateDepreciationReportYear(currentTenantYear() + 6)).toThrow(
      'Invalid year provided',
    );
    expect(() => validateDepreciationReportYear('2024')).toThrow('Invalid year provided');
  });
});
