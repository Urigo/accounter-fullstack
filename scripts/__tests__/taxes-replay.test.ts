import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';
import { compareData, compareOutcome, compareSides } from '../taxes-replay/compare.js';
import { fitQuery } from '../taxes-replay/fit-query.js';
import {
  formatDifference,
  renderHtml,
  renderText,
  summarizeComparisons,
} from '../taxes-replay/format.js';
import {
  periodsBetween,
  REPORTS,
  selectReports,
  stabilizePcn874,
  stabilizeUniformFormat,
} from '../taxes-replay/reports.js';
import { splitTextFields } from '../taxes-replay/snapshot.js';
import type { Meta, ReportOutcome } from '../taxes-replay/types.js';

const amount = (raw: number) => ({ raw, currency: 'ILS' });

const outcome = (overrides: Partial<ReportOutcome> = {}): ReportOutcome => ({
  ownerId: 'owner-1',
  report: 'vat',
  period: '2025-03',
  status: 'ok',
  message: null,
  data: { vatReport: { summary: { totalVat: amount(100) } } },
  skippedFields: [],
  milliseconds: 1,
  ...overrides,
});

describe('compareData', () => {
  it('finds nothing in equal data, whatever order the rows come in', () => {
    const rows = [
      { code: 1000, amount: 5 },
      { code: 1010, amount: 7 },
    ];
    expect(compareData({ form: { lines: rows } }, { form: { lines: rows.toReversed() } })).toEqual(
      [],
    );
  });

  it('reports a changed figure with both values and the difference', () => {
    const base = { vatReport: { summary: { totalVat: amount(1700), inputsCount: 4 } } };
    const head = { vatReport: { summary: { totalVat: amount(1800), inputsCount: 4 } } };
    expect(compareData(base, head)).toEqual([
      { path: 'summary.totalVat', kind: 'changed', base: 1700, head: 1800, delta: 100 },
    ]);
  });

  it('treats amounts that differ in their last bits as the same', () => {
    expect(compareData({ r: { total: amount(0.1 + 0.2) } }, { r: { total: amount(0.3) } })).toEqual(
      [],
    );
  });

  it('matches form lines by their code, so an added line leaves the others unchanged', () => {
    const base = { form: { lines: [{ code: 1000, label: 'Sales', amount: 50 }] } };
    const head = {
      form: {
        lines: [
          { code: 1010, label: 'Local sales', amount: 20 },
          { code: 1000, label: 'Sales', amount: 70 },
        ],
      },
    };
    expect(compareData(base, head)).toEqual([
      { path: 'lines[1000 Sales].amount', kind: 'changed', base: 50, head: 70, delta: 20 },
      {
        path: 'lines[1010 Local sales]',
        kind: 'only_head',
        base: undefined,
        head: 'code=1010, label=Local sales, amount=20',
        delta: null,
      },
    ]);
  });

  it('uses the row keys a report names, nested ones included, and shows the row by name', () => {
    const row = (id: string, name: string, total: number) => ({
      business: { id, name },
      total: amount(total),
    });
    const id = '00000000-0000-4000-8000-000000000001';
    const differences = compareData(
      { trial: { rows: [row(id, 'Dummy Supplier', 10)] } },
      { trial: { rows: [row(id, 'Dummy Supplier', 15)] } },
      { rowKeys: { 'trial.rows': ['business.id'] } },
    );
    expect(differences).toEqual([
      { path: 'rows[Dummy Supplier 00000000].total', kind: 'changed', base: 10, head: 15, delta: 5 },
    ]);
  });

  it('falls back to the next key when a row has no value for the first', () => {
    const differences = compareData(
      { r: { income: [{ documentId: null, chargeId: 'c1', vat: 1 }] } },
      { r: { income: [{ documentId: null, chargeId: 'c1', vat: 2 }] } },
      { rowKeys: { 'r.income': ['documentId', 'chargeId'] } },
    );
    expect(differences.map(difference => difference.path)).toEqual(['income[c1].vat']);
  });

  it('compares rows with nothing to tell them apart by as a set', () => {
    const issue = (message: string) => ({ severity: 'ERROR', message });
    const differences = compareData(
      { r: { issues: [issue('No address'), issue('No phone')] } },
      { r: { issues: [issue('No phone'), issue('No bank account')] } },
    );
    expect(differences).toEqual([
      {
        path: 'issues',
        kind: 'only_base',
        base: 'severity=ERROR, message=No address',
        head: undefined,
        delta: null,
      },
      {
        path: 'issues',
        kind: 'only_head',
        base: undefined,
        head: 'severity=ERROR, message=No bank account',
        delta: null,
      },
    ]);
  });

  it('keeps two rows with the same key apart', () => {
    const rows = [
      { code: 'A', amount: 1 },
      { code: 'A', amount: 2 },
    ];
    expect(compareData({ r: { rows } }, { r: { rows } })).toEqual([]);
    expect(
      compareData({ r: { rows } }, { r: { rows: [rows[0], { code: 'A', amount: 3 }] } }).map(
        difference => difference.path,
      ),
    ).toEqual(['rows[A #2].amount']);
  });

  it('compares lists of references and of plain values as sets', () => {
    const differences = compareData(
      { r: { missingInfo: [{ id: 'c1' }, { id: 'c2' }], warnings: ['w1', 'w1'] } },
      { r: { missingInfo: [{ id: 'c2' }, { id: 'c3' }], warnings: ['w1'] } },
    );
    expect(differences).toEqual([
      { path: 'missingInfo', kind: 'only_base', base: 'c1', head: undefined, delta: null },
      { path: 'missingInfo', kind: 'only_head', base: undefined, head: 'c3', delta: null },
      { path: 'warnings', kind: 'only_base', base: 'w1', head: undefined, delta: null },
    ]);
  });

  it('compares files of the same length line by line, and others as sets of lines', () => {
    const options = { lineFields: ['file.content'] };
    expect(
      compareData(
        { file: { content: ['HEADER', 'L0001 100'] } },
        { file: { content: ['HEADER', 'L0001 101'] } },
        options,
      ),
    ).toEqual([
      { path: 'content[line 2]', kind: 'changed', base: 'L0001 100', head: 'L0001 101', delta: null },
    ]);
    expect(
      compareData(
        { file: { content: ['HEADER', 'L0001 100'] } },
        { file: { content: ['HEADER', 'L0001 100', 'L0002 5'] } },
        options,
      ),
    ).toEqual([
      { path: 'content', kind: 'only_head', base: undefined, head: 'L0002 5', delta: null },
    ]);
  });

  it('reports a part that only one side has, in one line', () => {
    expect(compareData({ r: { file: null } }, { r: { file: { name: 'f.txt', size: 3 } } })).toEqual([
      { path: 'file', kind: 'only_head', base: undefined, head: 'name=f.txt, size=3', delta: null },
    ]);
    expect(compareData({ r: null }, { r: null })).toEqual([]);
  });

  it('compares table rows by position', () => {
    expect(
      compareData(
        { r: { tableRows: [['Cost', '100'], ['Total', '100']] } },
        { r: { tableRows: [['Cost', '120'], ['Total', '100']] } },
      ),
    ).toEqual([
      {
        path: 'tableRows[row 1]',
        kind: 'changed',
        base: 'Cost | 100',
        head: 'Cost | 120',
        delta: null,
      },
    ]);
  });

  it('leaves out the fields it is told to ignore', () => {
    expect(
      compareData(
        { r: { rows: [{ code: 1, amount: 1 }] } },
        { r: { rows: [{ code: 1, amount: 1, note: 'new' }] } },
        { ignore: new Set(['r.rows.note']) },
      ),
    ).toEqual([]);
  });
});

describe('compareOutcome', () => {
  it.each([
    ['unchanged', outcome(), outcome()],
    ['changed', outcome(), outcome({ data: { vatReport: { summary: { totalVat: amount(1) } } } })],
    ['broken', outcome(), outcome({ status: 'error', message: 'boom', data: null })],
    ['fixed', outcome({ status: 'error', message: 'boom', data: null }), outcome()],
    [
      'failing',
      outcome({ status: 'error', message: 'boom', data: null }),
      outcome({ status: 'error', message: 'boom', data: null }),
    ],
    [
      'error_changed',
      outcome({ status: 'error', message: 'boom', data: null }),
      outcome({ status: 'error', message: 'bang', data: null }),
    ],
    ['only_head', outcome({ status: 'unavailable', data: null }), outcome()],
    ['only_base', outcome(), outcome({ status: 'unavailable', data: null })],
    [
      'unavailable',
      outcome({ status: 'unavailable', data: null }),
      outcome({ status: 'unavailable', data: null }),
    ],
  ] as const)('is %s', (status, base, head) => {
    expect(compareOutcome(base, head).status).toBe(status);
  });

  it('names the fields only one side has and does not compare them', () => {
    const comparison = compareOutcome(
      outcome({
        data: { vatReport: { summary: { totalVat: amount(100) } } },
        skippedFields: ['vatReport.summary.newTotal', 'vatReport.income(newArgument)'],
      }),
      outcome({ data: { vatReport: { summary: { totalVat: amount(100), newTotal: amount(5) } } } }),
    );
    expect(comparison.status).toBe('unchanged');
    expect(comparison.fieldsOnlyInHead).toEqual([
      'vatReport.summary.newTotal',
      'vatReport.income(newArgument)',
    ]);
    expect(comparison.fieldsOnlyInBase).toEqual([]);
  });
});

describe('compareSides', () => {
  it('pairs the reports of the two sides and keeps those only one side ran', () => {
    const comparisons = compareSides(
      [outcome(), outcome({ period: '2025-04' })],
      [outcome(), outcome({ report: 'pcn874' })],
    );
    expect(comparisons.map(c => [c.report, c.period, c.status])).toEqual([
      ['vat', '2025-03', 'unchanged'],
      ['vat', '2025-04', 'only_base'],
      ['pcn874', '2025-03', 'only_head'],
    ]);
  });
});

describe('fitQuery', () => {
  const schema = buildSchema(`
    input Filter { year: Int! }
    type Amount { raw: Float! }
    type Line { code: Int! amount: Amount! }
    type Report { lines: [Line!]! total: Amount! }
    type Query { report(filters: Filter): Report! }
  `);

  it('sends a query the schema has as it is', () => {
    const fitted = fitQuery(
      schema,
      'query Q($filters: Filter) { report(filters: $filters) { total { raw } } }',
      { filters: { year: 2025 } },
    );
    expect(fitted).toMatchObject({
      available: true,
      skipped: [],
      variables: { filters: { year: 2025 } },
    });
  });

  it('cuts fields, arguments, fragments and input fields the schema lacks, and says which', () => {
    const fitted = fitQuery(
      schema,
      `query Q($filters: Filter, $version: String) {
        report(filters: $filters, version: $version) {
          total { raw currency }
          lines { code label amount { raw } }
          checks { key }
          ... on NewReport { extra }
        }
      }`,
      { filters: { year: 2025, includeDrafts: true }, version: 'DRAFT' },
    );
    if (!fitted.available) {
      throw new Error(fitted.reason);
    }
    expect(fitted.skipped.toSorted()).toEqual([
      '$filters.includeDrafts',
      'report(version)',
      'report.checks',
      'report.lines.label',
      'report.on NewReport',
      'report.total.currency',
    ]);
    expect(fitted.variables).toEqual({ filters: { year: 2025 } });
    expect(fitted.query.replaceAll(/\s+/g, ' ')).toBe(
      'query Q($filters: Filter) { report(filters: $filters) { total { raw } lines { code amount { raw } } } }',
    );
  });

  it('says a report is missing when the schema has no such query', () => {
    expect(fitQuery(schema, 'query Q { newReport(year: 2025) { total } }', {})).toEqual({
      available: false,
      missing: true,
      reason: 'this version has no newReport query',
    });
  });

  it('does not call a query that no longer fits missing', () => {
    const fitted = fitQuery(schema, 'query Q { report(filters: "2025") { total { raw } } }', {});
    expect(fitted).toMatchObject({ available: false, missing: false });
  });

  it('fits every report of the replay to the schema of this checkout without error', () => {
    for (const report of REPORTS) {
      // Parses and prints: a syntax error in a query would throw here.
      const fitted = fitQuery(
        schema,
        report.query,
        report.variables({ ownerId: 'owner-1', year: 2025, month: 3 }),
      );
      expect(fitted, report.key).toMatchObject({ available: false, missing: true });
    }
  });
});

describe('reports', () => {
  it('selects reports by name and refuses unknown ones', () => {
    expect(selectReports('pcn874, vat').map(report => report.key)).toEqual(['vat', 'pcn874']);
    expect(selectReports(undefined)).toBe(REPORTS);
    expect(() => selectReports('vat,nope')).toThrow(/Unknown report "nope"/);
  });

  it('lists the months and years between the first and last activity, within the limits', () => {
    const { years, months } = periodsBetween('2023-11', '2025-02', { fromYear: 2024, toYear: null });
    expect(years).toEqual([2024, 2025]);
    expect(months).toHaveLength(14);
    expect(months[0]).toEqual({ year: 2024, month: 1 });
    expect(months.at(-1)).toEqual({ year: 2025, month: 2 });
    expect(
      periodsBetween('2023-11', '2025-02', { fromYear: null, toYear: 2023 }).months,
    ).toEqual([
      { year: 2023, month: 11 },
      { year: 2023, month: 12 },
    ]);
  });

  it('blanks the day a PCN874 file was made', () => {
    expect(stabilizePcn874('O515000000202503120261229+00000006000\nX515000000')).toBe(
      'O5150000002025031########+00000006000\nX515000000',
    );
  });

  it('blanks the random file id and the start time of a uniform format file', () => {
    const id = '123456789012345';
    const ini = `A000${' '.repeat(5)}${'0'.repeat(15)}515000000${id}${'x'.repeat(334)}202612290627rest`;
    const stable = stabilizeUniformFormat(ini, id);
    expect(stable).toContain(`515000000${'#'.repeat(15)}`);
    expect(stable.endsWith(`${'#'.repeat(12)}rest`)).toBe(true);
    expect(stabilizeUniformFormat(`A100000000001515000000${id}&OF1.31&`, id)).toBe(
      `A100000000001515000000${'#'.repeat(15)}&OF1.31&`,
    );
  });

  it('splits file fields into lines, in lists too', () => {
    expect(
      splitTextFields({ files: [{ content: 'a\r\nb\n' }, { content: null }] }, ['files.content']),
    ).toEqual({ files: [{ content: ['a', 'b'] }, { content: null }] });
  });
});

describe('the printed report', () => {
  const meta: Meta = {
    source: 'dummy_db',
    generatedAt: '2026-01-01T00:00:00.000Z',
    owners: [{ id: '00000000-0000-4000-8000-00000000000a', name: 'Dummy <Ltd>' }],
    reports: ['vat', 'form-6111', 'tax-document'],
    fromYear: null,
    toYear: null,
    base: { ref: 'origin/main', commit: 'a'.repeat(40), restarts: 0, seconds: 10 },
    head: { ref: 'my-branch', commit: 'b'.repeat(40), restarts: 0, seconds: 12 },
  };
  const titles = REPORTS.filter(report => meta.reports.includes(report.key));
  const ownerId = meta.owners[0].id;
  const comparisons = compareSides(
    [
      outcome({ ownerId }),
      outcome({ ownerId, period: '2025-04' }),
      outcome({ ownerId, report: 'form-6111', period: '2024', status: 'error', message: 'No tax rate', data: null }),
      outcome({ ownerId, report: 'form-6111', period: '2025', data: { shaam6111: { lines: [{ code: 1000, amount: 5 }] } } }),
      outcome({ ownerId, report: 'tax-document', period: '2025', status: 'unavailable', data: null }),
    ],
    [
      outcome({ ownerId }),
      outcome({ ownerId, period: '2025-04', data: { vatReport: { summary: { totalVat: amount(118.5) } } } }),
      outcome({ ownerId, report: 'form-6111', period: '2024', status: 'error', message: 'No tax rate', data: null }),
      outcome({ ownerId, report: 'form-6111', period: '2025', status: 'error', message: 'boom', data: null }),
      outcome({ ownerId, report: 'tax-document', period: '2025', data: { taxAdjustmentDocument: { status: 'DRAFT' } } }),
    ],
  );

  it('counts what differs', () => {
    expect(summarizeComparisons(comparisons)).toMatchObject({
      reports: 5,
      different: 3,
      byStatus: { unchanged: 1, changed: 1, failing: 1, broken: 1, only_head: 1 },
    });
  });

  it('prints each business, report and period, with the lines that differ', () => {
    expect(renderText(meta, titles, comparisons, { maxLines: 20 })).toBe(
      [
        'Tax reports of dummy_db',
        '  base  origin/main  aaaaaaaaaa',
        '  head  my-branch  bbbbbbbbbb',
        '',
        'Dummy <Ltd> (00000000)',
        '  VAT report               2 months    1 changed, 1 unchanged',
        '    2025-04  changed (1 line)',
        '      summary.totalVat  base 100  head 118.50  (+18.50)',
        '  Tax adjustment document  1 year      only on head',
        '    2025  only on head',
        '  Form 6111                2 years     1 fails on head, 1 fails on both, the same way',
        '    fails on both (2024): No tax rate',
        '    2025  fails on head: head: boom',
        '',
        '3 of 5 reports differ.',
      ].join('\n'),
    );
  });

  it('keeps an error of several lines under its period', () => {
    const failed = (message: string) =>
      outcome({ ownerId, report: 'form-6111', period: '2024', status: 'error', message, data: null });
    const refusal = 'Problems to fix first: 2\nProblem A\nProblem B';
    const print = (base: string, head: string) =>
      renderText(meta, titles, compareSides([failed(base)], [failed(head)]), { maxLines: 20 });
    expect(print(refusal, refusal)).toContain(
      '    fails on both (2024): Problems to fix first: 2\n      Problem A\n      Problem B\n',
    );
    expect(print('Unexpected error.', refusal)).toContain(
      'head: Problems to fix first: 2\n      Problem A\n      Problem B\n',
    );
  });

  it('cuts a long list of lines and says how many are left', () => {
    const text = renderText(meta, titles, comparisons, { maxLines: 0 });
    expect(text).toContain('… and 1 more (see diff.json)');
    expect(text).not.toContain('summary.totalVat');
  });

  it('says so when nothing differs', () => {
    const same = compareSides([outcome({ ownerId })], [outcome({ ownerId })]);
    expect(renderText(meta, titles, same, { maxLines: 20 })).toContain('No differences in 1 report.');
  });

  it('formats a line that only one side has', () => {
    expect(
      formatDifference({ path: 'lines[1010]', kind: 'only_base', base: 'code=1010', head: undefined, delta: null }),
    ).toBe('lines[1010]  only on base: code=1010');
  });

  it('writes a page with the same content, escaped', () => {
    const html = renderHtml(meta, titles, comparisons, { maxLines: 20 });
    expect(html).toContain('Dummy &lt;Ltd&gt;');
    expect(html).toContain('<code>summary.totalVat</code>');
    expect(html).toContain('+18.50');
    expect(html).toContain('3 of 5 reports differ');
  });
});
