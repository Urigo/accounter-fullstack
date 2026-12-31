// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Currency,
  EmployeeExpenseSource,
  EmployeeExpenseStatus,
} from '../../../gql/schema-types.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { MyExpenses } from '../my-expenses/index.js';
import { BERLIN, expenseFixture, HOTEL_TYPE, TAXI_TYPE } from './fixtures.js';

const { queryMock, refresh, save, submit, remove, approve, reject } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(),
  save: vi.fn(async () => true),
  submit: vi.fn(async () => true),
  remove: vi.fn(async () => true),
  approve: vi.fn(async () => true),
  reject: vi.fn(async () => true),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-my-expenses.js', () => ({
  useSaveMyExpense: () => ({ fetching: false, saveMyExpense: save }),
  useSubmitMyExpenses: () => ({ fetching: false, submitMyExpenses: submit }),
  useDeleteMyExpense: () => ({ fetching: false, deleteMyExpense: remove }),
  useApproveTeamExpenses: () => ({ fetching: false, approveTeamExpenses: approve }),
  useRejectTeamExpense: () => ({ fetching: false, rejectTeamExpense: reject }),
  useReadMyReceipt: () => ({ reading: false, readMyReceipt: vi.fn(async () => null) }),
  useOpenMyBusinessTrip: () => ({ fetching: false, openMyBusinessTrip: vi.fn() }),
}));

function show(mine: Record<string, unknown> | null): HTMLElement {
  const myExpenses = mine && {
    employee: { id: 'maya', name: 'Maya Example', managerName: null },
    expenses: [],
    trips: [],
    types: [HOTEL_TYPE, TAXI_TYPE],
    team: [],
    ...mine,
  };
  queryMock.mockReturnValue([{ data: { myExpenses }, fetching: false }, refresh]);
  return renderWithRouter(<MyExpenses />).container;
}

describe('the expenses of an employee', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says what to do when the login belongs to no employee', () => {
    const container = show(null);
    expect(container.querySelector('[data-testid="no-linked-employee"]')).not.toBeNull();
    expect(control(container, 'Add an expense')).toBeNull();
  });

  it('offers nothing to add before there are types to choose from', () => {
    const container = show({ types: [] });
    expect(container.textContent).toContain('Not set up yet');
    expect(control(container, 'Add an expense')).toBeNull();
  });

  it('sums what waits, what was approved and what was paid back', () => {
    const container = show({
      expenses: [
        expenseFixture({ id: '1' }),
        expenseFixture({ id: '2', status: EmployeeExpenseStatus.Approved }),
        expenseFixture({
          id: '3',
          status: EmployeeExpenseStatus.Approved,
          amount: { raw: 10, currency: Currency.Eur, formatted: '€ 10.00' },
        }),
      ],
    });
    expect([...container.querySelectorAll('dd')].map(({ textContent }) => textContent)).toEqual([
      '₪\u00A059.00',
      '₪\u00A059.00 + €\u00A010.00',
      '—',
    ]);
  });

  it('sends one that was saved, and all of them at once', async () => {
    const drafts = ['a', 'b'].map(id =>
      expenseFixture({ id, status: EmployeeExpenseStatus.Draft }),
    );
    const container = show({ expenses: drafts });
    await clickOn(container, 'Send for approval');
    expect(submit).toHaveBeenCalledWith(['a']);
    await clickOn(container, 'Send them all');
    expect(submit).toHaveBeenLastCalledWith(['a', 'b']);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['approved', { status: EmployeeExpenseStatus.Approved }],
    ['seen by the manager', { managerApprovedAt: '2026-12-10T09:00:00.000Z' }],
    [
      'written in NetSuite',
      { status: EmployeeExpenseStatus.Submitted, source: EmployeeExpenseSource.Netsuite },
    ],
  ])('offers no change once it was %s', (_when, changes) => {
    const container = show({ expenses: [expenseFixture({ id: '1', ...changes })] });
    expect(container.querySelector('[aria-label="Delete the expense"]')).toBeNull();
    expect(control(container, 'Taxi')).toBeNull();
  });

  it('shows why it was sent back, and asks for what is missing before it goes again', async () => {
    const container = show({
      trips: [BERLIN],
      expenses: [
        expenseFixture({
          id: '1',
          type: { id: HOTEL_TYPE.id, name: HOTEL_TYPE.name },
          businessTripId: BERLIN.businessTripId,
          status: EmployeeExpenseStatus.Rejected,
          rejectionReason: 'This is the card slip',
          receiptUrl: null,
        }),
      ],
    });
    expect(container.textContent).toContain('Sent back: This is the card slip');

    await clickOn(container, 'Hotel');
    const panel = document.body.querySelector('[role="dialog"]')!;
    await submitForm(panel);
    expect(panel.textContent).toContain('Attach the receipt before you send this expense');
    expect(panel.textContent).toContain('Enter how many nights the bill covers');
    expect(save).not.toHaveBeenCalled();
  });

  it('sends the corrected expense', async () => {
    const container = show({
      expenses: [expenseFixture({ id: '1', status: EmployeeExpenseStatus.Rejected })],
    });
    await clickOn(container, 'Taxi');
    await submitForm(document.body.querySelector('[role="dialog"]')!);
    expect(save).toHaveBeenCalledWith({
      input: expect.objectContaining({
        id: '1',
        typeId: TAXI_TYPE.id,
        businessTripId: null,
        amount: { raw: 59, currency: Currency.Ils },
        merchant: 'City Taxi',
      }),
      receipt: null,
      submit: true,
    });
    expect(refresh).toHaveBeenCalled();
  });
});

describe('the expenses of a manager’s team', () => {
  beforeEach(() => vi.clearAllMocks());

  it('are not shown to somebody without a team', () => {
    expect(show({}).querySelector('[data-testid="team-expenses"]')).toBeNull();
  });

  it('are approved one by one, or together', async () => {
    const a = expenseFixture({ id: 'a', waitsForManager: true });
    const b = expenseFixture({ id: 'b', waitsForManager: true, businessTripName: BERLIN.name });
    const container = show({ team: [a, b] });
    const team = container.querySelector('[data-testid="team-expenses"]')!;
    expect(team.textContent).toContain('Taxi, Maya Example');
    expect(team.textContent).toContain('City Taxi · MayaE061226');
    await clickOn(team, 'Approve');
    expect(approve).toHaveBeenCalledWith([a]);
    await clickOn(team, 'Approve all 2');
    expect(approve).toHaveBeenLastCalledWith([a, b]);
  });
});

/** Sends the form of the panel, and waits for its checks. */
async function submitForm(panel: Element): Promise<void> {
  await act(async () => {
    panel.querySelector('form')!.requestSubmit();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}
