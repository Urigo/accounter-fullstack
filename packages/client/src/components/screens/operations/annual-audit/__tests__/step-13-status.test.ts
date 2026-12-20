import { describe, expect, it } from 'vitest';
import { AnnualAuditStepStatus } from '../../../../../gql/graphql.js';
import { step13Status } from '../step-13-tax-report/index.js';

const base = {
  adminBusinessId: 'business-a',
  fetching: false,
  checksPassed: false as boolean | undefined,
  savedStatus: undefined as AnnualAuditStepStatus | undefined,
  savedNotes: null as string | null,
};

describe('step13Status', () => {
  it('is blocked without a business and loading while fetching', () => {
    expect(step13Status({ ...base, adminBusinessId: undefined })).toBe('blocked');
    expect(step13Status({ ...base, fetching: true })).toBe('loading');
  });

  it('is completed when the checks pass, with nothing saved', () => {
    expect(step13Status({ ...base, checksPassed: true })).toBe('completed');
  });

  it('is in progress while a check fails', () => {
    expect(step13Status(base)).toBe('in-progress');
  });

  it('takes a completed override only with a note', () => {
    expect(step13Status({ ...base, savedStatus: AnnualAuditStepStatus.Completed })).toBe(
      'in-progress',
    );
    expect(
      step13Status({
        ...base,
        savedStatus: AnnualAuditStepStatus.Completed,
        savedNotes: 'Difference agreed with the accountant',
      }),
    ).toBe('completed');
  });

  it('shows another saved status as saved', () => {
    expect(step13Status({ ...base, savedStatus: AnnualAuditStepStatus.Blocked })).toBe('blocked');
  });
});
