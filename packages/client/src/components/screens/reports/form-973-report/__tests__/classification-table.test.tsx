import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import {
  ClassificationEditor,
  ClassificationSection,
} from '../classification-table.js';
import type { RndOverrideValue } from '../classification-overrides.js';
import type { ClassificationRowView } from '../parts-bcd.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { buttonByText, click } from './dom.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const CAT = 'cat-920';

// invented vendors and amounts
const ROWS: ClassificationRowView[] = [
  {
    id: 'g-default',
    counterpartyId: 'vendor-1',
    counterpartyName: 'ספק בדיקה א',
    taxCategoryId: CAT,
    taxCategoryName: 'מחקר ופיתוח',
    sortCode: 920,
    amount: 120_000,
    row: 23,
    location: 'ISRAEL',
    qualifying: true,
    source: 'DEFAULT',
    overrideYear: null,
    chargeIds: ['c1', 'c2'],
  },
  {
    id: 'g-inherited',
    counterpartyId: 'vendor-2',
    counterpartyName: 'ספק בדיקה ב',
    taxCategoryId: CAT,
    taxCategoryName: 'מחקר ופיתוח',
    sortCode: 920,
    amount: 45_000,
    row: 22,
    location: 'ABROAD',
    qualifying: false,
    source: 'OVERRIDE',
    overrideYear: 2022,
    chargeIds: ['c3'],
  },
  {
    id: 'g-this-year',
    counterpartyId: null,
    counterpartyName: null,
    taxCategoryId: CAT,
    taxCategoryName: 'מחקר ופיתוח',
    sortCode: 920,
    amount: 9_000,
    row: 20,
    location: 'ISRAEL',
    qualifying: true,
    source: 'OVERRIDE',
    overrideYear: 2024,
    chargeIds: ['c4'],
  },
];

const entry = (chargeId: string, over: Partial<RndOverrideValue> = {}): RndOverrideValue => ({
  chargeId,
  taxCategoryId: CAT,
  row: null,
  location: null,
  qualifying: null,
  ...over,
});

describe('ClassificationSection', () => {
  const renderSection = (editing: Parameters<typeof ClassificationSection>[0]['editing']) =>
    render(
      <MemoryRouter>
        <ClassificationSection rows={ROWS} year={2024} editing={editing} />
      </MemoryRouter>,
    );

  it('lists each group with its amount, row, place, qualifying status and source', async () => {
    const el = await renderSection(null);
    const first = byTestId(el, 'classification-row-g-default');
    expect(first.textContent).toContain('ספק בדיקה א');
    expect(first.textContent).toContain('120,000');
    expect(first.textContent).toContain('23 · Unrelated subcontractor');
    expect(first.textContent).toContain('Israel');
    expect(first.textContent).toContain('Default');
    const second = byTestId(el, 'classification-row-g-inherited');
    expect(second.textContent).toContain('Abroad');
    expect(second.textContent).toContain('No');
  });

  it('shows the year an inherited override was set in, and "this year" for one of this year', async () => {
    const el = await renderSection(null);
    expect(byTestId(byTestId(el, 'classification-row-g-inherited'), 'override-year').textContent).toBe(
      'set in 2022',
    );
    expect(byTestId(byTestId(el, 'classification-row-g-this-year'), 'override-year').textContent).toBe(
      'set this year',
    );
    expect(byTestId(el, 'classification-row-g-default').querySelector('[data-testid="override-year"]')).toBeNull();
  });

  it('links a counterparty to its business, for a change that covers every line', async () => {
    const el = await renderSection(null);
    const link = byTestId(byTestId(el, 'classification-row-g-default'), 'vendor-link');
    expect(link.getAttribute('href')).toBe('/businesses/vendor-1?tab=config');
    expect(byTestId(el, 'classification-row-g-this-year').querySelector('a')).toBeNull();
  });

  it('is read-only until the profile has loaded', async () => {
    const el = await renderSection(null);
    expect(el.querySelector('[data-testid="edit-classification"]')).toBeNull();
    cleanup();
    const editable = await renderSection({ overrides: [], saving: false, save: async () => true });
    expect(editable.querySelectorAll('[data-testid="edit-classification"]')).toHaveLength(3);
  });

  it('says so when Part D counted no lines', async () => {
    const el = await render(
      <MemoryRouter>
        <ClassificationSection rows={[]} year={2024} editing={null} />
      </MemoryRouter>,
    );
    expect(byTestId(el, 'classification-empty')).toBeTruthy();
  });
});

describe('ClassificationEditor', () => {
  const props = (group: ClassificationRowView, overrides: RndOverrideValue[]) => ({
    group,
    year: 2024,
    overrides,
    saving: false,
    onSave: vi.fn().mockResolvedValue(true),
    onClose: vi.fn(),
  });

  it('saves a group’s override merged into this year’s list, one entry per charge', async () => {
    const existing = [entry('c9', { qualifying: false })];
    // c1 and c2 already carry an entry of this year: the editor starts from it
    const withOwn = [...existing, entry('c1', { row: 22 }), entry('c2', { row: 22 })];
    const p = props(ROWS[0], withOwn);
    const el = await render(<ClassificationEditor {...p} />);
    await click(byTestId(el, 'save-override'));
    expect(p.onSave).toHaveBeenCalledTimes(1);
    expect(p.onSave.mock.calls[0][0]).toEqual([
      entry('c9', { qualifying: false }),
      entry('c1', { row: 22 }),
      entry('c2', { row: 22 }),
    ]);
    expect(p.onClose).toHaveBeenCalled();
  });

  it('cannot save while every member is as computed', async () => {
    const el = await render(<ClassificationEditor {...props(ROWS[0], [])} />);
    expect((byTestId(el, 'save-override') as HTMLButtonElement).disabled).toBe(true);
    // nothing to reset or clear for lines nothing overrides
    expect(el.querySelector('[data-testid="reset-override"]')).toBeNull();
    expect(el.querySelector('[data-testid="clear-override"]')).toBeNull();
  });

  it('resets the lines to computed with entries that set nothing, keeping the rest of the list', async () => {
    const other = entry('c9', { row: 24 });
    const p = props(ROWS[1], [other]);
    const el = await render(<ClassificationEditor {...p} />);
    // overridden by an earlier year: the note says saving replaces it as a whole
    expect(byTestId(el, 'inherited-override-note').textContent).toContain('2022');
    await click(byTestId(el, 'reset-override'));
    expect(p.onSave.mock.calls[0][0]).toEqual([other, entry('c3')]);
  });

  it('starts an inherited override from what it gives now, and saves all three members', async () => {
    const p = props(ROWS[1], []);
    const el = await render(<ClassificationEditor {...p} />);
    await click(byTestId(el, 'save-override'));
    expect(p.onSave.mock.calls[0][0]).toEqual([
      { chargeId: 'c3', taxCategoryId: CAT, row: 22, location: 'ABROAD', qualifying: false },
    ]);
  });

  it('clears this year’s entry, so an earlier year’s override applies again', async () => {
    const other = entry('c9', { row: 24 });
    const p = props(ROWS[2], [other, entry('c4', { row: 20 })]);
    const el = await render(<ClassificationEditor {...p} />);
    await click(buttonByText(el, 'Clear 2024’s entry'));
    expect(p.onSave.mock.calls[0][0]).toEqual([other]);
  });

  it('refuses a list over the year’s limit and saves nothing', async () => {
    const many = Array.from({ length: 500 }, (_, index) => entry(`x${index}`, { row: 20 }));
    const p = props(ROWS[1], many);
    const el = await render(<ClassificationEditor {...p} />);
    await click(byTestId(el, 'save-override'));
    expect(p.onSave).not.toHaveBeenCalled();
    expect(byTestId(el, 'classification-error').textContent).toContain('500');
    expect(p.onClose).not.toHaveBeenCalled();
  });

  it('stays open when the save fails', async () => {
    const p = { ...props(ROWS[1], []), onSave: vi.fn().mockResolvedValue(false) };
    const el = await render(<ClassificationEditor {...p} />);
    await click(byTestId(el, 'save-override'));
    expect(p.onSave).toHaveBeenCalled();
    expect(p.onClose).not.toHaveBeenCalled();
  });
});
