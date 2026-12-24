import type { UseUpdateTaxCategoryMutation } from '../../../relay/__generated__/UseUpdateTaxCategoryMutation.graphql.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import type { DetailsSection_taxCategory$key } from '../../../relay/__generated__/DetailsSection_taxCategory.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { DetailsSection } from '../details-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { updateTaxCategoryMock } = vi.hoisted(() => ({
  updateTaxCategoryMock:
    vi.fn<(variables: UseUpdateTaxCategoryMutation['variables']) => Promise<unknown>>(),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory: updateTaxCategoryMock }),
}));

vi.mock('../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({
    fetching: false,
    refresh: vi.fn(),
    sortCodes: [],
    selectableSortCodes: [],
  }),
}));

vi.mock('../../common/inputs/sort-code-select.js', () => ({
  SortCodeSelect: ({ value }: { value?: number | string | null }) => (
    <span data-testid="sort-code-select">{value}</span>
  ),
}));

const OWNER_ID = 'owner-1';

const storedTaxCategory = {
  __typename: 'TaxCategory' as const,
  id: 'tax-category-1',
  ownerId: OWNER_ID as string | null,
  name: 'Office supplies',
  sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies' },
  irsCode: 2300,
  taxExcluded: false,
  revalueAtYearEnd: false,
  isActive: true,
};

const userWith = (memberships: { businessId: string; role: string }[]): UserInfo =>
  ({
    username: 'user',
    context: { adminBusinessId: 'admin-business', memberships },
  }) as unknown as UserInfo;

describe('DetailsSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    updateTaxCategoryMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (
    userContext: UserInfo | null,
    onSaved: () => void = vi.fn(),
    overrides: Partial<typeof storedTaxCategory> = {},
  ): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <DetailsSection
            taxCategory={fragmentKey<DetailsSection_taxCategory$key>({
              ...storedTaxCategory,
              ...overrides,
            })}
            onSaved={onSaved}
          />
        </UserContext.Provider>,
      ),
    );

  const saveButton = (): HTMLButtonElement | null =>
    container.querySelector<HTMLButtonElement>('button[type="submit"]');

  const submit = async (): Promise<void> => {
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };

  describe.each(['business_owner', 'accountant'])('as %s of the owner', role => {
    it('offers enabled fields and Save', () => {
      render(userWith([{ businessId: OWNER_ID, role }]));

      expect(container.querySelector('fieldset[disabled]')).toBeNull();
      expect(saveButton()).not.toBeNull();
      expect(saveButton()!.disabled).toBe(false);
    });
  });

  describe.each(['employee', 'scraper', ''])('as "%s" of the owner', role => {
    it('shows disabled fields and no Save', () => {
      render(userWith([{ businessId: OWNER_ID, role }]));

      expect(container.querySelector('fieldset[disabled]')).not.toBeNull();
      expect(saveButton()).toBeNull();
    });
  });

  it('shows disabled fields and no Save without a membership for the owner', () => {
    render(userWith([{ businessId: 'another-business', role: 'business_owner' }]));

    expect(container.querySelector('fieldset[disabled]')).not.toBeNull();
    expect(saveButton()).toBeNull();
  });

  it('shows disabled fields and no Save without any membership', () => {
    render(userWith([]));

    expect(container.querySelector('fieldset[disabled]')).not.toBeNull();
    expect(saveButton()).toBeNull();
  });

  it('shows disabled fields and no Save before the user is known', () => {
    render(null);

    expect(container.querySelector('fieldset[disabled]')).not.toBeNull();
    expect(saveButton()).toBeNull();
  });

  it('checks the role in the active business when the category has no owner', () => {
    render(userWith([{ businessId: 'admin-business', role: 'accountant' }]), vi.fn(), {
      ownerId: null,
    });

    expect(saveButton()).not.toBeNull();
  });

  describe('saving', () => {
    const editor = userWith([{ businessId: OWNER_ID, role: 'business_owner' }]);

    it('calls onSaved after a successful save', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: storedTaxCategory.id });
      const onSaved = vi.fn();
      render(editor, onSaved);

      await submit();

      expect(updateTaxCategoryMock).toHaveBeenCalledOnce();
      expect(onSaved).toHaveBeenCalledOnce();
    });

    it('does not call onSaved when the update fails', async () => {
      // `useUpdateTaxCategory` toasts a CommonError and resolves with nothing
      updateTaxCategoryMock.mockResolvedValue(undefined);
      const onSaved = vi.fn();
      render(editor, onSaved);

      await submit();

      expect(updateTaxCategoryMock).toHaveBeenCalledOnce();
      expect(onSaved).not.toHaveBeenCalled();
    });
  });
});
