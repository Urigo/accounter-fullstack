import { describe, expect, it } from 'vitest';
import { chargeIdIn } from '../authority-difference.js';
import { parsePeriodsYear, periodLabel } from '../authority-periods.js';
import {
  ACCOUNT_KINDS,
  columnsOf,
  emptyRow,
  emptySnapshotValues,
  exportListText,
  formatFigures,
  formToRowsInput,
  isAccountKind,
  parseAmount,
  parseFigures,
  parseFileTab,
  ROW_TARGETS,
  rowsToForm,
  TABS_OF_KIND,
} from '../helpers.js';

describe('the tabs of a file', () => {
  it('gives every kind of file tabs, ending with its snapshots', () => {
    for (const kind of ACCOUNT_KINDS) {
      expect(TABS_OF_KIND[kind].at(-1)).toBe('snapshots');
    }
    expect(TABS_OF_KIND.COMPANY_RECORD).toEqual(['details', 'snapshots']);
  });

  it('opens the tab the address asks for, or the first one the file has', () => {
    expect(parseFileTab('movements', 'VAT')).toBe('movements');
    expect(parseFileTab(null, 'VAT')).toBe('balance');
    // The registrar record has no balance
    expect(parseFileTab('balance', 'COMPANY_RECORD')).toBe('details');
    expect(parseFileTab('nonsense', 'NATIONAL_INSURANCE')).toBe('balance');
  });

  it('knows a kind of file from any other word', () => {
    expect(isAccountKind('WITHHOLDING')).toBe(true);
    expect(isAccountKind('withholding')).toBe(false);
    expect(isAccountKind(null)).toBe(false);
  });
});

describe('what a person types into a cell', () => {
  it('reads an amount with or without separators', () => {
    expect(parseAmount('1,234.50')).toBe(1234.5);
    expect(parseAmount(' -350 ')).toBe(-350);
    expect(parseAmount('₪ 90')).toBe(90);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('12 shekels')).toBeNull();
  });

  it('reads the figures of a report and writes them back the same', () => {
    const figures = parseFigures('outputTax=1,700, inputTaxOther: 700\ninputTaxEquipment=-0.5');
    expect(figures).toEqual([
      { name: 'outputTax', value: 1700 },
      { name: 'inputTaxOther', value: 700 },
      { name: 'inputTaxEquipment', value: -0.5 },
    ]);
    expect(parseFigures(formatFigures(figures!))).toEqual(figures);
    expect(parseFigures('')).toEqual([]);
    expect(parseFigures('output tax 1700')).toBeNull();
  });
});

describe('the rows of a snapshot', () => {
  const values = (changes: object = {}) => ({ ...emptySnapshotValues('2026-03-31'), ...changes });

  it('offers only the forms the page can hold', () => {
    const form = columnsOf('FILINGS', ['VAT_PERIODIC']).find(column => column.name === 'form');
    expect(form?.options?.map(option => option.value)).toEqual(['VAT_PERIODIC']);
  });

  it('sends only the kinds of rows the page has, without the rows left empty', () => {
    const lines = columnsOf('BALANCE_LINES');
    const { input, problems } = formToRowsInput(
      values({
        printedBalance: '350',
        note: '  ',
        balanceLines: [
          { ...emptyRow(lines), taxYear: '2026', topicLabel: 'Periodic reports', balance: '350.00' },
          emptyRow(lines),
        ],
        // The page holds no movements, so these never leave the form
        events: [{ ...emptyRow(columnsOf('EVENTS')), amount: '12' }],
      }),
      ['BALANCE_LINES'],
      [],
    );
    expect(problems).toEqual([]);
    expect(input).toMatchObject({
      asOfDate: '2026-03-31',
      printedBalance: 350,
      balanceLines: [{ taxYear: 2026, topicLabel: 'Periodic reports', balance: 350 }],
    });
    expect(input.note).toBeUndefined();
    expect(input.events).toBeUndefined();
  });

  it('names the cell that cannot be sent', () => {
    const { problems } = formToRowsInput(
      values({
        events: [
          { ...emptyRow(columnsOf('EVENTS')), valueDate: '15/03/2026', eventLabel: 'Payment' },
        ],
        filings: [{ ...emptyRow(columnsOf('FILINGS')), form: 'VAT_PERIODIC', figures: 'a lot' }],
      }),
      ['EVENTS', 'FILINGS'],
      ['VAT_PERIODIC'],
    );
    expect(problems.map(({ target, row, column }) => [target, row, column])).toEqual([
      ['EVENTS', 0, 'Value date'],
      ['EVENTS', 0, 'Amount'],
      ['FILINGS', 0, 'Figures'],
    ]);
  });

  it('reads a yes or no, a whole number and the figures of a report', () => {
    const { input, problems } = formToRowsInput(
      values({
        filings: [
          {
            ...emptyRow(columnsOf('FILINGS', ['VAT_PERIODIC'])),
            form: 'VAT_PERIODIC',
            periodFrom: '2026-01-01',
            periodTo: '2026-01-31',
            filed: 'true',
            required: 'false',
            daysLate: '3',
            amountDue: '1,000',
            figures: 'outputTax=1700, inputTaxOther=700',
          },
        ],
      }),
      ['FILINGS'],
      ['VAT_PERIODIC'],
    );
    expect(problems).toEqual([]);
    expect(input.filings).toEqual([
      {
        form: 'VAT_PERIODIC',
        periodFrom: '2026-01-01',
        periodTo: '2026-01-31',
        filed: true,
        required: false,
        daysLate: 3,
        amountDue: 1000,
        figures: [
          { name: 'outputTax', value: 1700 },
          { name: 'inputTaxOther', value: 700 },
        ],
      },
    ]);
  });

  it('shows a stored snapshot as it would be typed, and sends it back unchanged', () => {
    const stored = {
      balanceLines: [],
      events: [
        {
          id: 'event-1',
          valueDate: '2026-03-15',
          registrationDate: null,
          eventCode: '21',
          eventLabel: 'Payment',
          meaning: 'PAYMENT',
          period: '2026-02',
          taxYear: 2026,
          topicCode: null,
          topicLabel: null,
          amount: -1000,
          reference: 'REF-1',
        },
      ],
      filings: [
        {
          id: 'filing-1',
          form: 'VAT_PERIODIC',
          periodFrom: '2026-02-01',
          periodTo: '2026-02-28',
          taxYear: null,
          required: null,
          filed: true,
          transmittedAt: null,
          filedAt: '2026-03-15',
          daysLate: null,
          assessmentType: null,
          version: 'ORIGINAL',
          amountDue: 1000,
          figures: [{ name: 'outputTax', value: 1700 }],
          reference: null,
        },
      ],
      notices: [],
      facts: [],
    };
    const targets = ['EVENTS', 'FILINGS'];
    const form = rowsToForm(stored, targets, ['VAT_PERIODIC']);
    expect(form.events[0]).toMatchObject({ valueDate: '2026-03-15', amount: '-1000', topicCode: '' });
    expect(form.filings[0]).toMatchObject({ filed: 'true', required: '', figures: 'outputTax=1700' });

    const { input, problems } = formToRowsInput(values(form), targets, ['VAT_PERIODIC']);
    expect(problems).toEqual([]);
    expect(input.events).toEqual([
      {
        valueDate: '2026-03-15',
        eventCode: '21',
        eventLabel: 'Payment',
        meaning: 'PAYMENT',
        period: '2026-02',
        taxYear: 2026,
        amount: -1000,
        reference: 'REF-1',
      },
    ]);
    expect(input.filings?.[0]).toMatchObject({ filed: true, version: 'ORIGINAL', amountDue: 1000 });
  });

  it('has columns for every kind of rows, with a unique name each', () => {
    for (const target of ROW_TARGETS) {
      const names = columnsOf(target).map(column => column.name);
      expect(names.length).toBeGreaterThan(2);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe('the list of exports to ask for', () => {
  it('groups the pages by file, in the order of the page', () => {
    const text = exportListText([
      { kind: 'INCOME_TAX', title: 'Account status', location: 'Query 137', wholeHistory: false },
      { kind: 'VAT', title: 'Movements', location: 'Account status', wholeHistory: true },
    ]);
    expect(text).toBe(
      [
        'VAT:',
        '- Movements: Account status (every year since the file was opened)',
        '',
        'Income tax:',
        '- Account status: Query 137',
      ].join('\n'),
    );
  });
});

describe('small readers', () => {
  it('names a period by its months', () => {
    expect(periodLabel('2026-01-01', '2026-01-31')).toBe('01/2026');
    expect(periodLabel('2026-01-01', '2026-02-28')).toBe('01–02/2026');
  });

  it('takes a year from the address only when it is one', () => {
    expect(parsePeriodsYear('2025')).toBe(2025);
    expect(parsePeriodsYear('25')).toBeNull();
    expect(parsePeriodsYear('soon')).toBeNull();
    expect(parsePeriodsYear(null)).toBeNull();
  });

  it('finds the id of a charge in its address', () => {
    const id = '0195d2c4-7b1e-7a3c-9f00-5e1d2c3b4a59';
    expect(chargeIdIn(`https://accounter.example/charges/${id.toUpperCase()}?tab=ledger`)).toBe(id);
    expect(chargeIdIn(id)).toBe(id);
    expect(chargeIdIn('charge 12')).toBeNull();
  });
});
