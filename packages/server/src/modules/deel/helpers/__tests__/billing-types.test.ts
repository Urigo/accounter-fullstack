import { describe, expect, it } from 'vitest';
import { billsWorker } from '../billing-types.js';

describe('billsWorker', () => {
  it("keeps a worker's pay as the worker's cost", () => {
    expect(billsWorker('WORK')).toBe(true);
  });

  it("takes Deel's fees, deposits and prepaid credits off the worker", () => {
    expect(billsWorker('FEE')).toBe(false);
    expect(billsWorker('RESERVE')).toBe(false);
    expect(billsWorker('PREPAID_BILLING')).toBe(false);
  });

  it('keeps a record stored without a billing type as it was booked before', () => {
    expect(billsWorker(null)).toBe(true);
    expect(billsWorker(undefined)).toBe(true);
    expect(billsWorker('')).toBe(true);
  });
});
