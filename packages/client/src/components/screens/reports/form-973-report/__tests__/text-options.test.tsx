import { afterEach, describe, expect, it, vi } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { OverrideForm } from '../cell-marker.js';
import {
  buildForm973View,
  isCellEditable,
  overrideDraftFor,
  overrideRangeOf,
  parseOverrideDraft,
  toOverrideInput,
  type CellView,
} from '../helpers.js';
import { buttonByText, click, typeInto } from './dom.js';
import { sheetData } from './fixtures.js';

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const view = buildForm973View(
  sheetData({
    tech: {},
    cells: {
      'B.r12.avg': { numberValue: 9.5, computedNumberValue: 9.5 },
      'B.r15.year': { numberValue: null, textValue: 'מעל 200', source: 'OVERRIDE' },
    },
  }),
);
const cellOf = (id: string): CellView => view.cell(id);

function formProps(cell: CellView) {
  return { cell, saving: false, onSave: vi.fn(), onClear: vi.fn(), onCancel: vi.fn() };
}

describe('text options of a number cell (Part B rows 12 and 15)', () => {
  it('saves one of the options as a text override', () => {
    expect(parseOverrideDraft('PERCENT', 'מעל 75', { options: ['מעל 75'] })).toEqual({
      ok: true,
      value: { textValue: 'מעל 75' },
    });
    // a cell without the option takes numbers only
    expect(parseOverrideDraft('PERCENT', 'מעל 75')).toMatchObject({ ok: false });
    expect(parseOverrideDraft('PERCENT', 'מעל 200', { options: ['מעל 75'] })).toMatchObject({
      ok: false,
    });
  });

  it('still takes a number, and says an option is possible when nothing is entered', () => {
    expect(parseOverrideDraft('PERCENT', '8.5', { options: ['מעל 75'] })).toEqual({
      ok: true,
      value: { numberValue: 8.5 },
    });
    const empty = parseOverrideDraft('PERCENT', '', { options: ['מעל 75'] });
    expect(empty).toEqual({
      ok: false,
      error: 'Enter a number or pick the text, or clear the override',
    });
  });

  it('starts the editor from the text the cell prints', () => {
    expect(overrideDraftFor(cellOf('B.r15.year'))).toBe('מעל 200');
    expect(overrideDraftFor(cellOf('B.r12.avg'))).toBe('9.5');
    expect(overrideDraftFor(cellOf('B.r12.avg'), { cellId: 'x', textValue: 'מעל 75' })).toBe(
      'מעל 75',
    );
  });

  it('sends a text override as a text member and a number as a number', () => {
    expect(
      toOverrideInput([
        { cellId: 'B.r12.avg', numberValue: null, textValue: 'מעל 75' },
        { cellId: 'B.r10.avg', numberValue: 5 },
      ]),
    ).toEqual([
      { cellId: 'B.r12.avg', textValue: 'מעל 75' },
      { cellId: 'B.r10.avg', numberValue: 5 },
    ]);
  });

  it('lets the person pick the text in the override form, and saves it', async () => {
    const props = formProps(cellOf('B.r12.avg'));
    const el = await render(<OverrideForm {...props} />);
    const types = byTestId(el, 'override-value-type');
    expect(types.querySelector('[aria-checked="true"]')?.textContent).toBe('Number');
    await click(buttonByText(types, 'מעל 75'));
    // the number input gives way to the chosen text
    expect(el.querySelector('input')).toBeNull();
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenCalledWith({ textValue: 'מעל 75' });
  });

  it('goes back from the text to a number', async () => {
    const props = formProps(cellOf('B.r15.year'));
    const el = await render(<OverrideForm {...props} />);
    const types = byTestId(el, 'override-value-type');
    expect(types.querySelector('[aria-checked="true"]')?.textContent).toBe('מעל 200');
    await click(buttonByText(types, 'Number'));
    await typeInto(el.querySelector('input') as HTMLInputElement, '41.5');
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenCalledWith({ numberValue: 41.5 });
  });

  it('offers no value type for a cell without text options', async () => {
    const el = await render(<OverrideForm {...formProps(cellOf('B.r10.avg'))} />);
    expect(el.querySelector('[data-testid="override-value-type"]')).toBeNull();
  });
});

describe('the nexus ratio override', () => {
  it('is a percentage from 0 to 100', () => {
    const range = overrideRangeOf('D.r27.total');
    expect(range).toEqual({ min: 0, max: 100 });
    expect(parseOverrideDraft('PERCENT', '87.5', { range })).toEqual({
      ok: true,
      value: { numberValue: 87.5 },
    });
    expect(parseOverrideDraft('PERCENT', '130', { range })).toEqual({
      ok: false,
      error: 'Enter a number from 0 to 100',
    });
    expect(parseOverrideDraft('PERCENT', '-1', { range })).toMatchObject({ ok: false });
    expect(overrideRangeOf('D.r20.israelQualifying')).toBeUndefined();
  });
});

describe('which Part D cells can be overridden', () => {
  it('leaves out the total columns, which are sums', () => {
    const editable = (cellId: string) => isCellEditable({ ...cellOf('B.r10.avg'), cellId });
    expect(editable('D.r20.totalQualifying')).toBe(false);
    expect(editable('D.r24.totalNonQualifying')).toBe(false);
    expect(editable('D.r26.totalQualifying')).toBe(false);
    expect(editable('D.r23.abroadQualifying')).toBe(true);
    expect(editable('D.r27.total')).toBe(true);
    expect(editable('B.r12.avg')).toBe(true);
  });
});
