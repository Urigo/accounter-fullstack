import { describe, expect, it } from 'vitest';
import type { IGetContractsByIdsResult } from '../../types.js';
import {
  buildContractDocumentDescription,
  contractAnnualValue,
  contractIssueBlocker,
} from '../contracts.helper.js';

function buildContract(overrides: Partial<IGetContractsByIdsResult>): IGetContractsByIdsResult {
  return {
    product: 'hive',
    plan: 'pro',
    billing_cycle: 'monthly',
    // pg parses `date` columns to local-midnight Date objects; mirror that here so
    // formatting is timezone-independent.
    start_date: '2025-01-15',
    end_date: '2026-01-14',
    ...overrides,
  } as unknown as IGetContractsByIdsResult;
}

describe('buildContractDocumentDescription', () => {
  it('uses the billed month for monthly contracts', () => {
    const contract = buildContract({ billing_cycle: 'monthly' });

    // The billed month is the issue month itself.
    expect(buildContractDocumentDescription(contract, '2026-05-01')).toBe(
      'GraphQL Hive Pro Plan - May 2026',
    );
  });

  it('uses the contract start & end dates for annual contracts', () => {
    const contract = buildContract({ billing_cycle: 'annual' });

    expect(buildContractDocumentDescription(contract, '2025-01-01')).toBe(
      'GraphQL Hive Pro Plan January 15th, 2025 → January 14th, 2026',
    );
  });

  it('ignores the issue month for annual contracts', () => {
    const contract = buildContract({ billing_cycle: 'annual' });

    expect(buildContractDocumentDescription(contract, '2025-01-01')).toBe(
      buildContractDocumentDescription(contract, '2025-08-01'),
    );
  });
});

describe('contractAnnualValue', () => {
  it('is twelve months of a monthly contract, and the amount of an annual one', () => {
    expect(contractAnnualValue({ amount: 250, billing_cycle: 'monthly' })).toBe(3000);
    expect(contractAnnualValue({ amount: 250, billing_cycle: 'ANNUAL' })).toBe(250);
  });
});

describe('contractIssueBlocker', () => {
  const integrations = { greenInvoiceId: '0f0b1f0e-8d0c-4a58-9d0b-3b1f9a4f2c11' };

  it('names what a draft would fail on', () => {
    const blockerOf = (fields: Partial<IGetContractsByIdsResult>, stored: unknown = integrations) =>
      contractIssueBlocker(buildContract(fields), stored);
    expect(blockerOf({})).toBeNull();
    expect(blockerOf({}, {})).toBe('CLIENT_NOT_IN_GREEN_INVOICE');
    expect(blockerOf({}, null)).toBe('CLIENT_NOT_IN_GREEN_INVOICE');
    expect(blockerOf({ product: null })).toBe('MISSING_PRODUCT');
    expect(blockerOf({ plan: null })).toBe('MISSING_PLAN');
  });
});
