import { describe, expect, it } from 'vitest';
import { billsWorker } from '../billing-types.js';

describe('billsWorker', () => {
  it("keeps a worker's pay as the worker's cost", () => {
    expect(billsWorker('WORK')).toBe(true);
  });

  it("takes Deel's fees and prepaid credits off the worker", () => {
    expect(billsWorker('FEE')).toBe(false);
    expect(billsWorker('PREPAID_BILLING')).toBe(false);
  });

  it("keeps a deposit on the worker, whose expense account it is moved from by hand", () => {
    expect(billsWorker('RESERVE')).toBe(true);
  });

  it('keeps a record stored without a billing type as it was booked before', () => {
    expect(billsWorker(null)).toBe(true);
    expect(billsWorker(undefined)).toBe(true);
    expect(billsWorker('')).toBe(true);
  });
});
