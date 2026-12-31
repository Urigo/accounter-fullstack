import { describe, expect, it } from 'vitest';
import type { Report1214IssueProto } from '../../types.js';
import { REPORT_1214_AMOUNT_RULES } from '../report-1214-amounts.helper.js';
import { REPORT_1214_FOREIGN_INCOME_RULES } from '../report-1214-foreign-income.helper.js';
import { incompleteFileWarnings } from '../report-1214-issues.helper.js';
import { REPORT_1214_SECURITIES_TURNOVER_RULES } from '../report-1214-securities-turnover.helper.js';

const warning = (ruleId: string, code?: string): Report1214IssueProto => ({
  ruleId,
  code,
  severity: 'warning',
  message: 'A made-up warning',
  path: '',
});

const typed = (...codes: string[]) =>
  codes.map(code => ({ code, source: 'OVERRIDE' as const }));

describe('incompleteFileWarnings', () => {
  it('picks the warnings that leave the file without something, and no other', () => {
    const { foreignIncomeFailed, foreignIncomeMissing, foreignIncomeUnconfirmed } =
      REPORT_1214_FOREIGN_INCOME_RULES;
    const blocking = [foreignIncomeFailed, foreignIncomeMissing].map(rule => warning(rule));
    const others = [
      foreignIncomeUnconfirmed,
      REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverIncomplete,
      REPORT_1214_AMOUNT_RULES.excessExpensesIncomplete,
    ].map(rule => warning(rule));
    expect(incompleteFileWarnings([...blocking, ...others], [])).toEqual(blocking);
  });

  it.each([
    [REPORT_1214_AMOUNT_RULES.computationFailed, undefined, ['072', '094']],
    [REPORT_1214_AMOUNT_RULES.computedInvalid, '165', ['165']],
    [REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverFailed, '029', ['029']],
  ])('picks %s until every code it leaves out is typed', (rule, code, codes) => {
    const warnings = [warning(rule, code)];
    expect(incompleteFileWarnings(warnings, typed(...codes.slice(1)))).toEqual(warnings);
    expect(
      incompleteFileWarnings(warnings, [{ code: codes[0], source: 'DEFAULT' }]),
    ).toEqual(warnings);
    expect(incompleteFileWarnings(warnings, typed(...codes))).toEqual([]);
  });
});
