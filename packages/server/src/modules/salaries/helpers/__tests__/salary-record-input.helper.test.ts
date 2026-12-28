import { describe, expect, it } from 'vitest';
import type { SalaryRecordInput } from '../../../../__generated__/types.js';
import { manualSalaryRecordEdit, manualSalaryRecordToInsert } from '../salary-record-input.helper.js';

const OWNER_ID = '00000000-0000-4000-8000-0000000000aa';

const record: SalaryRecordInput = {
  employeeId: '00000000-0000-4000-8000-000000000201',
  employer: OWNER_ID,
  month: '2026-05',
  directPaymentAmount: 0,
};

const jobPercentageOfNew = (input: Partial<SalaryRecordInput>) =>
  manualSalaryRecordToInsert({ ...record, ...input }, OWNER_ID, { normalizeMonth: true })
    .jobPercentage;

describe('the job percentage of a salary record', () => {
  it('is full time on a new record that does not give one', () => {
    expect(jobPercentageOfNew({})).toBe(100);
    expect(jobPercentageOfNew({ jobPercentage: null })).toBe(100);
  });

  it('is what a new record gives, 0 for a worker paid by the hour included', () => {
    expect(jobPercentageOfNew({ jobPercentage: 60 })).toBe(60);
    expect(jobPercentageOfNew({ jobPercentage: 0, hours: 80, hourlyRate: 55.5 })).toBe(0);
  });

  it('is left as it is by an edit that does not give one', () => {
    const edit = manualSalaryRecordEdit(
      { employeeId: record.employeeId, month: record.month, bonus: 500 },
      { normalizeMonth: true },
    );
    expect(edit.jobPercentage ?? null).toBeNull();
  });
});
