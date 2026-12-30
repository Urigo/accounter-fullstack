import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { InsertBusiness } from '../insert-business.js';

const { insertBusiness } = vi.hoisted(() => ({
  insertBusiness: vi.fn(async (_variables: { fields: Record<string, unknown> }) => ({
    id: 'new-business',
  })),
}));

vi.mock('../../../../hooks/use-insert-business.js', () => ({
  useInsertBusiness: () => ({ fetching: false, insertBusiness }),
}));
vi.mock('../../../../hooks/use-get-countries.js', () => ({
  useAllCountries: () => ({
    fetching: false,
    countries: [
      { code: 'GAB', name: 'Gabon' },
      { code: 'ISR', name: 'Israel' },
      { code: 'USA', name: 'United States' },
    ],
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
vi.mock('../../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({
    fetching: false,
    refresh: vi.fn(),
    sortCodes: [],
    selectableSortCodes: [],
  }),
}));
vi.mock('../../../clients/modify-client-dialog.js', () => ({ ModifyClientDialog: () => null }));
vi.mock('../../../business/israeli-corporation-lookup.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  IsraeliCorporationLookup: () => null,
}));

// The picker's button is not tied to its label, so it is found through the field they share
const country = () =>
  screen
    .getByText('Locality / Country *')
    .closest('[data-slot="form-item"]')!
    .querySelector('button')!;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create Business' }));

/** Opens the form as a member of a business in `locality`; null is several businesses at once */
function open(locality: string | null): void {
  render(
    <UserContext.Provider
      value={{
        userContext: {
          context: { adminBusinessId: 'owner-1', locality: locality ?? '' },
        } as UserInfo,
        setUserContext: vi.fn(),
      }}
    >
      <InsertBusiness description="Example" />
    </UserContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'New Business' }));
}

beforeEach(() => {
  insertBusiness.mockClear();
});

describe('the country of a new business', () => {
  it.each([
    ['ISR', 'Israel'],
    ['USA', 'United States'],
  ])("starts as the user's own: %s", (locality, name) => {
    open(locality);

    expect(country().textContent).toBe(name);
    // What a business of that country is known by there
    expect(screen.queryByLabelText('Local Name *')).not.toBeNull();
    expect(screen.queryByLabelText('Government ID *')).not.toBeNull();
  });

  it('is saved, and is there again for the next business', async () => {
    open('ISR');
    type('Local Name *', 'דוגמה');
    type('Government ID *', '513881177');
    create();

    await waitFor(() => expect(insertBusiness).toHaveBeenCalledOnce());
    expect(insertBusiness.mock.calls[0]![0].fields).toMatchObject({
      country: 'ISR',
      hebrewName: 'דוגמה',
      governmentId: '513881177',
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'New Business' }));
    expect(country().textContent).toBe('Israel');
  });

  it('has to be picked when the user works in several businesses', async () => {
    open(null);
    expect(country().textContent).toBe('Scroll to see all options');
    create();

    expect(await screen.findByText('Locality is required')).toBeDefined();
    expect(insertBusiness).not.toHaveBeenCalled();
  });
});
