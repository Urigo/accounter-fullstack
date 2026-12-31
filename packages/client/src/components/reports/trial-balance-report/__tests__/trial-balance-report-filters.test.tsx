import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { TrialBalanceReportFilters } from '../trial-balance-report-filters.js';

vi.mock('../../../../hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({ selectableBusinesses: [], fetching: false }),
}));
vi.mock('../../../../hooks/use-get-admin-businesses.js', () => ({
  useGetAdminBusinesses: () => ({
    selectableAdminBusinesses: [],
    fetching: false,
    soleAdminBusinessId: null,
  }),
}));
vi.mock('../../../../hooks/use-url-query.js', () => ({
  useUrlQuery: () => ({ get: () => null, set: () => void 0 }),
}));
// Stands in for the select: shows what is selected, and one click deselects everything.
vi.mock('../../../common/inputs/negatable-multi-select.js', () => ({
  NegatableMultiSelect: (props: {
    'aria-label': string;
    value: string[];
    onValueChange: (value: string[]) => void;
  }) => (
    <button type="button" aria-label={props['aria-label']} onClick={() => props.onValueChange([])}>
      {props.value.join(',')}
    </button>
  ),
}));

const setFilter = vi.fn();

function openForm(filter: TrialBalanceReportFilters) {
  render(
    <UserContext.Provider
      value={{
        userContext: {
          context: {
            memberships: [
              { businessId: 'alpha', role: 'business_owner' },
              { businessId: 'beta', role: 'business_owner' },
            ],
            activeReadScope: ['beta', 'alpha'],
            adminBusinessId: 'beta',
          },
        } as unknown as UserInfo,
        setUserContext: () => void 0,
      }}
    >
      <TrialBalanceReportFilters filter={filter} setFilter={setFilter} />
    </UserContext.Provider>,
  );
  fireEvent.click(screen.getByRole('button'));
}

const owners = () => screen.getByRole('button', { name: 'Owners' });

describe('the owners of the trial balance filter', () => {
  beforeEach(() => setFilter.mockReset());

  it('shows the active business when the filter names none', () => {
    openForm({ ownerIds: [] });
    expect(owners().textContent).toBe('alpha');
  });

  it('names the active business when every owner is deselected', async () => {
    openForm({ fromDate: '2031-01-01', toDate: '2031-12-31', ownerIds: ['beta'] });
    fireEvent.click(owners());
    expect(owners().textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() =>
      expect(setFilter).toHaveBeenCalledWith(expect.objectContaining({ ownerIds: ['alpha'] })),
    );
  });
});
