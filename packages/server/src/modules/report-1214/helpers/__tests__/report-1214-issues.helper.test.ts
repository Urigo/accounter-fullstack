import { describe, expect, it } from 'vitest';
import type { Report1214IssueProto } from '../../types.js';
import { incompleteFileWarnings } from '../report-1214-issues.helper.js';

const warning = (ruleId: string): Report1214IssueProto => ({
  ruleId,
  severity: 'warning',
  message: 'A made-up warning',
  path: '',
});

describe('incompleteFileWarnings', () => {
  it('picks the warnings of the given rules only', () => {
    const warnings = [warning('leftOut'), warning('other')];
    expect(incompleteFileWarnings(warnings, new Set(['leftOut']))).toEqual([warnings[0]]);
  });

  it('lets an ordinary warning through', () => {
    expect(incompleteFileWarnings([warning('accounter.amounts.defaultUsed')])).toEqual([]);
  });
});
