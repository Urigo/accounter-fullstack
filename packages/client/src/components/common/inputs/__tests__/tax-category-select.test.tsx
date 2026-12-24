import type { UseInsertTaxCategoryMutation } from '../../../../relay/__generated__/UseInsertTaxCategoryMutation.graphql.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategorySelect } from '../tax-category-select.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NEW_ID = '00000000-0000-4000-8000-0000000000c2';

const { insertTaxCategoryMock, refreshMock, taxCategories } = vi.hoisted(() => ({
  insertTaxCategoryMock:
    vi.fn<
      (
        variables: UseInsertTaxCategoryMutation['variables'],
      ) => Promise<{ id: string; name: string } | void>
    >(),
  refreshMock: vi.fn<() => void>(),
  taxCategories: { current: [{ value: 'rd', label: 'Research & Development' }] },
}));

vi.mock('../../../../hooks/use-get-tax-categories.js', () => ({
  useGetTaxCategories: () => ({
    fetching: false,
    refresh: refreshMock,
    taxCategories: [],
    selectableTaxCategories: taxCategories.current,
  }),
}));

vi.mock('../../../../hooks/use-insert-tax-category.js', () => ({
  useInsertTaxCategory: () => ({ fetching: false, insertTaxCategory: insertTaxCategoryMock }),
}));

vi.mock('../../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({ fetching: false, sortCodes: [], selectableSortCodes: [] }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  insertTaxCategoryMock.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function trigger(): HTMLButtonElement {
  const found = container.querySelector('button');
  if (!found) {
    throw new Error('no trigger button rendered');
  }
  return found;
}

function type(text: string): void {
  const input = document.querySelector<HTMLInputElement>('[cmdk-input]');
  if (!input) {
    throw new Error('no search input rendered');
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function createItem(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-combo-box-create]');
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

describe('TaxCategorySelect', () => {
  it('creates a missing tax category named after the search, and selects it', async () => {
    insertTaxCategoryMock.mockResolvedValue({ id: NEW_ID, name: 'Office supplies' });
    const changes: Array<string | null> = [];
    const outerSubmit = vi.fn();

    act(() => {
      root.render(
        <form onSubmit={outerSubmit}>
          <TaxCategorySelect
            value={null}
            onChange={(value): void => {
              changes.push(value);
            }}
          />
        </form>,
      );
    });

    act(() => trigger().click());
    type('Office supplies');
    expect(createItem()?.textContent).toBe('Create tax category "Office supplies"');
    act(() => createItem()?.click());

    const nameInput = dialog()?.querySelector<HTMLInputElement>('input[name="name"]');
    expect(nameInput?.value).toBe('Office supplies');

    const form = dialog()?.querySelector('form');
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(insertTaxCategoryMock).toHaveBeenCalledTimes(1);
    expect(insertTaxCategoryMock.mock.calls[0][0].fields.name).toBe('Office supplies');
    expect(changes).toEqual([NEW_ID]);
    expect(refreshMock).toHaveBeenCalledTimes(1);
    // the dialog's submit must not reach the form the select sits in
    expect(outerSubmit).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('labels a newly created tax category before the refreshed list includes it', async () => {
    insertTaxCategoryMock.mockResolvedValue({ id: NEW_ID, name: 'Office supplies' });
    let value: string | null = null;
    const render = (): void =>
      root.render(
        <TaxCategorySelect
          value={value}
          onChange={(next): void => {
            value = next;
          }}
        />,
      );

    act(render);
    act(() => trigger().click());
    type('Office supplies');
    act(() => createItem()?.click());
    await act(async () => {
      dialog()
        ?.querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    act(render);
    expect(trigger().textContent).toBe('Office supplies');
  });

  it('offers no creation when not creatable', () => {
    act(() => {
      root.render(<TaxCategorySelect value={null} onChange={(): void => {}} creatable={false} />);
    });
    act(() => trigger().click());
    type('Office supplies');
    expect(createItem()).toBeNull();
  });

  it('keeps known tax categories and leading options selectable', () => {
    act(() => {
      root.render(
        <TaxCategorySelect
          value="inactive"
          onChange={(): void => {}}
          leadingOptions={[{ value: '', label: 'Default' }]}
          knownTaxCategories={[{ id: 'inactive', name: 'Old category' }, null]}
        />,
      );
    });
    expect(trigger().textContent).toBe('Old category');
    act(() => trigger().click());
    const labels = [...document.querySelectorAll('[cmdk-item]')].map(item => item.textContent);
    expect(labels).toEqual(['Default', 'Research & Development', 'Old category']);
  });
});
