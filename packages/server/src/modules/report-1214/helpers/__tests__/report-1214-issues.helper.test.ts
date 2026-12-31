import { describe, expect, it } from 'vitest';
import type { Report1214IssueProto } from '../../types.js';
import { REPORT_1214_FOREIGN_INCOME_RULES } from '../report-1214-foreign-income.helper.js';
import { incompleteFileWarnings } from '../report-1214-issues.helper.js';

const warning = (ruleId: string): Report1214IssueProto => ({
  ruleId,
  severity: 'warning',
  message: 'A made-up warning',
  path: '',
});

describe('incompleteFileWarnings', () => {
  it('picks the warnings that leave the file without a form, and no other', () => {
    const { foreignIncomeFailed, foreignIncomeUnconfirmed } = REPORT_1214_FOREIGN_INCOME_RULES;
    const warnings = [foreignIncomeFailed, foreignIncomeUnconfirmed].map(warning);
    expect(incompleteFileWarnings(warnings)).toEqual([warnings[0]]);
  });
});
