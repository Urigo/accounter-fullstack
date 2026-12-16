import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TaxCategoryFormFieldsFragmentDoc,
  type InsertTaxCategoryInput,
  type UpdateTaxCategoryInput,
  type UpdateTaxCategoryMutationVariables,
} from '../../../../gql/graphql.js';
import { makeFragmentData } from '../../../../gql/index.js';
import { formatIrsCode } from '../../../../helpers/irs-codes.js';
import { UserContext, type UserInfo } from '../../../../providers/user-provider.js';
import { Form } from '../../../ui/form.js';
import { ModifyTaxCategoryFields } from '../modify-tax-category-fields.js';
import { TaxCategoryForm } from '../tax-category-form.js';

const { updateTaxCategoryMock } = vi.hoisted(() => ({
  updateTaxCategoryMock:
    vi.fn<(variables: UpdateTaxCategoryMutationVariables) => Promise<unknown>>(),
}));

vi.mock('../../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory: updateTaxCategoryMock }),
}));

const { sortCodesMock } = vi.hoisted(() => ({
  sortCodesMock: {
    current: [] as Array<{ id: string; key: number; name: string; defaultIrsCode: number | null }>,
  },
}));

vi.mock('../../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({
    fetching: false,
    refresh: vi.fn(),
    sortCodes: sortCodesMock.current,
    selectableSortCodes: [],
  }),
}));

vi.mock('../../inputs/sort-code-select.js', () => ({
  /** Shows the selected key and offers a button that picks a sort code the way the real select
   * does when it hands over the key as text */
  SortCodeSelect: ({
    value,
    onChange,
  }: {
    value?: number | string | null;
    onChange: (value: never) => void;
  }) => (
    <>
      <span data-testid="sort-code-select">{value}</span>
      <button type="button" data-testid="pick-sort-code" onClick={() => onChange('900' as never)} />
      {/* picks the way the real select does once the sort codes are loaded */}
      <button
        type="button"
        data-testid="pick-sort-code-object"
        onClick={() =>
          (onChange as unknown as (value: number, sortCode: unknown) => void)(900, {
            id: 'sort-code-2',
            key: 900,
            name: 'Travel',
            defaultIrsCode: 2500,
          })
        }
      />
      <button
        type="button"
        data-testid="pick-sort-code-without-default"
        onClick={() =>
          (onChange as unknown as (value: number, sortCode: unknown) => void)(950, {
            id: 'sort-code-3',
            key: 950,
            name: 'Other',
            defaultIrsCode: null,
          })
        }
      />
    </>
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const userContext = {
  username: 'user',
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

const sortCodes = [
  { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
  { id: 'sort-code-2', key: 900, name: 'Travel', defaultIrsCode: 2500 },
];

const taxCategory = {
  id: 'tax-category-1',
  ownerId: 'owner-1',
  name: 'Office supplies',
  sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies' },
  irsCode: 2300,
  taxExcluded: false,
  revalueAtYearEnd: false,
  isActive: true,
};

describe('TaxCategoryForm', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    updateTaxCategoryMock.mockReset();
    sortCodesMock.current = sortCodes;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (
    overrides: Partial<typeof taxCategory> = {},
    onSaved?: (id: string) => void,
  ): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <TaxCategoryForm
            data={makeFragmentData(
              { __typename: 'TaxCategory', ...taxCategory, ...overrides },
              TaxCategoryFormFieldsFragmentDoc,
            )}
            onSaved={onSaved}
          />
        </UserContext.Provider>,
      ),
    );

  /** The switch a label names, found the way a user finds it */
  const switchOf = (label: string): HTMLElement | null => {
    const labelElement = [...container.querySelectorAll('label')].find(
      element => element.textContent === label,
    );
    return labelElement ? document.getElementById(labelElement.htmlFor) : null;
  };

  const submit = async (): Promise<void> => {
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  it('opens with the tax excluded switch on when the category is tax excluded', () => {
    render({ taxExcluded: true });

    expect(switchOf('Tax excluded category')?.getAttribute('aria-checked')).toBe('true');
  });

  it('opens with the tax excluded switch off when the category is not tax excluded', () => {
    render({ taxExcluded: false });

    expect(switchOf('Tax excluded category')?.getAttribute('aria-checked')).toBe('false');
  });

  it('opens with the active switch off when the category is inactive', () => {
    render({ isActive: false });

    expect(switchOf('Active')?.getAttribute('aria-checked')).toBe('false');
  });

  it('opens with the active switch on when the category is active', () => {
    render({ isActive: true });

    expect(switchOf('Active')?.getAttribute('aria-checked')).toBe('true');
  });

  it('saves the stored values under the category id', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    render({ taxExcluded: true, isActive: false });

    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledWith({
      taxCategoryId: 'tax-category-1',
      fields: {
        name: 'Office supplies',
        sortCode: 880,
        irsCode: 2300,
        taxExcluded: true,
        revalueAtYearEnd: false,
        isActive: false,
      },
    });
  });

  it('saves a picked sort code as a number', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    render();

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code"]')!.click());
    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledWith({
      taxCategoryId: 'tax-category-1',
      fields: expect.objectContaining({ sortCode: 900 }),
    });
  });

  it('saves the active switch turned off', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    render({ isActive: true });

    act(() => switchOf('Active')!.click());
    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledWith({
      taxCategoryId: 'tax-category-1',
      fields: expect.objectContaining({ isActive: false }),
    });
  });

  it('saves the tax excluded switch turned on', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    render({ taxExcluded: false });

    act(() => switchOf('Tax excluded category')!.click());
    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledWith({
      taxCategoryId: 'tax-category-1',
      fields: expect.objectContaining({ taxExcluded: true }),
    });
  });

  it('opens with the year-end revaluation switch on when the category is revalued', () => {
    render({ revalueAtYearEnd: true });

    expect(switchOf('Revalue at year-end')?.getAttribute('aria-checked')).toBe('true');
  });

  it('saves the year-end revaluation switch turned on', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    render({ revalueAtYearEnd: false });

    act(() => switchOf('Revalue at year-end')!.click());
    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledWith({
      taxCategoryId: 'tax-category-1',
      fields: expect.objectContaining({ revalueAtYearEnd: true }),
    });
  });

  it('reports the saved id once the update succeeds', async () => {
    updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
    const onSaved = vi.fn();
    render({}, onSaved);

    await submit();

    expect(onSaved).toHaveBeenCalledExactlyOnceWith('tax-category-1');
  });

  describe('when the stored values change after a save', () => {
    const nameInput = (): HTMLInputElement => switchOf('Name') as HTMLInputElement;

    const typeName = (name: string): void =>
      act(() => {
        const input = nameInput();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          name,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });

    const isMarkedDirty = (input: HTMLElement): boolean =>
      input.classList.contains('border-green-500');

    /** Whether leaving the page would ask: the browser's prompt is the guard's observable side */
    const leavingAsks = (): boolean => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('asks before an edit is lost, and not once the page shows it as stored', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render();
      expect(leavingAsks()).toBe(false);

      typeName('Travel');
      expect(leavingAsks()).toBe(true);

      await submit();
      render({ name: 'Travel' });
      expect(leavingAsks()).toBe(false);
    });

    it('shows the new stored values and marks no field as dirty', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render();
      typeName('Travel');
      expect(isMarkedDirty(nameInput())).toBe(true);

      await submit();
      render({ name: 'Travel', isActive: false, taxExcluded: true, irsCode: 2400 });

      expect(nameInput().value).toBe('Travel');
      // A combobox: the trigger shows the code's label (2400 is not in the SHAAM 6111 lists).
      expect(switchOf('IRS Code')?.textContent).toBe(formatIrsCode(2400));
      expect(switchOf('Active')?.getAttribute('aria-checked')).toBe('false');
      expect(switchOf('Tax excluded category')?.getAttribute('aria-checked')).toBe('true');
      expect(isMarkedDirty(nameInput())).toBe(false);
      expect(container.querySelector('.border-green-500')).toBeNull();
    });

    it('saves the new stored values, not the ones the form opened with', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render();
      render({ name: 'Travel', isActive: false });

      await submit();

      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ name: 'Travel', isActive: false }),
      });
    });

    it('keeps what was typed when nothing stored changed', () => {
      render();
      typeName('Travel');

      render();

      expect(nameInput().value).toBe('Travel');
      expect(isMarkedDirty(nameInput())).toBe(true);
    });

    it('keeps what was typed when a save fails', async () => {
      updateTaxCategoryMock.mockResolvedValue(undefined);
      const onSaved = vi.fn();
      render({}, onSaved);
      typeName('Travel');

      await submit();

      expect(onSaved).not.toHaveBeenCalled();
      expect(nameInput().value).toBe('Travel');
      expect(isMarkedDirty(nameInput())).toBe(true);
    });
  });

  it('does not report a save when the update resolves with nothing', async () => {
    updateTaxCategoryMock.mockResolvedValue(undefined);
    const onSaved = vi.fn();
    render({}, onSaved);

    await submit();

    expect(updateTaxCategoryMock).toHaveBeenCalledOnce();
    expect(onSaved).not.toHaveBeenCalled();
  });

  describe('where the IRS code comes from', () => {
    const note = (): HTMLElement | null =>
      container.querySelector<HTMLElement>('[data-testid="irs-code-source"]');
    const noteButton = (): HTMLButtonElement | null =>
      note()?.querySelector<HTMLButtonElement>('button') ?? null;

    it("says the IRS code is derived from the sort code's default when the category has none", () => {
      render({ irsCode: null as unknown as number });

      expect(note()?.dataset.source).toBe('derived');
      expect(note()?.textContent).toBe(
        `Derived from sort code Supplies (880): ${formatIrsCode(2400)}`,
      );
      // nothing is copied in: the category keeps following the sort code
      expect(container.querySelector('.border-green-500')).toBeNull();
    });

    it('saves no IRS code of its own for a derived one', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render({ irsCode: null as unknown as number });

      await submit();

      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ sortCode: 880, irsCode: null }),
      });
    });

    it("warns that an IRS code equal to the sort code's default is a redundant override", () => {
      render({ irsCode: 2400 });

      expect(note()?.dataset.source).toBe('redundant');
      expect(note()?.textContent).toContain('Redundant override');
      expect(noteButton()?.textContent).toBe('Clear override');
    });

    it('clears a redundant override, and saves the category without an IRS code', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render({ irsCode: 2400 });

      act(() => noteButton()!.click());

      expect(note()?.dataset.source).toBe('derived');
      expect(switchOf('IRS Code')?.classList.contains('border-green-500')).toBe(true);
      await submit();
      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ irsCode: null }),
      });
    });

    it("names the sort code's default that a different IRS code overrides", () => {
      render();

      expect(note()?.dataset.source).toBe('override');
      expect(note()?.textContent).toContain(
        `Overrides the default of sort code Supplies (880): ${formatIrsCode(2400)}`,
      );
      expect(noteButton()?.textContent).toBe("Use the sort code's default");
    });

    it('says nothing when the sort code has no default IRS code', () => {
      sortCodesMock.current = [{ ...sortCodes[0], defaultIrsCode: null }];
      render();
      expect(note()).toBeNull();

      render({ irsCode: null as unknown as number });
      expect(note()).toBeNull();
    });

    it('says nothing when the category has no sort code', () => {
      render({ sortCode: null as never });

      expect(note()).toBeNull();
    });

    it("drops a copy of the previous sort code's default when the new sort code has none", async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render({ irsCode: 2400 });

      act(() =>
        container
          .querySelector<HTMLButtonElement>('[data-testid="pick-sort-code-without-default"]')!
          .click(),
      );

      await submit();
      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ sortCode: 950, irsCode: null }),
      });
    });

    it('keeps a deliberate override when the new sort code has no default', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render();

      act(() =>
        container
          .querySelector<HTMLButtonElement>('[data-testid="pick-sort-code-without-default"]')!
          .click(),
      );

      await submit();
      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ sortCode: 950, irsCode: 2300 }),
      });
    });

    it("drops the category's own IRS code when a sort code with a default is picked", async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: taxCategory.id });
      render();

      act(() => container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code-object"]')!.click());

      expect(note()?.dataset.source).toBe('derived');
      expect(note()?.textContent).toBe(`Derived from sort code Travel (900): ${formatIrsCode(2500)}`);
      await submit();
      expect(updateTaxCategoryMock).toHaveBeenCalledWith({
        taxCategoryId: 'tax-category-1',
        fields: expect.objectContaining({ sortCode: 900, irsCode: null }),
      });
    });
  });
});

describe('TaxCategoryForm in readOnly mode', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sortCodesMock.current = sortCodes;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (readOnly?: boolean): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <TaxCategoryForm
            data={makeFragmentData(
              { __typename: 'TaxCategory', ...taxCategory },
              TaxCategoryFormFieldsFragmentDoc,
            )}
            readOnly={readOnly}
          />
        </UserContext.Provider>,
      ),
    );

  const controls = (): HTMLElement[] => [
    ...container.querySelectorAll<HTMLElement>('input, button, select, textarea'),
  ];

  // A browser disables every control inside a disabled fieldset; happy-dom doesn't model that, so
  // check the fieldset itself rather than each control's `:disabled`.
  it('disables every field', () => {
    render(true);

    expect(controls().length).toBeGreaterThan(0);
    for (const control of controls()) {
      expect(control.closest('fieldset[disabled]'), control.outerHTML).not.toBeNull();
    }
  });

  it('shows the stored values', () => {
    render(true);

    const nameLabel = [...container.querySelectorAll('label')].find(
      element => element.textContent === 'Name',
    )!;
    expect((document.getElementById(nameLabel.htmlFor) as HTMLInputElement).value).toBe(
      'Office supplies',
    );
  });

  it('does not save when the form is submitted anyway', () => {
    updateTaxCategoryMock.mockReset();
    render(true);

    const submit = new Event('submit', { bubbles: true, cancelable: true });
    act(() => {
      container.querySelector('form')!.dispatchEvent(submit);
    });

    expect(updateTaxCategoryMock).not.toHaveBeenCalled();
    // Without it a real browser would reload the page with the fields in the URL
    expect(submit.defaultPrevented).toBe(true);
  });

  it('has no Update button', () => {
    render(true);

    expect(container.querySelector('button[type="submit"]')).toBeNull();
    expect(container.textContent).not.toContain('Update');
  });

  it('notes a redundant override without offering to clear it', () => {
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <TaxCategoryForm
            data={makeFragmentData(
              { __typename: 'TaxCategory', ...taxCategory, irsCode: 2400 },
              TaxCategoryFormFieldsFragmentDoc,
            )}
            readOnly
          />
        </UserContext.Provider>,
      ),
    );

    const note = container.querySelector<HTMLElement>('[data-testid="irs-code-source"]');
    expect(note?.dataset.source).toBe('redundant');
    expect(note?.querySelector('button')).toBeNull();
  });

  it('leaves the fields enabled, with the Update button, when not read only', () => {
    render();

    expect(container.querySelector('button[type="submit"]')).not.toBeNull();
    expect(container.querySelector('fieldset[disabled]')).toBeNull();
  });
});

describe('ModifyTaxCategoryFields', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sortCodesMock.current = sortCodes;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function InsertFields(): ReactElement {
    const formManager = useForm<InsertTaxCategoryInput>();
    return (
      <Form {...formManager}>
        <ModifyTaxCategoryFields
          isInsert
          formManager={
            formManager as UseFormReturn<UpdateTaxCategoryInput, unknown, UpdateTaxCategoryInput>
          }
          setFetching={vi.fn()}
        />
      </Form>
    );
  }

  it('says the IRS code of a new category is derived from the picked sort code', () => {
    act(() => root.render(<InsertFields />));
    expect(container.querySelector('[data-testid="irs-code-source"]')).toBeNull();

    act(() => container.querySelector<HTMLButtonElement>('[data-testid="pick-sort-code"]')!.click());

    expect(
      container.querySelector<HTMLElement>('[data-testid="irs-code-source"]')?.textContent,
    ).toBe(`Derived from sort code Travel (900): ${formatIrsCode(2500)}`);
  });

  it('renders no active switch when inserting', () => {
    act(() => root.render(<InsertFields />));

    const labels = [...container.querySelectorAll('label')].map(element => element.textContent);
    expect(labels).toContain('Tax excluded category');
    expect(labels).not.toContain('Active');
  });
});
