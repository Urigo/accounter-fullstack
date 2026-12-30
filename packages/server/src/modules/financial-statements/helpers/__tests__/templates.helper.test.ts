import { describe, expect, it } from 'vitest';
import { statementTemplateNames } from '../templates.helper.js';

const step = (stepId: string, evidence: Record<string, string> | string | null) => ({
  stepId,
  evidence: evidence && typeof evidence !== 'string' ? JSON.stringify(evidence) : evidence,
});

describe('statementTemplateNames', () => {
  it('takes the settings first, then the final templates, then the working ones', () => {
    const steps = [
      step('5', { balanceSheetTemplateName: 'Working BS', profitAndLossTemplateName: 'Working PL' }),
      step('9', { balanceSheetTemplateName: 'Final BS', profitAndLossTemplateName: 'Final PL' }),
    ];
    expect(
      statementTemplateNames({ balanceSheet: 'Chosen BS', profitAndLoss: null }, steps),
    ).toEqual({ balanceSheet: 'Chosen BS', profitAndLoss: 'Final PL' });
    expect(statementTemplateNames(null, steps)).toEqual({
      balanceSheet: 'Final BS',
      profitAndLoss: 'Final PL',
    });
    expect(statementTemplateNames(undefined, [steps[0]!])).toEqual({
      balanceSheet: 'Working BS',
      profitAndLoss: 'Working PL',
    });
  });

  it('decides each statement on its own', () => {
    expect(
      statementTemplateNames(null, [
        step('5', { balanceSheetTemplateName: 'Working BS', profitAndLossTemplateName: 'Working PL' }),
        step('9', { profitAndLossTemplateName: 'Final PL' }),
      ]),
    ).toEqual({ balanceSheet: 'Working BS', profitAndLoss: 'Final PL' });
  });

  it('reads the older step 9 evidence, one template for both statements', () => {
    expect(statementTemplateNames(null, [step('9', { lockedTemplateName: 'Locked' })])).toEqual({
      balanceSheet: 'Locked',
      profitAndLoss: 'Locked',
    });
  });

  it('is null where nothing names a template, whatever the other steps hold', () => {
    expect(
      statementTemplateNames(null, [
        step('3', { balanceSheetTemplateName: 'Not a template step' }),
        step('5', 'not json'),
        step('9', null),
      ]),
    ).toEqual({ balanceSheet: null, profitAndLoss: null });
  });
});
