import { describe, expect, it } from 'vitest';
import {
  conditionFormToInput,
  conditionToFormState,
  describeCondition,
  EMPTY_CONDITION_FORM,
} from '../tax-ruling-condition-form.js';

describe('conditionFormToInput', () => {
  it('turns the form into the mutation input', () => {
    expect(
      conditionFormToInput({ ...EMPTY_CONDITION_FORM, thresholdPercent: '15', fromYear: '2024' }),
    ).toEqual({
      input: {
        kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
        direction: 'UNDER',
        thresholdPercent: 15,
        fromYear: 2024,
        toYear: null,
        excludeAreaA: true,
      },
    });
  });

  it('reports the first problem', () => {
    expect(conditionFormToInput(EMPTY_CONDITION_FORM)).toEqual({
      error: 'Enter the threshold in percent',
    });
    expect(conditionFormToInput({ ...EMPTY_CONDITION_FORM, thresholdPercent: '120' })).toEqual({
      error: 'The threshold must be from 0 to 100 percent',
    });
    expect(
      conditionFormToInput({
        ...EMPTY_CONDITION_FORM,
        thresholdPercent: '10',
        fromYear: '2025',
        toYear: '2024',
      }),
    ).toEqual({ error: 'The last year cannot be before the first year' });
  });

  it('round-trips a stored condition', () => {
    const stored = {
      kind: 'RND_SHARE_OF_INCOME' as const,
      direction: 'AT_LEAST' as const,
      thresholdPercent: 7,
      fromYear: null,
      toYear: 2027,
      excludeAreaA: true,
    };
    expect(conditionFormToInput(conditionToFormState(stored))).toEqual({ input: stored });
    expect(describeCondition(stored)).toBe('R&D share of income at least 7%');
  });
});
