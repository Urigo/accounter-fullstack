import { describe, expect, it } from 'vitest';
import type { StatementsSettings } from '../settings.helper.js';
import { buildStatements } from '../statements-builder.helper.js';
import { input, itemOf, settings } from './statements-fixture.js';

const notesCheck = (changed: StatementsSettings, year?: number) =>
  buildStatements(
    input({ settings: changed, ...(year === undefined ? {} : { year }) }),
  ).checks.find(({ key }) => key === 'notes-reviewed')!;

describe('the variables of the short texts', () => {
  const withVariables = (): StatementsSettings => {
    const changed = settings();
    changed.statements.balanceSheet[0]!.label = 'נכסים {{year}}';
    itemOf(changed, 'balanceSheet', 'cash').label = 'מזומנים ליום {{periodEnd}}';
    itemOf(changed, 'balanceSheet', 'creditors').noteRows![0]!.label = 'עובדים {{year}}';
    itemOf(changed, 'balanceSheet', 'capital').label = 'הון של {{company}}';
    changed.retainedEarnings!.title = 'תנועה בשנת {{year}}';
    changed.retainedEarnings!.labels.opening = 'יתרה ליום {{priorPeriodEnd}}';
    changed.notes[0]!.title = 'כללי {{year}}';
    changed.auditorReport.title = 'דוח המבקר לשנת {{year}}';
    changed.titles = { balanceSheet: 'מאזן ליום {{periodEnd}}' };
    changed.texts = { integralNotesLine: 'הביאורים לשנת {{year}} הם חלק מהדוחות.' };
    changed.priorOverrides = { cash: { amount: 5, remark: 'סווג מחדש בשנת {{year}}' } };
    return changed;
  };

  it('are filled in everything that prints', () => {
    const typed = withVariables();
    const model = buildStatements(input({ settings: typed }));
    const labels = new Map(model.balanceSheet.rows.map(row => [row.key, row.label]));
    expect(labels.get('currentAssetsHeading')).toBe('נכסים 2025');
    expect(labels.get('cash')).toBe('מזומנים ליום 31 בדצמבר 2025');
    expect(labels.get('capital')).toBe('הון של Example Software Ltd');
    expect(model.retainedEarnings!.title).toBe('תנועה בשנת 2025');
    expect(model.retainedEarnings!.rows[0]!.label).toBe('יתרה ליום 31 בדצמבר 2024');
    expect(model.notes[0]!.title).toBe('כללי 2025');
    expect(model.auditorReport!.title).toBe('דוח המבקר לשנת 2025');
    expect(model.titles.balanceSheet).toBe('מאזן ליום 31 בדצמבר 2025');
    expect(model.contents.map(({ title }) => title)).toContain('מאזן ליום 31 בדצמבר 2025');
    expect(model.integralNotesLine).toBe('הביאורים לשנת 2025 הם חלק מהדוחות.');
    expect(model.footnotes).toEqual([{ marker: '1', text: 'סווג מחדש בשנת 2025' }]);
    expect(JSON.stringify(model)).toContain('עובדים 2025');
    expect(JSON.stringify(model)).not.toContain('{{');
    // the settings themselves stay as they were typed
    expect(typed).toEqual(withVariables());
  });

  it('follow the year when the same settings are used for the next one', () => {
    const model = buildStatements(input({ settings: withVariables(), year: 2026 }));
    expect(model.titles.balanceSheet).toBe('מאזן ליום 31 בדצמבר 2026');
    expect(model.notes[0]!.title).toBe('כללי 2026');
  });

  it('change no figure', () => {
    const figures = (from: StatementsSettings) =>
      buildStatements(input({ settings: from })).balanceSheet.rows.map(row => [
        row.key,
        row.current?.text,
      ]);
    expect(figures(withVariables())).toEqual(figures(settings()));
  });

  it('fail notes-reviewed where one that prints has no value, naming the text', () => {
    const changed = settings();
    itemOf(changed, 'balanceSheet', 'cash').label = 'מזומנים {{when}}';
    changed.titles = { document: 'דוחות {{yaer}}' };
    // left out of the document: nothing was booked under it
    itemOf(changed, 'balanceSheet', 'fixedAssets').label = 'רכוש {{hidden}}';
    expect(notesCheck(changed)).toMatchObject({
      status: 'FAIL',
      details: [
        'The text "דוחות {{yaer}}" uses {{yaer}}, which has no value.',
        'The text "מזומנים {{when}}" uses {{when}}, which has no value.',
      ],
    });
  });
});

describe('years typed by hand', () => {
  it('are listed as information, by the place they are in', () => {
    const changed = settings();
    changed.notes[0]!.blocks = [
      { type: 'text', body: 'החברה נוסדה בשנת 2019. היתרות ליום 31.12.2024 ולשנת {{priorYear}}.' },
    ];
    changed.notes[4]!.blocks.push({
      type: 'table',
      columns: ['שנה', 'שיעור'],
      rows: [
        ['2024', '23%'],
        ['2025', '23%'],
      ],
    });
    changed.auditorReport.body = 'ביקרנו את הדוחות לשנת 2024.';
    itemOf(changed, 'balanceSheet', 'cash').label = 'מזומנים 2024';
    expect(notesCheck(changed)).toMatchObject({
      status: 'INFO',
      details: [
        'The note "כללי" names 31.12.2024, 2019, typed by hand.',
        'The note "מיסים על הכנסה" names 2024, typed by hand.',
        `The auditor's report names 2024, typed by hand.`,
        'The text "מזומנים 2024" names 2024, typed by hand.',
      ],
    });
  });

  it('show up once the settings are copied to the next year', () => {
    const changed = settings();
    changed.titles = { balanceSheet: 'מאזן לשנת 2025' };
    expect(notesCheck(changed).status).toBe('PASS');
    expect(notesCheck(changed, 2026)).toMatchObject({
      status: 'INFO',
      details: ['The text "מאזן לשנת 2025" names 2025, typed by hand.'],
    });
  });

  it('are not looked for in what does not print, nor in variables', () => {
    const changed = settings();
    itemOf(changed, 'balanceSheet', 'fixedAssets').label = 'רכוש 2024';
    changed.notes[3]!.title = 'רכוש קבוע 2024';
    changed.titles = { balanceSheet: 'מאזן {{priorYear}}' };
    expect(notesCheck(changed)).toMatchObject({ status: 'PASS', details: [] });
  });
});
