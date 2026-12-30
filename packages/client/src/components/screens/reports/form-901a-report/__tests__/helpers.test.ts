import { describe, expect, it } from 'vitest';
import {
  DevelopmentArea,
  Report901aForm908Status,
  Report901aIssueSeverity,
  Report901aRowKind,
} from '../../../../../gql/schema-types.js';
import {
  buildFormTable,
  checkbox,
  countErrors,
  form901aFileName,
  formatFormAmount,
  formatFormDate,
  formatFormPercent,
  groupIssues,
  headerBoxes,
  resolveForm901aYear,
  selectableForm901aYears,
  type FormRowInput,
} from '../helpers.js';

const row = (
  id: string,
  kind: Report901aRowKind,
  revenue: number,
  sharePercent: number,
  extra: Partial<FormRowInput> = {},
): FormRowInput => ({ id, kind, revenue: { raw: revenue }, sharePercent, ...extra });

const market = (code: string, revenue: number, share: number, mark = false) =>
  row(code, Report901aRowKind.Market, revenue, share, {
    marketCode: code,
    marketName: `שוק ${code}`,
    markOnForm: mark,
  });

describe('years', () => {
  const today = new Date(2026, 11, 6);

  it('lists the years from the current one back to 2011', () => {
    const years = selectableForm901aYears(today, { firstYear: 2000 });
    expect(years[0]).toBe(2026);
    expect(years.at(-1)).toBe(2011);
    expect(years).toHaveLength(16);
  });

  it("starts at the business's first year when it is later than the form's", () => {
    expect(selectableForm901aYears(today, { firstYear: 2023 })).toEqual([2026, 2025, 2024, 2023]);
    // a business set up ahead of time still gets the current year
    expect(selectableForm901aYears(today, { firstYear: 2030 })).toEqual([2026]);
  });

  it('keeps the selected year listed outside the range', () => {
    expect(selectableForm901aYears(today, { firstYear: 2025, selectedYear: 2020 })).toEqual([
      2026, 2025, 2024, 2023, 2022, 2021, 2020,
    ]);
  });

  it('takes a covered ?year= and otherwise the previous year', () => {
    expect(resolveForm901aYear('2023', today)).toBe(2023);
    expect(resolveForm901aYear('2011', today)).toBe(2011);
    expect(resolveForm901aYear('2010', today)).toBe(2025);
    expect(resolveForm901aYear('2027', today)).toBe(2025);
    expect(resolveForm901aYear('abc', today)).toBe(2025);
    expect(resolveForm901aYear(null, today)).toBe(2025);
  });

  it('names the PDF after the year', () => {
    expect(form901aFileName(2024)).toBe('form-901a-2024');
  });
});

describe('formatting', () => {
  it('formats whole shekels with thousands separators and no currency sign', () => {
    expect(formatFormAmount(1234567.4)).toBe('1,234,567');
    expect(formatFormAmount(0)).toBe('0');
    expect(formatFormAmount(-1500)).toBe('−1,500');
  });

  it('formats shares as percents with 2 decimals', () => {
    expect(formatFormPercent(12.3)).toBe('12.30%');
    expect(formatFormPercent(100)).toBe('100.00%');
    expect(formatFormPercent(0)).toBe('0.00%');
  });

  it('formats dates as D/M/YYYY', () => {
    expect(formatFormDate('2024-03-07')).toBe('7/3/2024');
    expect(formatFormDate('whenever')).toBe('whenever');
  });

  it('renders tick boxes', () => {
    expect(checkbox(true)).toBe('☑');
    expect(checkbox(false)).toBe('☐');
    expect(checkbox(null)).toBe('☐');
  });
});

describe('buildFormTable', () => {
  const israel = row('il', Report901aRowKind.Israel, 400_000, 40);
  const other = row('other', Report901aRowKind.OtherMarkets, 50_000, 5);

  it('lays out the 7 lines with blank slots for the free market lines', () => {
    const table = buildFormTable([israel, market('USA', 450_000, 45, true), other], 900_000);

    expect(table.israel).toMatchObject({ number: 1, label: 'ישראל', box: null, revenue: 400_000 });
    expect(table.markets.map(line => line.number)).toEqual([2, 3, 4, 5]);
    expect(table.markets[0]).toMatchObject({
      label: 'שוק USA',
      box: { checked: true },
      revenue: 450_000,
      sharePercent: 45,
    });
    expect(table.markets.slice(1).every(line => line.label === null)).toBe(true);
    expect(table.extraMarkets).toBe(0);
    expect(table.otherMarkets).toMatchObject({ number: 6, label: 'שווקים אחרים', revenue: 50_000 });
    expect(table.total).toEqual({ revenue: 900_000, sharePercent: 100 });
  });

  it('keeps the order the server sent and falls back to the market code for a name', () => {
    const table = buildFormTable(
      [
        israel,
        row('x', Report901aRowKind.Market, 1, 1, { marketCode: 'DEU', marketName: null }),
        other,
      ],
      2,
    );
    expect(table.markets[0]).toMatchObject({ label: 'DEU', box: { checked: null } });
  });

  it('keeps every market beyond the fourth, unnumbered', () => {
    const markets = ['A', 'B', 'C', 'D', 'E', 'F'].map((code, i) => market(code, 100 - i, 10));
    const table = buildFormTable([israel, ...markets, other], 1000);

    expect(table.markets).toHaveLength(6);
    expect(table.markets.map(line => line.number)).toEqual([2, 3, 4, 5, null, null]);
    expect(table.markets.map(line => line.label)).toEqual(markets.map(m => m.marketName));
    expect(table.extraMarkets).toBe(2);
    expect(table.otherMarkets.number).toBe(6);
  });

  it('shows Israel and the other markets as zero when the server sent none', () => {
    const table = buildFormTable([], 0);
    expect(table.israel).toMatchObject({ revenue: 0, sharePercent: 0 });
    expect(table.otherMarkets).toMatchObject({
      revenue: 0,
      sharePercent: 0,
      box: { checked: null },
    });
    expect(table.markets).toHaveLength(4);
  });

  it('takes the other-markets box from the server: ticked, unticked, or undecided', () => {
    const boxOf = (markOnForm: boolean | null) =>
      buildFormTable([israel, { ...other, markOnForm }], 1).otherMarkets.box;
    expect(boxOf(true)).toEqual({ checked: true });
    expect(boxOf(false)).toEqual({ checked: false });
    expect(boxOf(null)).toEqual({ checked: null });
  });

  it('keeps an undecided market box (unknown population) apart from an unticked one', () => {
    const table = buildFormTable(
      [
        israel,
        row('x', Report901aRowKind.Market, 1, 1, { marketCode: 'XXX', markOnForm: null }),
        market('USA', 1, 1, false),
        other,
      ],
      2,
    );
    expect(table.markets[0]).toMatchObject({ box: { checked: null } });
    expect(table.markets[1]).toMatchObject({ box: { checked: false } });
  });

  it('leaves the total share out when there is no revenue', () => {
    expect(buildFormTable([], 0).total).toEqual({ revenue: 0, sharePercent: null });
    expect(buildFormTable([israel, other], 450_000).total.sharePercent).toBe(100);
  });
});

describe('headerBoxes', () => {
  it('ticks "not obliged" for NOT_REQUIRED', () => {
    expect(headerBoxes({ form908Status: Report901aForm908Status.NotRequired }).form908).toEqual({
      notRequired: true,
      filed: false,
      filedOn: null,
    });
  });

  it('ticks "yes" with the date for FILED', () => {
    expect(
      headerBoxes({
        form908Status: Report901aForm908Status.Filed,
        form908FiledOn: '2025-02-01',
      }).form908,
    ).toEqual({ notRequired: false, filed: true, filedOn: '2025-02-01' });
  });

  it('leaves both unticked for MISSING', () => {
    expect(headerBoxes({ form908Status: Report901aForm908Status.Missing }).form908).toEqual({
      notRequired: false,
      filed: false,
      filedOn: null,
    });
  });

  it('ticks the development area', () => {
    const status = { form908Status: Report901aForm908Status.Missing };
    expect(
      headerBoxes({ ...status, developmentArea: DevelopmentArea.AreaA }).developmentArea,
    ).toEqual({ areaA: true, other: false });
    expect(
      headerBoxes({ ...status, developmentArea: DevelopmentArea.Other }).developmentArea,
    ).toEqual({ areaA: false, other: true });
    expect(headerBoxes({ ...status, developmentArea: null }).developmentArea).toEqual({
      areaA: false,
      other: false,
    });
  });

  it('ticks both development area boxes for a distributed enterprise', () => {
    const status = { form908Status: Report901aForm908Status.Missing };
    expect(
      headerBoxes({ ...status, developmentArea: DevelopmentArea.Distributed }).developmentArea,
    ).toEqual({ areaA: true, other: true });
  });
});

describe('issues', () => {
  const issue = (id: string, severity: Report901aIssueSeverity) => ({
    id,
    code: id,
    severity,
    message: id,
  });
  const issues = [
    issue('i1', Report901aIssueSeverity.Info),
    issue('w1', Report901aIssueSeverity.Warning),
    issue('e1', Report901aIssueSeverity.Error),
    issue('e2', Report901aIssueSeverity.Error),
  ];

  it('groups by severity, errors first, leaving empty groups out', () => {
    expect(groupIssues(issues).map(group => [group.severity, group.issues.map(i => i.id)])).toEqual(
      [
        [Report901aIssueSeverity.Error, ['e1', 'e2']],
        [Report901aIssueSeverity.Warning, ['w1']],
        [Report901aIssueSeverity.Info, ['i1']],
      ],
    );
    expect(groupIssues(issues.slice(0, 1)).map(group => group.severity)).toEqual([
      Report901aIssueSeverity.Info,
    ]);
    expect(groupIssues([])).toEqual([]);
  });

  it('counts the errors', () => {
    expect(countErrors(issues)).toBe(2);
    expect(countErrors([])).toBe(0);
  });
});
