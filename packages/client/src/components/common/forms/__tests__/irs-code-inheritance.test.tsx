import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/index.js';
import type { ConfigurationsSection_business$key } from '../../../../relay/__generated__/ConfigurationsSection_business.graphql.js';
import { fragmentKey } from '../../../../relay/testing.js';
import { ConfigurationsSection } from '../../../business/configurations-section.js';
import { AdminContextTaxCategoryDialog } from '../../../charges/admin-context-tax-category-dialog.js';
import { SecuritiesTaxCategoryDialog } from '../../../charges/securities-tax-category-dialog.js';
import { InsertBusiness } from '../../modals/insert-business.js';
import { InsertTaxCategory } from '../../modals/insert-tax-category.js';
import { TaxCategoryForm } from '../tax-category-form.js';

/**
 * Every form that creates or edits a tax category or a business with an IRS code treats the code
 * of the sort code the same way: it is shown as inherited and not sent. A code the user picks is
 * sent as it is, the default included: the default may have been another code in earlier years, so
 * the server decides whether to store it.
 */

const { saveMock, sortCodes } = vi.hoisted(() => ({
  saveMock: vi.fn(async (
    _variables: { fields: Record<string, unknown> },
  ): Promise<{ id: string; name: string; irsCode?: number | null }> => ({ id: 'saved', name: 'Example' })),
  sortCodes: [
    { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
    { id: 'sort-code-2', key: 900, name: 'Travel', defaultIrsCode: 2500 },
    { id: 'sort-code-3', key: 950, name: 'Other', defaultIrsCode: null },
  ],
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: () => [{ data: undefined, fetching: false }, vi.fn()],
}));
vi.mock('../../../../hooks/use-insert-tax-category.js', () => ({
  useInsertTaxCategory: () => ({ fetching: false, insertTaxCategory: saveMock }),
}));
vi.mock('../../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory: saveMock }),
}));
vi.mock('../../../../hooks/use-insert-business.js', () => ({
  useInsertBusiness: () => ({ fetching: false, insertBusiness: saveMock }),
}));
vi.mock('../../../../hooks/use-update-business.js', () => ({
  useUpdateBusiness: () => ({ fetching: false, updateBusiness: saveMock }),
}));
vi.mock('../../../../hooks/use-update-securities-context.js', () => ({
  useUpdateSecuritiesContext: () => ({ fetching: false, updateSecuritiesContext: vi.fn() }),
}));
vi.mock('../../../../hooks/use-update-admin-context-tax-category.js', () => ({
  useUpdateAdminContextTaxCategory: () => ({
    fetching: false,
    updateAdminContextTaxCategory: vi.fn(),
  }),
}));
vi.mock('../../../../hooks/use-get-tax-categories.js', () => ({
  useGetTaxCategories: () => ({
    fetching: false,
    refresh: vi.fn(),
    taxCategories: [],
    selectableTaxCategories: [],
  }),
}));
vi.mock('../../../../hooks/use-get-tags.js', () => ({
  useGetTags: () => ({ fetching: false, selectableTags: [], tags: [] }),
}));
vi.mock('../../../../hooks/use-get-countries.js', () => ({
  useAllCountries: () => ({ fetching: false, countries: [] }),
}));
vi.mock('../../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({
    fetching: false,
    refresh: vi.fn(),
    sortCodes,
    selectableSortCodes: sortCodes.map(({ key, name }) => ({ value: String(key), label: name })),
  }),
}));
vi.mock('../../../clients/modify-client-dialog.js', () => ({ ModifyClientDialog: () => null }));

/** Text fields in place of the popover pickers: typing a value picks it. */
function Picker({
  testId,
  value,
  placeholder,
  onPick,
}: {
  testId: string;
  value?: string | number | null;
  placeholder?: string;
  onPick: (value: string) => void;
}): ReactElement {
  return (
    <input
      data-testid={testId}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={event => onPick(event.target.value)}
    />
  );
}
vi.mock('../../inputs/sort-code-select.js', () => ({
  SortCodeSelect: ({
    value,
    onChange,
  }: {
    value?: string | number | null;
    onChange: (value: number, sortCode: unknown) => void;
  }) => (
    <Picker
      testId="sort-code"
      value={value}
      onPick={key =>
        onChange(
          Number(key),
          sortCodes.find(sortCode => sortCode.key === Number(key)),
        )
      }
    />
  ),
}));
vi.mock('../../inputs/irs-code-select.js', () => ({
  IrsCodeSelect: ({
    value,
    placeholder,
    onChange,
  }: {
    value?: string | number | null;
    placeholder?: string;
    onChange: (value: number | null) => void;
  }) => (
    <Picker
      testId="irs-code"
      value={value}
      placeholder={placeholder}
      onPick={code => onChange(code ? Number(code) : null)}
    />
  ),
}));
// The form of a new business picks its sort code with the plain combo box.
vi.mock('../../inputs/combo-box.js', () => ({
  ComboBox: ({
    data,
    value,
    onChange,
  }: {
    data: Array<{ value: string }>;
    value?: string | null;
    onChange: (value: string | null) => void;
  }) => (
    <Picker
      testId={data.some(option => option.value === '880') ? 'sort-code' : 'combo-box'}
      value={value}
      onPick={key => onChange(key || null)}
    />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const userContext = {
  username: 'user',
  // The country a new business starts with; an Israeli one would need more fields to be saved
  context: { adminBusinessId: 'owner-1', locality: 'USA' },
} as unknown as UserInfo;

const business = fragmentKey<ConfigurationsSection_business$key>({
  __typename: 'LtdFinancialEntity',
  id: 'business-1',
  pcn874RecordType: null,
  irsCode: null,
  isActive: true,
  ownerId: 'owner-1',
  optionalVAT: false,
  exemptDealer: false,
  isReceiptEnough: false,
  isDocumentsOptional: false,
  sortCode: { id: 'sort-code-3', key: 950, defaultIrsCode: null },
  taxCategory: null,
  suggestions: null,
  clientInfo: null,
});

const FORMS: Array<{ name: string; element: ReactElement; openWith?: string; tab?: string }> = [
  {
    name: 'new tax category',
    element: <InsertTaxCategory defaultName="Example" />,
    openWith: 'Add Tax Category',
  },
  {
    name: 'tax category edit form',
    element: (
      <TaxCategoryForm
        taxCategory={{
          id: 'tax-category-1',
          ownerId: 'owner-1',
          name: 'Example',
          sortCode: { id: 'sort-code-3', key: 950, name: 'Other' },
          irsCode: null,
          taxExcluded: false,
          revalueAtYearEnd: false,
          isActive: true,
        }}
      />
    ),
  },
  {
    name: 'new securities tax category, from a charge',
    element: (
      <SecuritiesTaxCategoryDialog taxCategoryKey="FOREIGN_SECURITIES_FEES" defaultMode="new" />
    ),
    openWith: 'Set Foreign securities fees',
  },
  {
    name: 'new admin context tax category, from a charge',
    element: <AdminContextTaxCategoryDialog role="DEFERRED_TAX_ASSET" />,
    openWith: 'Set Deferred taxes receivable',
    tab: 'Create new',
  },
  {
    name: 'new business',
    element: <InsertBusiness description="Example" />,
    openWith: 'New Business',
  },
  { name: 'business configuration', element: <ConfigurationsSection business={business} /> },
];

describe.each(FORMS)('IRS code in the form: $name', ({ element, openWith, tab }) => {
  let container: HTMLDivElement;
  let root: Root;

  const field = (testId: string): HTMLInputElement =>
    document.body.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;

  const pick = (testId: string, value: string): void =>
    act(() => {
      const input = field(testId);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

  const save = async (): Promise<Record<string, unknown>> => {
    await act(async () => {
      field('irs-code')
        .closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    return saveMock.mock.calls[0]![0].fields;
  };

  beforeEach(() => {
    saveMock.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          {element}
        </UserContext.Provider>,
      ),
    );
    if (openWith) {
      act(() =>
        [...document.querySelectorAll('button')]
          .find(button => button.textContent?.trim() === openWith)!
          .click(),
      );
    }
    if (tab) {
      // the tabs switch on mouse down
      act(() =>
        [...document.querySelectorAll('[role="tab"]')]
          .find(element => element.textContent === tab)!
          .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })),
      );
    }
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the sort code's default and does not save it", async () => {
    pick('sort-code', '880');

    expect(field('irs-code').value).toBe('');
    expect(field('irs-code').placeholder).toContain('2400');

    const fields = await save();
    expect(fields.sortCode).toBe(880);
    expect(fields.irsCode ?? null).toBeNull();
  });

  it('shows the default of the new sort code when the sort code changes', async () => {
    pick('sort-code', '880');
    pick('sort-code', '900');

    expect(field('irs-code').placeholder).toContain('2500');
    expect((await save()).irsCode ?? null).toBeNull();
  });

  it('keeps a code the user picked when the sort code changes', async () => {
    pick('sort-code', '880');
    pick('irs-code', '2300');
    pick('sort-code', '900');

    expect(field('irs-code').value).toBe('2300');
    expect(await save()).toMatchObject({ sortCode: 900, irsCode: 2300 });
  });

  it("sends the sort code's default when the user picks it, and says it repeats it", async () => {
    pick('sort-code', '880');
    pick('irs-code', '2400');

    expect(field('irs-code').value).toBe('2400');
    expect(
      document.body.querySelector<HTMLElement>('[data-testid="irs-code-source"]')?.dataset.source,
    ).toBe('redundant');
    expect((await save()).irsCode).toBe(2400);
  });

  it('sends a picked code that the new sort code has as its default', async () => {
    pick('irs-code', '2500');
    pick('sort-code', '900');

    expect(field('irs-code').value).toBe('2500');
    expect(await save()).toMatchObject({ sortCode: 900, irsCode: 2500 });
  });

  it('keeps a picked code that was the default of the old sort code', async () => {
    pick('sort-code', '880');
    pick('irs-code', '2400');
    pick('sort-code', '900');

    expect(field('irs-code').value).toBe('2400');
    expect(await save()).toMatchObject({ sortCode: 900, irsCode: 2400 });
  });

  it('goes back to the inherited code when a picked one is cleared', async () => {
    pick('sort-code', '880');
    pick('irs-code', '2300');
    pick('irs-code', '');

    expect(field('irs-code').placeholder).toContain('2400');
    expect((await save()).irsCode ?? null).toBeNull();
  });
});

describe.each(FORMS.filter(form => /edit form|configuration/.test(form.name)))(
  'after saving the $name',
  ({ element }) => {
    it('shows a code the server did not store as inherited', async () => {
      saveMock.mockClear();
      saveMock.mockResolvedValueOnce({ id: 'saved', name: 'Example', irsCode: null });
      const container = document.createElement('div');
      document.body.append(container);
      const root = createRoot(container);
      act(() =>
        root.render(
          <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
            {element}
          </UserContext.Provider>,
        ),
      );
      const input = container.querySelector<HTMLInputElement>('[data-testid="irs-code"]')!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          '2400',
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(input.value).toBe('2400');
      await act(async () => {
        input
          .closest('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await vi.waitFor(() => expect(input.value).toBe(''));
      act(() => root.unmount());
      container.remove();
    });
  },
);
