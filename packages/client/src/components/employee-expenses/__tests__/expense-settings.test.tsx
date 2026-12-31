// @vitest-environment happy-dom

import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpenseTypesLanguage } from '../../../gql/schema-types.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { ExpenseSettings } from '../expense-settings/index.js';
import { HOTEL_TYPE, TAXI_TYPE } from './fixtures.js';

const { queryMock, refresh, setUp, invite, role } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(),
  setUp: vi.fn(async () => true),
  invite: vi.fn(),
  role: { isOwner: true },
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-payroll-role.js', () => ({ usePayrollRole: () => role }));
vi.mock('../../../hooks/use-expense-settings.js', () => ({
  useSetUpEmployeeExpenses: () => ({ fetching: false, setUpEmployeeExpenses: setUp }),
  useAddExpenseTypesFromNetSuite: () => ({ fetching: false, addExpenseTypes: vi.fn() }),
  useSaveExpenseType: () => ({ fetching: false, saveExpenseType: vi.fn() }),
  useAddExpenseEmployee: () => ({ fetching: false, addExpenseEmployee: vi.fn() }),
  useSetExpenseManager: () => ({ fetching: false, setExpenseManager: vi.fn() }),
  useInviteExpenseEmployee: () => ({ fetching: false, inviteExpenseEmployee: invite }),
}));
vi.mock('../../../hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({ selectableBusinesses: [], fetching: false }),
}));
vi.mock('../../../hooks/use-get-tax-categories.js', () => ({
  useGetTaxCategories: () => ({ selectableTaxCategories: [], fetching: false }),
}));

const person = (id: string, name: string, changes: Record<string, unknown> = {}) => ({
  id,
  name,
  email: null,
  hasLogin: false,
  invitationPending: false,
  managerId: null,
  ...changes,
});

function show(types: object[], people = [person('maya', 'Maya Example')]): HTMLElement {
  queryMock.mockReturnValue([
    {
      data: {
        employeeExpenseTypes: types,
        expenseEmployees: people,
        adminContext: { id: 'context', businessTripTaxCategory: null },
        netSuiteSettings: null,
      },
      fetching: false,
    },
    refresh,
  ]);
  return renderWithRouter(<ExpenseSettings />).container;
}

const dialog = () => document.body.querySelector('[role="dialog"]')!;

describe('the settings of employee expenses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    role.isOwner = true;
  });

  it('starts with one step: the usual types', async () => {
    const container = show([]);
    expect(container.textContent).not.toContain('Approves first');
    await clickOn(container, 'Set up');
    expect(setUp).toHaveBeenCalledWith(ExpenseTypesLanguage.English);
    expect(refresh).toHaveBeenCalled();
  });

  it('lets only the owner invite somebody', () => {
    const people = [
      person('maya', 'Maya Example'),
      person('noam', 'Noam Example', { invitationPending: true }),
      person('itay', 'Itay Example', { hasLogin: true }),
    ];
    const types = [
      { ...HOTEL_TYPE, taxCategory: null },
      { ...TAXI_TYPE, taxCategory: null },
    ];
    const container = show(types, people);
    expect(control(container, 'Invite')).not.toBeNull();
    expect(control(container, 'Invite again')).not.toBeNull();
    expect(container.textContent).toContain('Signs in');

    role.isOwner = false;
    const ofAccountant = show(types, people);
    expect(control(ofAccountant, 'Invite')).toBeNull();
    expect(ofAccountant.textContent).toContain('No access');
  });

  it('gives the link of an invitation when no email was sent', async () => {
    invite.mockResolvedValue({
      kind: 'invitation',
      token: 'one-time-token',
      email: 'maya@example.com',
      isEmailed: false,
    });
    const container = show([{ ...TAXI_TYPE, taxCategory: null }]);
    await clickOn(container, 'Invite');
    await fillIn(dialog(), '#invite-expense-email', 'maya@example.com');
    expect(invite).toHaveBeenCalledWith({
      employeeId: 'maya',
      email: 'maya@example.com',
      inviteRemovedMember: false,
    });
    expect(dialog().textContent).toContain('Send Maya Example this link');
    expect(dialog().querySelector<HTMLInputElement>('input')?.value).toContain('one-time-token');
  });

  it('asks before it invites somebody who was removed', async () => {
    invite.mockResolvedValue({ kind: 'removed-member' });
    const container = show([{ ...TAXI_TYPE, taxCategory: null }]);
    await clickOn(container, 'Invite');
    await fillIn(dialog(), '#invite-expense-email', 'maya@example.com');
    expect(dialog().textContent).toContain('Is maya@example.com still the same person?');
    await clickOn(dialog(), 'Yes, invite them');
    expect(invite).toHaveBeenLastCalledWith({
      employeeId: 'maya',
      email: 'maya@example.com',
      inviteRemovedMember: true,
    });
  });
});
