import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Form1323Sheets_report$key } from '../../../../../relay/__generated__/Form1323Sheets_report.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import { click, typeInto } from '../../form-973-report/__tests__/dom.js';
import { byTestId, cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { FormEditingContext, type FormEditing } from '../../typed-form/editing-context.js';
import { Form1323Sheets } from '../form-1323-sheets.js';
import { amountFixture, countryFixture, reportFixture } from './fixtures.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

const { picker } = vi.hoisted(() => ({
  picker: { choose: (_: string) => {}, options: [] as { value: string }[] },
}));

// The list of countries needs layout the test DOM does not have: the stand-in keeps its handler
vi.mock('../../../../common/inputs/select-with-search.js', () => ({
  SelectWithSearch: ({
    options,
    onChange,
  }: {
    options: { value: string }[];
    onChange: (value: string) => void;
    children?: ReactNode;
  }) => {
    picker.choose = onChange;
    picker.options = options;
    return null;
  },
}));

const renderForm = (over: Record<string, unknown> = {}, editing: FormEditing | null = null) =>
  render(
    <FormEditingContext.Provider value={editing}>
      <Form1323Sheets report={fragmentKey<Form1323Sheets_report$key>(reportFixture(over))} />
    </FormEditingContext.Provider>,
  );

const editor = () => {
  const saveCells = vi.fn<FormEditing['saveCells']>(async () => true);
  return { saveCells, editing: { saving: false, saveCells } };
};
const dialog = (testId: string) => byTestId(document.body, testId);
const part = (cellId: string) =>
  document.body.querySelector<HTMLInputElement>(`[data-part="${cellId}"]`)!;

describe('Form1323Sheets', () => {
  afterEach(cleanup);

  it('prints an income with its country, its tax and the field of form 1214 it joins', async () => {
    const el = await renderForm();
    const row = byTestId(el, 'row-426');
    expect(row.textContent).toContain('בשיעור של 23%');
    expect(row.textContent).toContain('155');
    expect(byTestId(el, 'countries:426').textContent).toBe('ארצות הברית');
    expect(byTestId(el, 'country:426').textContent).toBe('750');
    expect(byTestId(el, 'amount:404').textContent).toBe('290');
    // nothing there prints as an empty box, not as a zero
    expect(byTestId(el, 'country:420').textContent).toBe('');
  });

  it('lists an income from several countries on a page of its own', async () => {
    const el = await renderForm();
    expect(byTestId(el, 'countries:439').textContent).toBe('ראו פירוט');
    const page = byTestId(el, 'form-1323-3');
    expect(page.textContent).toContain('3,000');
    expect(page.textContent).toContain('לא ידועה');
    expect(page.textContent).toContain('4,000');
    expect(byTestId(el, 'form-1323-2').textContent).toContain('דף 2 מתוך 3');
  });

  it('has two pages when every income is from one country', async () => {
    const amounts = [
      amountFixture('426', {
        amount: 750,
        countries: [countryFixture('426', 'US', 750), countryFixture('426', null, 0)],
      }),
    ];
    const el = await renderForm({ amounts });
    expect(byTestId(el, 'countries:426').textContent).toBe('ארצות הברית');
    expect(el.querySelectorAll('article')).toHaveLength(2);
    expect(byTestId(el, 'form-1323-2').textContent).toContain('דף 2 מתוך 2');
  });

  it('counts the years of foreign tax and unused credit from the tax year', async () => {
    const page = byTestId(await renderForm({ year: 2026 }), 'form-1323-2').textContent;
    expect(page).toContain('החל משנת המס 2021');
    expect(page).toContain('2021 - 2025');
  });

  it.each([
    [null, 0],
    [true, 1],
    [false, 1],
  ])('ticks the answer about refunds: %s', async (refundDeclared, ticked) => {
    const el = await renderForm({ refundDeclared });
    const boxes = byTestId(el, 'answer:refundDeclared').querySelectorAll('[data-checked="true"]');
    expect(boxes).toHaveLength(ticked);
  });

  it('is read-only without editing', async () => {
    const el = await renderForm();
    expect(el.querySelector('[data-testid="cell-edit"]')).toBeNull();
  });

  it('types an income by country, sending only what changed', async () => {
    const { editing, saveCells } = editor();
    const el = await renderForm({}, editing);
    await click(el.querySelector('[data-cell="country:439"]'));
    await typeInto(part('country:439:UNKNOWN'), '');
    await act(async () => picker.choose('DE'));
    expect(picker.options.map(({ value }) => value)).not.toContain('US');
    await typeInto(part('country:439:DE'), '1,250');
    await click(dialog('parts-save'));
    expect(saveCells).toHaveBeenCalledWith([
      { cellId: 'country:439:UNKNOWN', value: null },
      { cellId: 'country:439:DE', value: '1250' },
    ]);
    expect(document.body.querySelector('[data-testid="parts-form"]')).toBeNull();
  });

  it('types unused credit of earlier years beside the tax of the year', async () => {
    const { editing, saveCells } = editor();
    const el = await renderForm({}, editing);
    await click(el.querySelector('[data-cell="amount:404"]'));
    expect(part('carried:404').value).toBe('40');
    // the amount itself was not typed, so its field is empty and is not sent
    expect(part('amount:404').value).toBe('');
    await typeInto(part('carried:404'), '55');
    await click(dialog('parts-save'));
    expect(saveCells).toHaveBeenCalledWith([{ cellId: 'carried:404', value: '55' }]);
  });

  it('does not save an amount the server would refuse', async () => {
    const { editing, saveCells } = editor();
    const el = await renderForm({}, editing);
    await click(el.querySelector('[data-cell="country:426"]'));
    await typeInto(part('country:426:US'), '-5');
    await click(dialog('parts-save'));
    expect(dialog('cell-error').textContent).toContain('whole number');
    expect(saveCells).not.toHaveBeenCalled();
  });

  it('types what the other income is', async () => {
    const { editing, saveCells } = editor();
    const el = await renderForm({}, editing);
    await click(el.querySelector('[data-cell="text:otherIncomeDescription"]'));
    await typeInto(dialog('cell-form').querySelector('input')!, 'Made-up fees');
    await click(dialog('cell-save'));
    expect(saveCells).toHaveBeenCalledWith([
      { cellId: 'text:otherIncomeDescription', value: 'Made-up fees' },
    ]);
  });
});
