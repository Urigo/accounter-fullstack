import { describe, expect, it } from 'vitest';
import type { ReconciliationLine } from '../reconciliation.helper.js';
import {
  narrowReimbursementSuggestions,
  refundGapsOf,
} from '../reimbursement-suggestions.helper.js';

const WORKER_A = '00000000-0000-4000-8000-000000000201';
const WORKER_B = '00000000-0000-4000-8000-000000000202';
const BATCH = '00000000-0000-4000-8000-0000000000c1';
const employeeIds = new Set([WORKER_A, WORKER_B]);

function netLine(counterpartyId: string, expected: number, paid: number): ReconciliationLine {
  return {
    kind: 'NET_SALARY',
    counterpartyId,
    expected,
    paid,
    difference: paid - expected,
    matched: Math.abs(paid - expected) <= 1,
    deferred: false,
  };
}

const expense = (employee_id: string, open_amount: number, date: string) => ({
  employee_id,
  open_amount,
  date,
});

describe('refundGapsOf', () => {
  it('keeps an own transfer per employee and pools the batch', () => {
    const gaps = refundGapsOf(
      [netLine(WORKER_A, 9000, 9250), netLine(BATCH, 20_000, 20_500)],
      employeeIds,
    );
    expect(gaps.perEmployee.get(WORKER_A)).toBe(250);
    expect(gaps.batch).toBe(500);
  });
});

describe('narrowReimbursementSuggestions', () => {
  it('suggests only expenses of an employee paid beyond the net, and no larger than the extra', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [
        expense(WORKER_A, 200, '2025-11-02'),
        expense(WORKER_A, 50, '2025-11-20'),
        expense(WORKER_A, 5000, '2025-10-01'),
        expense(WORKER_B, 100, '2025-11-05'),
      ],
      lines: [netLine(WORKER_A, 9000, 9250), netLine(WORKER_B, 7000, 7000)],
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result.map(candidate => candidate.open_amount)).toEqual([200, 50]);
  });

  it('drops expenses older than a year before the salary month', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [expense(WORKER_A, 100, '2024-10-31'), expense(WORKER_A, 100, '2024-11-01')],
      lines: [netLine(WORKER_A, 9000, 9500)],
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result.map(candidate => candidate.date)).toEqual(['2024-11-01']);
  });

  it('uses the batch gap for employees paid by the batch', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [expense(WORKER_A, 300, '2025-11-02'), expense(WORKER_B, 900, '2025-11-02')],
      lines: [netLine(BATCH, 16_000, 16_400)],
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result.map(candidate => candidate.employee_id)).toEqual([WORKER_A]);
  });

  it('suggests nothing when every transfer matches its net', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [expense(WORKER_A, 50, '2025-11-02')],
      lines: [netLine(WORKER_A, 9000, 9000)],
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result).toEqual([]);
  });
});

describe('narrowReimbursementSuggestions without a reconciliation', () => {
  it('keeps every amount and applies only the date window', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [expense(WORKER_A, 5000, '2025-11-02'), expense(WORKER_B, 10, '2023-01-01')],
      lines: null,
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result.map(candidate => candidate.open_amount)).toEqual([5000]);
  });

  it('counts a transfer the records do not expect as room for refunds', () => {
    const result = narrowReimbursementSuggestions({
      candidates: [expense(WORKER_A, 300, '2025-11-02')],
      lines: [
        {
          kind: 'UNEXPECTED',
          counterpartyId: WORKER_A,
          expected: 0,
          paid: 300,
          difference: 300,
          matched: false,
          deferred: false,
        },
      ],
      employeeIds,
      salaryMonth: '2025-11',
    });
    expect(result).toHaveLength(1);
  });
});
