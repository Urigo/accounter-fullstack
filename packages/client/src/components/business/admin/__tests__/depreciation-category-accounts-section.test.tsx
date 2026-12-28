import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import {
  DepreciationCategoryAccountsSection,
  isTaxYear,
} from '../depreciation-category-accounts-section.js';

/* All categories, accounts and years are made up. */

const { useQueryMock, refetchMock, setMock, removeMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  refetchMock: vi.fn(),
  setMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
  removeMock: vi.fn<(variables: unknown) => Promise<unknown>>(),
}));

// The component reads its query through Relay, in the shape urql's `useQuery` gives.
vi.mock('../../../../relay/section-query.js', () => ({
  useSectionQuery: (query: unknown, variables: unknown, options: object = {}) =>
    useQueryMock({ query, variables, ...options }),
}));

vi.mock('@/hooks/use-depreciation-categories.js', () => ({
  useDepreciationCategories: () => ({
    fetching: false,
    categories: [
      { value: 'category-computers', label: 'Computers (33%)' },
      { value: 'category-furniture', label: 'Furniture (7%)' },
    ],
  }),
}));

vi.mock('@/hooks/use-set-depreciation-category-account.js', () => ({
  useSetDepreciationCategoryAccount: () => ({
    fetching: false,
    setDepreciationCategoryAccount: setMock,
  }),
}));

vi.mock('@/hooks/use-remove-depreciation-category-account.js', () => ({
  useRemoveDepreciationCategoryAccount: () => ({
    fetching: false,
    removeDepreciationCategoryAccount: removeMock,
  }),
}));

vi.mock('../depreciation-opening-reclassification-draft.js', () => ({
  DepreciationOpeningReclassificationDraft: ({ year }: { year: number }) => (
    <div data-testid="opening-draft">{year}</div>
  ),
}));

type SelectStubProps = {
  data?: Array<{ value: string; label: string }>;
  value?: string | null;
  onChange: (value: string | null) => void;
  placeholder?: string;
};

/** A native select in place of the popover combo box, so a test can pick an option directly */
function SelectStub({ data = [], value, onChange, placeholder }: SelectStubProps): ReactElement {
  return (
    <select
      aria-label={placeholder}
      value={value ?? ''}
      onChange={event => onChange(event.target.value || null)}
    >
      <option value="">{placeholder}</option>
      {data.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

vi.mock('../../../common/inputs/combo-box.js', () => ({
  ComboBox: (props: SelectStubProps) => <SelectStub {...props} />,
}));

vi.mock('../../../common/inputs/tax-category-select.js', () => ({
  TaxCategorySelect: (props: SelectStubProps) => (
    <SelectStub
      {...props}
      data={[
        { value: 'tc-accumulated-computers', label: 'Accumulated depreciation - computers' },
        { value: 'tc-accumulated-furniture', label: 'Accumulated depreciation - furniture' },
      ]}
    />
  ),
}));

const computersFrom2025 = {
  id: 'owner:category-computers:2025',
  effectiveFromYear: 2025,
  category: { id: 'category-computers', name: 'Computers', percentage: 33 },
  accumulatedDepreciationTaxCategory: {
    id: 'tc-accumulated-computers',
    name: 'Accumulated depreciation - computers',
  },
};
const computersFrom2027 = {
  id: 'owner:category-computers:2027',
  effectiveFromYear: 2027,
  category: { id: 'category-computers', name: 'Computers', percentage: 33 },
  accumulatedDepreciationTaxCategory: null,
};

function userInfo(role: string, activeReadScope = ['owner']): UserInfo {
  return {
    username: 'user',
    context: {
      memberships: [{ businessId: 'owner', role }],
      activeReadScope,
      adminBusinessId: activeReadScope[0],
      defaultLocalCurrency: 'ILS',
      defaultCryptoConversionFiatCurrency: 'USD',
      financialAccountsBusinessesIds: [],
      foreignSecuritiesBusinessId: null,
      locality: 'Israel',
    },
  };
}

function setValue(element: HTMLSelectElement | HTMLInputElement, value: string): void {
  act(() => {
    const prototype =
      element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}

describe('isTaxYear', () => {
  it('takes four digits from 2000 to 2100 only', () => {
    expect(['2000', '2025', '2100'].map(isTaxYear)).toEqual([true, true, true]);
    expect(['', '25', '1999', '2101', '2025.5', '20 25'].map(isTaxYear)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('DepreciationCategoryAccountsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset();
    useQueryMock.mockReturnValue([
      {
        data: { depreciationCategoryAccounts: [computersFrom2025, computersFrom2027] },
        fetching: false,
      },
      refetchMock,
    ]);
    refetchMock.mockReset();
    setMock.mockReset();
    removeMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (role: string, activeReadScope?: string[]) =>
    act(() =>
      root.render(
        <UserContext.Provider
          value={{
            userContext: userInfo(role, activeReadScope),
            setUserContext: vi.fn(),
            refreshUserContext: vi.fn(),
          }}
        >
          <DepreciationCategoryAccountsSection adminBusinessId="owner" />
        </UserContext.Provider>,
      ),
    );

  const select = (label: string) =>
    container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  const yearInput = () => container.querySelector<HTMLInputElement>('input')!;
  const saveButton = () =>
    [...container.querySelectorAll('button')].find(button =>
      ['Save', 'Replace'].includes(button.textContent ?? ''),
    )!;

  it('opens the opening entry draft of a first year on request, and closes it again', () => {
    render('accountant');
    const yearButton = (year: string) =>
      [...container.querySelectorAll('button')].find(button => button.textContent === year)!;
    const draft = () => container.querySelector('[data-testid="opening-draft"]');

    expect(draft()).toBeNull();
    act(() => yearButton('2027').click());
    expect(draft()?.textContent).toBe('2027');
    act(() => yearButton('2025').click());
    expect(draft()?.textContent).toBe('2025');
    act(() => yearButton('2025').click());
    expect(draft()).toBeNull();
  });

  it('is shown to the owner and the accountant of the business in scope only', () => {
    render('employee');
    expect(container.textContent).toBe('');

    render('business_owner', ['owner', 'another-owner']);
    expect(container.textContent).toBe('');

    render('accountant');
    expect(container.textContent).toContain('Accumulated depreciation per asset group');
  });

  it('lists the saved rows, and a row without an account as the one account', () => {
    render('business_owner');

    const cells = [...container.querySelectorAll('tbody tr')].map(row =>
      [...row.querySelectorAll('td')].slice(0, 3).map(cell => cell.textContent),
    );
    expect(cells).toEqual([
      ['Computers (33%)', '2025', 'Accumulated depreciation - computers'],
      ['Computers (33%)', '2027', 'The accumulated depreciation account above'],
    ]);
  });

  it('says so when no category has its own account', () => {
    useQueryMock.mockReturnValue([
      { data: { depreciationCategoryAccounts: [] }, fetching: false },
      refetchMock,
    ]);

    render('business_owner');

    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toContain('No category has its own account');
  });

  it('saves a category, year and account, then reads the list again', async () => {
    setMock.mockResolvedValue({ id: 'owner:category-furniture:2026' });
    render('business_owner');
    expect(saveButton().disabled).toBe(true);

    setValue(select('Depreciation category'), 'category-furniture');
    setValue(yearInput(), '26');
    expect(saveButton().disabled).toBe(true);
    setValue(yearInput(), '2026');
    setValue(select('The accumulated depreciation account above'), 'tc-accumulated-furniture');
    expect(saveButton().textContent).toBe('Save');
    await act(async () => saveButton().click());

    expect(setMock).toHaveBeenCalledWith({
      input: {
        categoryId: 'category-furniture',
        effectiveFromYear: 2026,
        accumulatedDepreciationTaxCategoryId: 'tc-accumulated-furniture',
      },
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(yearInput().value).toBe('');
  });

  it('offers to replace a category and year that are already saved, and keeps the form when the save fails', async () => {
    setMock.mockResolvedValue(undefined);
    render('business_owner');

    setValue(select('Depreciation category'), 'category-computers');
    setValue(yearInput(), '2025');
    expect(saveButton().textContent).toBe('Replace');
    await act(async () => saveButton().click());

    // no account picked: back to the one account from that year
    expect(setMock).toHaveBeenCalledWith({
      input: {
        categoryId: 'category-computers',
        effectiveFromYear: 2025,
        accumulatedDepreciationTaxCategoryId: null,
      },
    });
    expect(refetchMock).not.toHaveBeenCalled();
    expect(yearInput().value).toBe('2025');
  });

  it('removes a row and reads the list again', async () => {
    removeMock.mockResolvedValue(true);
    render('business_owner');

    const remove = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove the account of Computers from 2027"]',
    )!;
    await act(async () => remove.click());

    expect(removeMock).toHaveBeenCalledWith({
      categoryId: 'category-computers',
      effectiveFromYear: 2027,
    });
    expect(refetchMock).toHaveBeenCalledTimes(1);
  });
});
