import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Form1322Sheet_form$key } from '../../../../../relay/__generated__/Form1322Sheet_form.graphql.js';
import type { Form1322Sheet_report$key } from '../../../../../relay/__generated__/Form1322Sheet_report.graphql.js';
import type { Form1325Sheets_form$key } from '../../../../../relay/__generated__/Form1325Sheets_form.graphql.js';
import type { Form1325Sheets_report$key } from '../../../../../relay/__generated__/Form1325Sheets_report.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { click, typeInto } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Report1322EditingContext, type Report1322Editing } from '../editing-context.js';
import { Form1322Sheet } from '../form-1322-sheet.js';
import { Form1325Sheets } from '../form-1325-sheets.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

const { selects } = vi.hoisted(() => ({ selects: [] as ((value: string) => void)[] }));

// Radix's select needs layout the test DOM does not have. The stand-in keeps the handler of each
// select, in the order they render, so a test can choose from one.
vi.mock('../../../../ui/select.js', () => ({
  Select: ({
    children,
    onValueChange,
  }: {
    children: ReactNode;
    onValueChange: (value: string) => void;
  }) => {
    selects.push(onValueChange);
    return <div>{children}</div>;
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

/** A made-up company's forms: every name and amount here is invented */
const reportFixture = {
  year: 2025,
  status: 'DRAFT',
  companyName: 'חברה לדוגמה בע"מ',
  taxFileNumber: '515000000',
  taxRate: 23,
};

const lineFixture = (index: number, over: Record<string, unknown> = {}) => ({
  id: `line-${index}`,
  rowId: `row-${index}`,
  saleId: `sale-${index}`,
  security: `Made-up fund ${index}`,
  boughtBeforeListing: false,
  quantity: 100,
  purchaseDate: '2024-02-01',
  originalPrice: 1010,
  indexRatio: 1.05,
  adjustedPrice: 1061,
  saleDate: '2025-03-10',
  consideration: 1584,
  realGain: 523,
  loss: 0,
  overridden: [],
  saleOverridden: [],
  ...over,
});

const formFixture = (over: Record<string, unknown> = {}) => ({
  key: 'LOCAL-H1',
  foreignAsset: false,
  period: 'H1',
  transactionSymbol: 65,
  soldToRelatedParty: false,
  boughtFromRelatedParty: false,
  reit: false,
  withholdingAccounts: [],
  forms867Count: null,
  gain: 5230,
  currentLossOffset: 1000,
  carriedLossOffset: 0,
  otherCapitalLossOffset: 0,
  businessLossOffset: 0,
  taxableIncome: 4230,
  salesTotal: 6400,
  lossesCarriedForward: 250,
  totalRealGain: 5230,
  totalLoss: 1250,
  overridden: ['33'],
  rows: [lineFixture(1)],
  ...over,
});

const render1322 = (over: Record<string, unknown> = {}, editing: Report1322Editing | null = null) =>
  render(
    <Report1322EditingContext.Provider value={editing}>
      <Form1322Sheet
        report={fragmentKey<Form1322Sheet_report$key>(reportFixture)}
        form={fragmentKey<Form1322Sheet_form$key>(formFixture(over))}
        number={2}
        breakBefore={false}
      />
    </Report1322EditingContext.Provider>,
  );

const render1325 = (
  over: Record<string, unknown> = {},
  { report = {}, editing = null }: { report?: object; editing?: Report1322Editing | null } = {},
) =>
  render(
    <Report1322EditingContext.Provider value={editing}>
      <Form1325Sheets
        report={fragmentKey<Form1325Sheets_report$key>({ ...reportFixture, ...report })}
        form={fragmentKey<Form1325Sheets_form$key>(formFixture(over))}
      />
    </Report1322EditingContext.Provider>,
  );

const inPopover = (testId: string) => byTestId(document.body, testId);

afterEach(() => {
  cleanup();
  selects.length = 0;
  vi.restoreAllMocks();
});

describe('Form1322Sheet', () => {
  it('prints the company column of part ג, and leaves the individual’s rates empty', async () => {
    const el = await render1322();
    const lines = [...byTestId(el, 'part-income').querySelectorAll('tbody tr')].map(line =>
      [...line.querySelectorAll('td')].map(cell => cell.textContent),
    );
    // the field number and the amount of each rate: 15%, 20%, the company's, 30%, 35%
    expect(lines[0]).toEqual(['12', '', '10', '', '13', '5,230', '48', '', '44', '']);
    expect(lines.map(line => line[5])).toEqual(['5,230', '1,000', '0', '0', '0', '4,230']);
    expect(byTestId(el, 'form:LOCAL-H1:56').textContent).toBe('6,400');
    expect(byTestId(el, 'form:LOCAL-H1:lossesCarriedForward').textContent).toBe('250');
  });

  it('ticks the half-year of sales no tax was withheld on', async () => {
    const el = await render1322();
    const ticked = [...byTestId(el, 'part-sales').querySelectorAll('[data-checked="true"]')].map(
      tick => tick.textContent,
    );
    expect(ticked).toEqual([
      '☑ לא',
      '☑ בבעלותי',
      '☑ לא',
      '☑ לא',
      '☑ לא',
      '☑ לא נוכה מס במקור:',
      '☑ הרווחים ממכירות בתקופה שבין ינואר ליוני 2025',
    ]);
    expect(byTestId(el, 'part-transmitter').textContent).toContain('65');
  });

  it('lists the accounts tax was withheld in, two to a line', async () => {
    const accounts = [1, 2, 3, 4, 5].map(accountNumber => ({
      bankNumber: 12,
      branchNumber: 600,
      accountNumber,
    }));
    const el = await render1322({
      key: 'LOCAL-WITHHELD',
      period: 'WITHHELD',
      withholdingAccounts: accounts,
      forms867Count: 1,
    });
    const lines = [...byTestId(el, 'part-accounts').querySelectorAll('tbody tr')];
    expect(lines).toHaveLength(3);
    expect(lines[2]!.textContent).toBe('בנק הפועלים6005');
    expect(byTestId(el, 'form:LOCAL-WITHHELD:forms867Count').textContent).toBe('1');
  });

  it('marks a typed value, and offers no editing when the forms are read-only', async () => {
    const el = await render1322();
    const typed = [...el.querySelectorAll('[data-testid="typed-mark"]')];
    expect(typed.map(mark => mark.parentElement!.dataset['testid'])).toEqual(['form:LOCAL-H1:33']);
    expect(el.querySelector('[data-testid="cell-edit"]')).toBeNull();
  });

  it('saves a typed amount, refuses one the form cannot hold, and clears a typed one', async () => {
    const saveCells = vi.fn<Report1322Editing['saveCells']>().mockResolvedValue(true);
    const el = await render1322({}, { saving: false, saveCells });
    const cell = (cellId: string) => el.querySelector(`[data-cell="${cellId}"]`)!;
    const open = (cellId: string) => click(cell(cellId));

    await open('form:LOCAL-H1:63');
    const input = inPopover('cell-form').querySelector('input')!;
    await typeInto(input, '-3');
    await click(inPopover('cell-save'));
    expect(inPopover('cell-error').textContent).not.toBe('');
    expect(saveCells).not.toHaveBeenCalled();
    // nothing was typed on this cell, so there is nothing to put back
    expect(document.body.querySelector('[data-testid="cell-clear"]')).toBeNull();

    await typeInto(input, '1,200');
    await click(inPopover('cell-save'));
    expect(saveCells).toHaveBeenLastCalledWith([{ cellId: 'form:LOCAL-H1:63', value: '1200' }]);
    // the popover gives the focus back on a timer, which would close another one opened before it
    await vi.waitFor(() => expect(document.activeElement).toBe(cell('form:LOCAL-H1:63')));

    await open('form:LOCAL-H1:33');
    await click(inPopover('cell-clear'));
    expect(saveCells).toHaveBeenLastCalledWith([{ cellId: 'form:LOCAL-H1:33', value: null }]);
  });
});

describe('Form1325Sheets', () => {
  it('prints a line per purchase, and the totals, on ten-line landscape sheets', async () => {
    const el = await render1325({
      rows: Array.from({ length: 12 }, (_, index) => lineFixture(index + 1)),
    });
    const sheets = [...el.querySelectorAll<HTMLElement>('article')];
    expect(
      sheets.map(sheet => sheet.querySelectorAll('[data-testid="form-1325-line"]').length),
    ).toEqual([10, 2]);
    for (const sheet of sheets) {
      expect(sheet.className).toContain('print:[page:form1325]');
      expect(sheet.querySelectorAll('tbody tr')).toHaveLength(10);
    }
    expect(sheets[1]!.querySelector('tbody td')!.textContent).toBe('11');
    // the totals are the form's, so only the last sheet has them
    expect(sheets[0]!.querySelector('[data-testid="form-1325-totals"]')).toBeNull();
    expect(byTestId(sheets[0]!, 'form-1325-continues').textContent).toBe('המשך בדף הבא');
    expect(byTestId(sheets[1]!, 'form-1325-totals').textContent).toBe(
      'סה״כ רווח הון/הפסד הון5,2301,250סכום מכירות6,400',
    );
  });

  it('prints the figures of a line in the order of the form', async () => {
    const el = await render1325();
    const cells = [...byTestId(el, 'form-1325-line').querySelectorAll('td')];
    expect(cells.map(cell => cell.textContent)).toEqual([
      '1',
      'Made-up fund 1',
      '',
      '100',
      '1/2/2024',
      '1,010',
      '1.0500',
      '1,061',
      '10/3/2025',
      '1,584',
      '523',
      '0',
    ]);
    expect(el.querySelector('thead')!.textContent).toContain('23%');
  });

  it('shows a figure that is not known as a question mark that does not print', async () => {
    const el = await render1325({
      rows: [lineFixture(1, { originalPrice: null, adjustedPrice: null })],
    });
    const mark = byTestId(el, 'row:row-1:originalPrice').querySelector('span')!;
    expect(mark.textContent).toBe('?');
    expect(mark.className).toContain('print:hidden');
  });

  it('carries the draft mark until the forms are final', async () => {
    const draft = await render1325();
    expect(draft.querySelector('[data-testid="draft-mark"]')).not.toBeNull();
    cleanup();
    const final = await render1325({}, { report: { status: 'FINAL' } });
    expect(final.querySelector('[data-testid="draft-mark"]')).toBeNull();
  });

  it('lets a person choose the form a sale goes on, and saves only what changed', async () => {
    const saveCells = vi.fn<Report1322Editing['saveCells']>().mockResolvedValue(true);
    const el = await render1325(
      { rows: [lineFixture(1, { saleOverridden: ['withheld'] })] },
      { editing: { saving: false, saveCells } },
    );
    expect(byTestId(el, 'sale:sale-1').querySelector('[data-testid="typed-mark"]')).not.toBeNull();
    await click(el.querySelector('[data-cell="sale:sale-1"]')!);
    expect(inPopover('sale-form').textContent).toContain('Made-up fund 1');
    expect(inPopover('sale-save').hasAttribute('disabled')).toBe(true);

    // the withholding, typed before, goes back to the rule; the foreign asset is left alone
    await act(async () => selects.at(-2)!('COMPUTED'));
    await click(inPopover('sale-save'));
    expect(saveCells).toHaveBeenCalledWith([{ cellId: 'sale:sale-1:withheld', value: null }]);
  });
});
