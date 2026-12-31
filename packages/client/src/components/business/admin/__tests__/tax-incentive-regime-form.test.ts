import { describe, expect, it } from 'vitest';
import {
  approvalLabel,
  developmentAreaLabel,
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
        areaAShare: null,
        fromYear: 2020,
        toYear: null,
        electionYear: null,
        form908FiledOn: null,
        noticeDate: null,
        taxRulingReference: null,
        approvalStatus: null,
        approvalAuthority: null,
        approvalDate: null,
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
        areaAShare: '',
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'TAX_AUTHORITY',
        approvalDate: '2021-06-01',
      }),
    ).toEqual({
      input: {
        regime: 'SPECIAL_PREFERRED_ENTERPRISE',
        isIndustrial: true,
        developmentArea: 'AREA_A',
        areaAShare: null,
        fromYear: 2021,
        toYear: 2023,
        electionYear: 2020,
        form908FiledOn: '2021-03-31',
        noticeDate: '2022-01-01',
        taxRulingReference: 'ruling 4',
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'TAX_AUTHORITY',
        approvalDate: '2021-06-01',
      },
    });
  });

  describe('distributed area', () => {
    const distributed = {
      ...EMPTY_REGIME_FORM,
      fromYear: '2020',
      developmentArea: 'DISTRIBUTED' as const,
    };

    it.each([
      ['40', 40],
      [' 12.5 ', 12.5],
      ['0', 0],
      ['100', 100],
      ['33.33', 33.33],
    ])('parses the area A share %j', (areaAShare, expected) => {
      expect(formStateToInput({ ...distributed, areaAShare })).toMatchObject({
        input: { developmentArea: 'DISTRIBUTED', areaAShare: expected },
      });
    });

    it.each(['', 'abc', '100.5', '101', '-1', '12.345', '1e2'])(
      'requires a percentage from 0 to 100, not %j',
      areaAShare => {
        expect(formStateToInput({ ...distributed, areaAShare })).toEqual({
          error: expect.stringMatching(/area A share/),
        });
      },
    );

    it('drops a share left over from an earlier choice of another area', () => {
      expect(
        formStateToInput({
          ...EMPTY_REGIME_FORM,
          fromYear: '2020',
          developmentArea: 'OTHER',
          areaAShare: '40',
        }),
      ).toMatchObject({ input: { developmentArea: 'OTHER', areaAShare: null } });
    });
  });

  describe('approval', () => {
    const base = { ...EMPTY_REGIME_FORM, fromYear: '2020' };

    it('keeps the authority and date of a received approval', () => {
      expect(
        formStateToInput({
          ...base,
          approvalStatus: 'RECEIVED',
          approvalAuthority: 'INNOVATION_AUTHORITY',
          approvalDate: '2022-02-02',
        }),
      ).toMatchObject({
        input: {
          approvalStatus: 'RECEIVED',
          approvalAuthority: 'INNOVATION_AUTHORITY',
          approvalDate: '2022-02-02',
        },
      });
    });

    it('allows a received approval whose authority and date are not known yet', () => {
      expect(formStateToInput({ ...base, approvalStatus: 'RECEIVED' })).toMatchObject({
        input: { approvalStatus: 'RECEIVED', approvalAuthority: null, approvalDate: null },
      });
    });

    it.each(['REQUESTED', 'NONE', ''] as const)(
      'drops the authority and date left over under the status %j',
      approvalStatus => {
        expect(
          formStateToInput({
            ...base,
            approvalStatus,
            approvalAuthority: 'TAX_AUTHORITY',
            approvalDate: '2022-02-02',
          }),
        ).toMatchObject({
          input: {
            approvalStatus: approvalStatus || null,
            approvalAuthority: null,
            approvalDate: null,
          },
        });
      },
    );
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
      areaAShare: null,
      fromYear: 2018,
      toYear: null,
      electionYear: 2017,
      form908FiledOn: '2018-02-01',
      noticeDate: null,
      taxRulingReference: 'x',
      approvalStatus: 'RECEIVED' as const,
      approvalAuthority: 'INVESTMENT_AUTHORITY' as const,
      approvalDate: '2018-03-01',
    };
    const result = formStateToInput(regimeToFormState(stored));
    expect(result).toEqual({ input: stored });
  });

  it('round-trips a distributed enterprise and a stored regime without the form 973 fields', () => {
    const distributed = {
      regime: 'PREFERRED_ENTERPRISE' as const,
      isIndustrial: false,
      developmentArea: 'DISTRIBUTED' as const,
      areaAShare: 62.5,
      fromYear: 2019,
      toYear: 2021,
      electionYear: null,
      form908FiledOn: null,
      noticeDate: null,
      taxRulingReference: null,
      approvalStatus: 'REQUESTED' as const,
      approvalAuthority: null,
      approvalDate: null,
    };
    expect(formStateToInput(regimeToFormState(distributed))).toEqual({ input: distributed });
    expect(
      regimeToFormState({ regime: 'PREFERRED_ENTERPRISE', isIndustrial: false, fromYear: 2019 }),
    ).toMatchObject({
      areaAShare: '',
      approvalStatus: '',
      approvalAuthority: '',
      approvalDate: '',
    });
  });
});

describe('table labels', () => {
  it('names the area, with the share of a distributed enterprise', () => {
    expect(developmentAreaLabel(null)).toBe('-');
    expect(developmentAreaLabel('AREA_A')).toBe('Development area A');
    expect(developmentAreaLabel('DISTRIBUTED', 40)).toBe(
      'Distributed enterprise (מפעל מבוזר), 40% in area A',
    );
    expect(developmentAreaLabel('DISTRIBUTED')).toBe('Distributed enterprise (מפעל מבוזר)');
  });

  it('names the approval with the authority and date of a received one', () => {
    expect(approvalLabel({})).toBe('-');
    expect(approvalLabel({ approvalStatus: 'NONE' })).toBe('None (לא)');
    expect(approvalLabel({ approvalStatus: 'REQUESTED' })).toBe('Requested (הוגשה בקשה)');
    expect(
      approvalLabel({
        approvalStatus: 'RECEIVED',
        approvalAuthority: 'MANAGERS_APPROVAL',
        approvalDate: '2022-02-02',
      }),
    ).toBe("Received (כן), Managers' approval (אישור מנהלים), 2022-02-02");
    expect(approvalLabel({ approvalStatus: 'RECEIVED' })).toBe('Received (כן)');
  });
});

describe('labels', () => {
  it('names a regime and formats the year range', () => {
    expect(regimeLabel('BENEFITED_ENTERPRISE')).toContain('Benefited enterprise');
    expect(formatYearRange(2020, 2022)).toBe('2020–2022');
    expect(formatYearRange(2020, null)).toBe('2020–');
  });
});
