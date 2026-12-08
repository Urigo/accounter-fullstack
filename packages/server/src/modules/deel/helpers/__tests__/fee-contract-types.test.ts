import { describe, expect, it } from 'vitest';
import { isFeeContractType } from '../fee-contract-types.js';

describe('isFeeContractType', () => {
  it("treats Deel's own fees as fees", () => {
    expect(isFeeContractType('payment_processing_fee')).toBe(true);
    expect(isFeeContractType('eor_management_fee')).toBe(true);
  });

  it("treats Deel's mobility services as fees, whatever the product", () => {
    expect(isFeeContractType('mobility_subscription_service_fee')).toBe(true);
    expect(isFeeContractType('mobility')).toBe(true);
    expect(isFeeContractType('immigration_visa')).toBe(true);
  });

  it("keeps a worker's own contract types as the worker's cost", () => {
    expect(isFeeContractType('eor')).toBe(false);
    expect(isFeeContractType('ongoing_time_based')).toBe(false);
    expect(isFeeContractType('prepaid_billing')).toBe(false);
    expect(isFeeContractType('')).toBe(false);
    expect(isFeeContractType(null)).toBe(false);
  });
});
