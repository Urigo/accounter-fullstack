import { describe, expect, it } from 'vitest';
import {
  EMPTY_REGIME_FORM,
  formatYearRange,
  formStateToInput,
  regimeLabel,
  regimeToFormState,
} from '../tax-incentive-regime-form.js';

describe('formStateToInput', () => {
  it('turns empty optional fields into null', () => {
    expect(formStateToInput({ ...EMPTY_REGIME_FORM, fromYear: '2020' })).toEqual({
      input: {
        regime: 'PREFERRED_ENTERPRISE',
        isIndustrial: false,
        developmentArea: null,
        fromYear: 2020,
        toYear: null,
        electionYear: null,
        form908FiledOn: null,
        noticeDate: null,
        taxRulingReference: null,
      },
    });
  });

  it('parses a full form and trims the ruling reference', () => {
    expect(
      formStateToInput({
        regime: 'SPECIAL_PREFERRED_ENTERPRISE',
        isIndustrial: true,
        developmentArea: 'AREA_A',
        fromYear: ' 2021 ',
        toYear: '2023',
        electionYear: '2020',
        form908FiledOn: '2021-03-31',
        noticeDate: '2022-01-01',
        taxRulingReference: '  ruling 4 ',
      }),
    ).toEqual({
      input: {
        regime: 'SPECIAL_PREFERRED_ENTERPRISE',
        isIndustrial: true,
        developmentArea: 'AREA_A',
        fromYear: 2021,
        toYear: 2023,
        electionYear: 2020,
        form908FiledOn: '2021-03-31',
        noticeDate: '2022-01-01',
        taxRulingReference: 'ruling 4',
      },
    });
  });

  it.each([
    [{ fromYear: '' }, /first year/],
    [{ fromYear: '20' }, /first year/],
    [{ fromYear: '2020', toYear: 'abc' }, /last year/],
    [{ fromYear: '2020', toYear: '2019' }, /before the first year/],
    [{ fromYear: '2020', electionYear: '19' }, /election year/],
  ])('reports a problem for %j', (patch, message) => {
    const result = formStateToInput({ ...EMPTY_REGIME_FORM, ...patch });
    expect(result).toEqual({ error: expect.stringMatching(message) });
  });
});

describe('regimeToFormState', () => {
  it('round-trips a stored regime through the form', () => {
    const stored = {
      regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE' as const,
      isIndustrial: true,
      developmentArea: 'OTHER' as const,
      fromYear: 2018,
      toYear: null,
      electionYear: 2017,
      form908FiledOn: '2018-02-01',
      noticeDate: null,
      taxRulingReference: 'x',
    };
    const result = formStateToInput(regimeToFormState(stored));
    expect(result).toEqual({ input: stored });
  });
});

describe('labels', () => {
  it('names a regime and formats the year range', () => {
    expect(regimeLabel('BENEFITED_ENTERPRISE')).toContain('Benefited enterprise');
    expect(formatYearRange(2020, 2022)).toBe('2020–2022');
    expect(formatYearRange(2020, null)).toBe('2020–');
  });
});
