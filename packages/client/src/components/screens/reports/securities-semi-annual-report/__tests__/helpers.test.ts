import { describe, expect, it } from 'vitest';
import {
  SecuritiesCapitalLossOffsetRule,
  SemiAnnualAdvanceNote,
  YearHalf,
} from '../../../../../gql/schema-types.js';
import {
  advanceNoteText,
  capitalLossOffsetInput,
  defaultSemiAnnualFilter,
  formatShekels,
  formatShortDate,
  formatTaxRate,
  lossOffsetKey,
  formatWholeShekels,
  MIN_REPORT_YEAR,
  selectableYears,
  semiAnnualFileName,
  semiAnnualFilterSchema,
  toggleLossOffsetItem,
} from '../helpers.js';

describe('defaultSemiAnnualFilter', () => {
  it("is the year's first half once it has ended", () => {
    expect(defaultSemiAnnualFilter(new Date(2026, 9, 26))).toEqual({
      year: 2026,
      half: YearHalf.H1,
    });
    expect(defaultSemiAnnualFilter(new Date(2026, 6, 1))).toEqual({
      year: 2026,
      half: YearHalf.H1,
    });
  });

  it("is the previous year's second half until then", () => {
    expect(defaultSemiAnnualFilter(new Date(2027, 0, 15))).toEqual({
      year: 2026,
      half: YearHalf.H2,
    });
    expect(defaultSemiAnnualFilter(new Date(2027, 5, 30))).toEqual({
      year: 2026,
      half: YearHalf.H2,
    });
  });
});

describe('selectableYears', () => {
  const today = new Date(2026, 9, 26);

  it("counts back from the current year to the business's first year", () => {
    expect(selectableYears(today, { firstYear: 2024 })).toEqual([2026, 2025, 2024]);
  });

  it('never goes back before the first year the report covers', () => {
    expect(selectableYears(today, { firstYear: 1990 }).at(-1)).toBe(MIN_REPORT_YEAR);
  });

  it('always offers the current year', () => {
    expect(selectableYears(today, { firstYear: 2030 })).toEqual([2026]);
  });

  it('keeps the selected year listed outside the range', () => {
    expect(selectableYears(today, { firstYear: 2025, selectedYear: 2022 })).toEqual([
      2026, 2025, 2024, 2023, 2022,
    ]);
  });
});

describe('semiAnnualFileName', () => {
  it('names the PDF after the year and the half', () => {
    expect(semiAnnualFileName(2026, YearHalf.H1)).toBe('securities-semi-annual-2026-H1');
  });
});

describe('semiAnnualFilterSchema', () => {
  it('accepts a year and a half, with optional losses and company', () => {
    expect(
      semiAnnualFilterSchema.safeParse({
        year: 2026,
        half: YearHalf.H2,
        priorYearsLosses: 1500,
        businessId: '00000000-0000-4000-8000-000000000000',
      }).success,
    ).toBe(true);
    expect(semiAnnualFilterSchema.safeParse({ year: 2026, half: YearHalf.H1 }).success).toBe(true);
  });

  it('rejects negative losses, an unknown half and a year before 2000', () => {
    expect(
      semiAnnualFilterSchema.safeParse({ year: 2026, half: YearHalf.H1, priorYearsLosses: -1 })
        .success,
    ).toBe(false);
    expect(semiAnnualFilterSchema.safeParse({ year: 2026, half: 'H3' }).success).toBe(false);
    expect(semiAnnualFilterSchema.safeParse({ year: 1999, half: YearHalf.H1 }).success).toBe(false);
  });
});

describe('advanceNoteText', () => {
  const figures = {
    periodCapitalLoss: 5000,
    capitalLossOffset: 0,
    firstHalfCapitalLossOffset: 0,
    grossTax: 0,
  };

  it('words every note in Hebrew and English', () => {
    for (const note of Object.values(SemiAnnualAdvanceNote)) {
      expect(advanceNoteText(note, figures).he).toBeTruthy();
      expect(advanceNoteText(note, figures).en).toBeTruthy();
    }
  });

  it("uses the accountant's own sentence for carried-forward losses", () => {
    expect(
      advanceNoteText(SemiAnnualAdvanceNote.CapitalGainsOffsetByCarriedForwardLosses, figures).he,
    ).toBe('הרווחים קוזזו מול הפסדים מועברים ולכן אין חבות מס');
  });

  it('spells out a capital loss, what it offset, and that there is no liability', () => {
    const { en } = advanceNoteText(SemiAnnualAdvanceNote.CapitalLossInPeriod, {
      ...figures,
      capitalLossOffset: 1200,
    });

    expect(en).toBe(
      'The sales of the period ended in a capital loss of ₪ 5,000, offset against ₪ 1,200 of dividend and interest income (s.92(a)(4)), so there is no tax liability',
    );
  });

  it('limits the no-liability claim to the sales when other income is still taxed', () => {
    // also when a foreign tax credit, not the loss, brings the liability to 0
    const { en } = advanceNoteText(SemiAnnualAdvanceNote.CapitalLossInPeriod, {
      ...figures,
      grossTax: 300,
    });

    expect(en).toMatch(/so the sales carry no tax liability$/);
  });

  it("quotes each loss's own offset in the second half", () => {
    // H1 lost 100, H2 lost 10; together they offset 110 of income, the older loss first
    const halfFigures = {
      ...figures,
      periodCapitalLoss: 10,
      capitalLossOffset: 10,
      firstHalfCapitalLossOffset: 100,
    };

    expect(advanceNoteText(SemiAnnualAdvanceNote.CapitalLossInPeriod, halfFigures).en).toBe(
      'The sales of the period ended in a capital loss of ₪ 10, offset against ₪ 10 of dividend and interest income (s.92(a)(4)), so there is no tax liability',
    );
    expect(
      advanceNoteText(SemiAnnualAdvanceNote.CapitalLossOffsetAgainstIncome, halfFigures).en,
    ).toBe(
      'A capital loss of ₪ 100 from the first half of the year was offset against the dividend and interest income (s.92(a)(4))',
    );
  });
});

describe('formatting', () => {
  it('writes dates as the accountant does', () => {
    expect(formatShortDate('2026-06-30')).toBe('30/6/2026');
    expect(formatShortDate('2026-01-01')).toBe('1/1/2026');
  });

  it('writes whole shekels with a true minus sign', () => {
    expect(formatWholeShekels(1234567)).toBe('₪ 1,234,567');
    expect(formatWholeShekels(-56)).toBe('−₪ 56');
    expect(formatWholeShekels(-0.4)).toBe('₪ 0');
  });

  it('writes shekels with agorot', () => {
    expect(formatShekels(1234.5)).toBe('₪ 1,234.50');
    expect(formatShekels(-0.001)).toBe('₪ 0.00');
  });

  it('writes a tax rate as a percentage', () => {
    expect(formatTaxRate(0.23)).toBe('23%');
    expect(formatTaxRate(0.075)).toBe('7.5%');
  });
});

describe('capitalLossOffsetInput', () => {
  it('sends nothing for the default rule', () => {
    expect(capitalLossOffsetInput({})).toBeNull();
    expect(
      capitalLossOffsetInput({
        lossOffsetRule: SecuritiesCapitalLossOffsetRule.NotCoveredByForeignTaxCredit,
      }),
    ).toBeNull();
  });

  it('sends a rule without item ids', () => {
    expect(
      capitalLossOffsetInput({
        lossOffsetRule: SecuritiesCapitalLossOffsetRule.AllTaxableIncome,
        lossOffsetItemIds: ['stale'],
      }),
    ).toEqual({ rule: SecuritiesCapitalLossOffsetRule.AllTaxableIncome });
  });

  it('sends the selected items, none when nothing is selected yet', () => {
    expect(
      capitalLossOffsetInput({ lossOffsetRule: SecuritiesCapitalLossOffsetRule.SelectedItems }),
    ).toEqual({ rule: SecuritiesCapitalLossOffsetRule.SelectedItems, itemIds: [] });
    expect(
      capitalLossOffsetInput({
        lossOffsetRule: SecuritiesCapitalLossOffsetRule.SelectedItems,
        lossOffsetItemIds: ['a'],
      }),
    ).toEqual({ rule: SecuritiesCapitalLossOffsetRule.SelectedItems, itemIds: ['a'] });
  });
});

describe('lossOffsetKey', () => {
  it("selects a record by its execution's id, which a ledger regeneration keeps", () => {
    expect(lossOffsetKey({ id: 'record', chargeId: 'charge', executionId: 'execution' })).toBe(
      'execution',
    );
  });

  it("falls back to its charge's id", () => {
    expect(lossOffsetKey({ id: 'record', chargeId: 'charge', executionId: null })).toBe('charge');
  });
});

describe('toggleLossOffsetItem', () => {
  const filter = {
    year: 2026,
    half: YearHalf.H1,
    lossOffsetRule: SecuritiesCapitalLossOffsetRule.SelectedItems,
    lossOffsetItemIds: ['execution-a'],
  };
  const a = { id: 'record-a', chargeId: 'charge-a', executionId: 'execution-a' };
  const b = { id: 'record-b', chargeId: 'charge-b', executionId: null };

  it('adds an item once, by its execution or charge id', () => {
    expect(toggleLossOffsetItem(filter, b, true).lossOffsetItemIds).toEqual([
      'execution-a',
      'charge-b',
    ]);
    expect(toggleLossOffsetItem(filter, a, true).lossOffsetItemIds).toEqual(['execution-a']);
  });

  it('removes an item by every id that names it', () => {
    expect(toggleLossOffsetItem(filter, a, false).lossOffsetItemIds).toEqual([]);
    expect(
      toggleLossOffsetItem({ ...filter, lossOffsetItemIds: ['record-a', 'charge-a'] }, a, false)
        .lossOffsetItemIds,
    ).toEqual([]);
  });

  it('keeps the selection in the URL filter', () => {
    expect(semiAnnualFilterSchema.parse(toggleLossOffsetItem(filter, b, true))).toEqual({
      ...filter,
      lossOffsetItemIds: ['execution-a', 'charge-b'],
    });
  });

  it('drops the ids the report found no record for, on any toggle', () => {
    const stale = { ...filter, lossOffsetItemIds: ['gone', 'charge-a'] };
    expect(toggleLossOffsetItem(stale, b, true, ['gone']).lossOffsetItemIds).toEqual([
      'charge-a',
      lossOffsetKey(b),
    ]);
    expect(toggleLossOffsetItem(stale, b, false, ['gone']).lossOffsetItemIds).toEqual(['charge-a']);
  });
});
