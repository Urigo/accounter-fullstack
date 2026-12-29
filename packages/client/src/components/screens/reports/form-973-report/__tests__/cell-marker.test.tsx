import { afterEach, describe, expect, it, vi } from 'vitest';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { CellMarker, OverrideForm } from '../cell-marker.js';
import { Form973EditingContext, type Form973Editing } from '../editing-context.js';
import { buildForm973View, type CellView } from '../helpers.js';
import { buttonByText, click, typeInto } from './dom.js';
import { pfeAreaACells, sheetData } from './fixtures.js';

vi.mock('relay-runtime', async importOriginal => ({
  ...(await importOriginal<typeof import('relay-runtime')>()),
  readInlineData: (_fragment: unknown, key: unknown) => key,
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const view = buildForm973View(sheetData({ cells: pfeAreaACells() }));
const cellOf = (id: string): CellView => view.cell(id);

function formProps(cell: CellView, over: Partial<Parameters<typeof OverrideForm>[0]> = {}) {
  return {
    cell,
    saving: false,
    onSave: vi.fn(),
    onClear: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  };
}

describe('OverrideForm', () => {
  it('starts a number from what the form shows, and saves what is typed as a number', async () => {
    const props = formProps(cellOf('F.r36.c7_5'));
    const el = await render(<OverrideForm {...props} />);
    const input = el.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('2000000');
    expect(el.textContent).toContain('Computed: 2,000,000');

    await typeInto(input, '1,950,000');
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenCalledWith({ numberValue: 1_950_000 });
  });

  it('says why an entry cannot be saved, and saves nothing', async () => {
    const props = formProps(cellOf('F.r36.c7_5'));
    const el = await render(<OverrideForm {...props} />);
    await typeInto(el.querySelector('input') as HTMLInputElement, '12,5');
    await click(buttonByText(el, 'Save override'));
    expect(byTestId(el, 'override-error').textContent).toBe('Enter a plain number, like 1234.5');
    expect(props.onSave).not.toHaveBeenCalled();

    await typeInto(el.querySelector('input') as HTMLInputElement, '');
    await click(buttonByText(el, 'Save override'));
    expect(byTestId(el, 'override-error').textContent).toBe(
      'Enter a number, or clear the override',
    );
  });

  it('only offers to clear an override that is saved', async () => {
    const none = await render(<OverrideForm {...formProps(cellOf('F.r36.c7_5'))} />);
    expect(() => buttonByText(none, 'Clear override')).toThrow();
    cleanup();

    const props = formProps(cellOf('F.r36.c7_5'), {
      saved: { cellId: 'F.r36.c7_5', numberValue: 5, textValue: null },
    });
    const el = await render(<OverrideForm {...props} />);
    // the saved override, not the shown value, is what is edited
    expect((el.querySelector('input') as HTMLInputElement).value).toBe('5');
    await click(buttonByText(el, 'Clear override'));
    expect(props.onClear).toHaveBeenCalledTimes(1);
  });

  it('edits a date as an ISO date, starting from the printed one', async () => {
    const props = formProps(cellOf('DECLARATION.date'));
    const el = await render(<OverrideForm {...props} />);
    const input = el.querySelector('input') as HTMLInputElement;
    expect(input.type).toBe('date');
    expect(input.value).toBe('2025-06-30');
    await typeInto(input, '2025-07-15');
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenCalledWith({ textValue: '2025-07-15' });
  });

  it('edits a box as true or false', async () => {
    const props = formProps(cellOf('A.f2.other'));
    const el = await render(<OverrideForm {...props} />);
    const box = el.querySelector('[role="checkbox"]') as HTMLElement;
    expect(box.getAttribute('aria-checked')).toBe('false');
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenLastCalledWith({ textValue: 'false' });
    await click(box);
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenLastCalledWith({ textValue: 'true' });
  });

  it('edits text, and cancels without saving', async () => {
    const props = formProps(cellOf('A.companyName'));
    const el = await render(<OverrideForm {...props} />);
    await typeInto(el.querySelector('input') as HTMLInputElement, 'חברה אחרת');
    await click(buttonByText(el, 'Save override'));
    expect(props.onSave).toHaveBeenCalledWith({ textValue: 'חברה אחרת' });
    await click(buttonByText(el, 'Cancel'));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
  });

  it('says nothing is computed for a cell with no computed value, and disables saving while it saves', async () => {
    const el = await render(<OverrideForm {...formProps(cellOf('F.r36.c5'), { saving: true })} />);
    expect(el.textContent).toContain('Nothing is computed for this cell.');
    expect(buttonByText(el, 'Save override').disabled).toBe(true);
    expect(buttonByText(el, 'Cancel').disabled).toBe(true);
  });
});

describe('CellMarker', () => {
  const wrap = (cell: CellView, editing: Form973Editing | null) => (
    <Form973EditingContext.Provider value={editing}>
      <div style={{ position: 'relative' }}>
        <CellMarker cell={cell} />
      </div>
    </Form973EditingContext.Provider>
  );

  it('renders nothing for a computed cell that cannot be edited', async () => {
    const el = await render(wrap(cellOf('F.r38.corp'), null));
    expect(el.querySelector('[data-testid]')).toBeNull();
  });

  it('opens the override form on a click, and saves the whole new list', async () => {
    const saveOverrides = vi.fn(async () => true);
    const editing: Form973Editing = {
      overrides: [{ cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' }],
      saving: false,
      saveOverrides,
    };
    const el = await render(wrap(cellOf('F.r36.c7_5'), editing));
    await click(byTestId(el, 'cell-edit'));

    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    expect(form).not.toBeNull();
    await typeInto(form.querySelector('input') as HTMLInputElement, '1800000');
    await click(buttonByText(form, 'Save override'));

    // the override of another cell is kept: the block is replaced whole
    expect(saveOverrides).toHaveBeenCalledWith(
      [
        { cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' },
        { cellId: 'F.r36.c7_5', numberValue: 1_800_000 },
      ],
      'override of row 36 c7_5',
    );
    // saved: the form closes
    expect(document.body.querySelector('[data-testid="override-form"]')).toBeNull();
  });

  it('clears an override by saving the list without it', async () => {
    const saveOverrides = vi.fn(async () => true);
    const editing: Form973Editing = {
      overrides: [
        { cellId: 'F.r36.c7_5', numberValue: 5, textValue: null },
        { cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' },
      ],
      saving: false,
      saveOverrides,
    };
    const overridden = {
      ...cellOf('F.r36.c7_5'),
      source: 'OVERRIDE' as const,
      numberValue: 5,
      computedNumberValue: 2_000_000,
    };
    const el = await render(wrap(overridden, editing));
    expect(byTestId(el, 'cell-source-mark').getAttribute('title')).toBe(
      'Overridden; computed value 2,000,000',
    );
    await click(byTestId(el, 'cell-edit'));
    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    await click(buttonByText(form, 'Clear override'));
    expect(saveOverrides).toHaveBeenCalledWith(
      [{ cellId: 'A.address', numberValue: null, textValue: 'כתובת אחרת' }],
      'cleared override of row 36 c7_5',
    );
  });

  it('keeps the form open when the save fails', async () => {
    const editing: Form973Editing = {
      overrides: [],
      saving: false,
      saveOverrides: vi.fn(async () => false),
    };
    const el = await render(wrap(cellOf('F.r36.c7_5'), editing));
    await click(byTestId(el, 'cell-edit'));
    const form = document.body.querySelector('[data-testid="override-form"]') as HTMLElement;
    await click(buttonByText(form, 'Save override'));
    expect(document.body.querySelector('[data-testid="override-form"]')).not.toBeNull();
  });
});
