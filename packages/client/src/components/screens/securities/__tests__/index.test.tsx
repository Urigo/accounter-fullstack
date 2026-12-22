// @vitest-environment happy-dom

import { useState, type ReactElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  SecurityAccountsDocument,
  SecurityHoldingsScreenDocument,
} from '../../../../gql/graphql.js';
import { FiltersContext } from '../../../../providers/filters-context.js';
import { Securities } from '../index.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('urql', () => ({
  useQuery: useQueryMock,
}));

vi.mock('../../../common/index.js', async () => {
  const pagination =
    await vi.importActual<typeof import('../../../common/data-table-pagination.js')>(
      '../../../common/data-table-pagination.js',
    );
  const skeleton =
    await vi.importActual<typeof import('../../../common/loaders/table-skeleton.js')>(
      '../../../common/loaders/table-skeleton.js',
    );
  return {
    // Keep the real pagination bar: it is what the screen pushes into the filters context, and
    // the render loop the harness guards against went through it.
    DataTablePagination: pagination.DataTablePagination,
    TableSkeleton: skeleton.TableSkeleton,
  };
});

/**
 * The descriptor badges read their fields through `getFragmentData`, which asserts on the
 * fragment document at runtime. Stubbing it keeps these cases about the screen rather than about
 * fragment masking.
 */
vi.mock('../../../securities/security-descriptor-badges.js', () => ({
  SecurityDescriptorBadges: () => null,
}));

/**
 * Radix Select opens on pointer events happy-dom does not model, so the picker is swapped for a
 * native select with the same contract. These cases are about what the screen does with the
 * choice, not about the dropdown.
 */
vi.mock('../../../securities/security-account-select.js', () => ({
  SecurityAccountSelect: ({
    accounts,
    value,
    onChange,
  }: {
    accounts: { id: string; name: string }[];
    value: string | null;
    onChange: (accountId: string | null) => void;
  }) =>
    accounts.length < 2 ? null : (
      <select
        data-testid="account-select"
        value={value ?? ''}
        onChange={event => onChange(event.target.value || null)}
      >
        <option value="">All accounts</option>
        {accounts.map(account => (
          <option key={account.id} value={account.id}>
            {account.name}
          </option>
        ))}
      </select>
    ),
}));

function holding(index: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `security-${index}`,
    security: {
      id: `security-${index}`,
      isin: `US000000${String(index).padStart(4, '0')}`,
      symbol: `SYM${index}`,
      engName: `Example Corp ${index}`,
      hebName: null,
      currencyCode: 'USD',
      exchange: 'NYQ',
      identifiers: [{ id: `identifier-${index}`, type: 'POALIM_SECURITY_KEY', value: `10${index}` }],
    },
    position: {
      id: `security-${index}`,
      quantity: index + 1,
      averageCost: { raw: 100 + index, formatted: `$${100 + index}` },
      totalBought: { raw: 1000 + index, formatted: `$${1000 + index}` },
      totalSold: { raw: 0, formatted: '$0' },
      costBasis: {
        id: `security-${index}`,
        amount: { raw: 1200 + index, formatted: `$${1200 + index}.50` },
        coveredQuantity: index + 1,
        unknownCostQuantity: 0,
      },
      historyStartDate: '2024-01-05',
      lastExecutionDate: '2024-03-10',
    },
    ...overrides,
  };
}

const securityHoldings = Array.from({ length: 120 }, (_, index) => holding(index));

/**
 * Types into a controlled input. Assigning `.value` directly is invisible to React — it tracks
 * the last value it wrote and skips the change as a no-op — so go through the prototype's setter
 * before dispatching, which is what React's own test utilities do.
 */
function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The same prototype-setter dance as `typeInto`, for a select. */
function selectOption(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

const ACCOUNTS = [
  { id: 'account-main', name: 'Main brokerage' },
  { id: 'account-kids', name: 'Kids savings' },
];

/** The variables of the latest holdings query — the accounts query has none. */
function lastHoldingsVariables(): unknown {
  const holdingsCalls = useQueryMock.mock.calls.filter(
    ([args]) => (args as { query: unknown }).query === SecurityHoldingsScreenDocument,
  );
  return (holdingsCalls.at(-1)?.[0] as { variables?: unknown } | undefined)?.variables;
}

/** A render loop never settles, so it would hang the runner instead of failing. */
const MAX_RENDERS = 50;
let renderCount = 0;

/** Mirrors DashboardLayoutRoute: the filters context is parent state, so every
 * `setFiltersContext` call re-renders the screen below it. */
function Screen(): ReactElement {
  renderCount += 1;
  if (renderCount > MAX_RENDERS) {
    throw new Error(`Render loop detected: the screen re-rendered more than ${MAX_RENDERS} times`);
  }
  const [filtersContext, setFiltersContext] = useState<ReactElement | null>(null);
  return (
    <FiltersContext.Provider value={{ filtersContext, setFiltersContext }}>
      {filtersContext}
      <Securities />
    </FiltersContext.Provider>
  );
}

/** The name cell renders a `Link`, so the screen needs a router around it. */
function Harness(): ReactElement {
  return <RouterProvider router={createMemoryRouter([{ path: '/', element: <Screen /> }])} />;
}

describe('Securities screen', () => {
  let container: HTMLDivElement;
  let root: Root;
  let consoleError: MockInstance<typeof console.error>;

  let accounts: { id: string; name: string }[] = [];

  const mockHoldings = (holdings: unknown[]) =>
    useQueryMock.mockImplementation(({ query }: { query: unknown }) =>
      query === SecurityAccountsDocument
        ? [
            { data: { securityAccounts: accounts }, fetching: false, error: undefined },
            vi.fn(),
          ]
        : [{ data: { securityHoldings: holdings }, fetching: false, error: undefined }, vi.fn()],
    );

  beforeEach(() => {
    renderCount = 0;
    accounts = [];
    useQueryMock.mockReset();
    mockHoldings(securityHoldings);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    consoleError.mockRestore();
  });

  // Regression guard inherited from the sort-codes screen: an effect depending on the `useTable`
  // handle re-runs forever against the parent's `setFiltersContext` state.
  it('renders without exceeding the maximum update depth', () => {
    expect(() => {
      act(() => root.render(<Harness />));
    }).not.toThrow();

    const loopErrors = consoleError.mock.calls.filter(call =>
      call.some(arg => String(arg).includes('Maximum update depth exceeded')),
    );
    expect(loopErrors).toHaveLength(0);
    expect(renderCount).toBeLessThan(MAX_RENDERS);
    expect(container.textContent).toContain('Securities (120)');
  });

  it('publishes the pagination bar into the filters context', () => {
    act(() => root.render(<Harness />));

    // 120 rows at a page size of 100 => 2 pages, rendered by DataTablePagination.
    expect(container.textContent).toContain('Page 1 of 2');
  });

  it('asks the server for closed positions only once the toggle is on', () => {
    act(() => root.render(<Harness />));

    expect(lastHoldingsVariables()).toEqual({ includeClosed: false, financialAccountId: null });

    const toggle = container.querySelector('#include-closed');
    expect(toggle).not.toBeNull();
    act(() => {
      (toggle as HTMLElement).click();
    });

    expect(lastHoldingsVariables()).toEqual({ includeClosed: true, financialAccountId: null });
  });

  it('shows no account picker with a single account', () => {
    accounts = [ACCOUNTS[0]!];
    act(() => root.render(<Harness />));

    expect(container.querySelector('[data-testid="account-select"]')).toBeNull();
  });

  it("asks for one account's holdings once it is picked, and for all of them again after", () => {
    accounts = ACCOUNTS;
    act(() => root.render(<Harness />));

    const select = container.querySelector(
      '[data-testid="account-select"]',
    ) as HTMLSelectElement | null;
    expect(select).not.toBeNull();

    act(() => selectOption(select!, 'account-kids'));
    expect(lastHoldingsVariables()).toEqual({
      includeClosed: false,
      financialAccountId: 'account-kids',
    });
    expect(container.textContent).toContain('What Kids savings holds');

    act(() => selectOption(select!, ''));
    expect(lastHoldingsVariables()).toEqual({ includeClosed: false, financialAccountId: null });
  });

  it('returns to the first page when the account changes', () => {
    accounts = ACCOUNTS;
    act(() => root.render(<Harness />));

    const next = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('Go to next page'),
    );
    expect(next).toBeDefined();
    act(() => next!.click());
    expect(container.textContent).toContain('Page 2 of 2');

    const select = container.querySelector('[data-testid="account-select"]') as HTMLSelectElement;
    act(() => selectOption(select, 'account-main'));

    expect(container.textContent).toContain('Page 1 of 2');
  });

  it('names the account when it holds nothing', () => {
    accounts = ACCOUNTS;
    mockHoldings([]);
    act(() => root.render(<Harness />));

    const select = container.querySelector('[data-testid="account-select"]') as HTMLSelectElement;
    act(() => selectOption(select, 'account-main'));

    expect(container.textContent).toContain('Main brokerage holds nothing right now');
  });

  it('narrows the table to what the search matches', () => {
    mockHoldings([holding(1), holding(2)]);
    act(() => root.render(<Harness />));

    expect(container.textContent).toContain('Example Corp 1');
    expect(container.textContent).toContain('Example Corp 2');

    const input = container.querySelector('input[placeholder^="Search"]') as HTMLInputElement;
    act(() => typeInto(input, 'SYM2'));

    expect(container.textContent).not.toContain('Example Corp 1');
    expect(container.textContent).toContain('Example Corp 2');
    expect(container.textContent).toContain('Securities (1)');
  });

  it('renders an em dash for a position with no currency to report amounts in', () => {
    mockHoldings([
      holding(1, {
        position: {
          id: 'security-1',
          quantity: 4,
          averageCost: null,
          totalBought: null,
          totalSold: null,
          costBasis: null,
          historyStartDate: null,
          lastExecutionDate: null,
        },
      }),
    ]);

    expect(() => {
      act(() => root.render(<Harness />));
    }).not.toThrow();
    expect(container.textContent).toContain('—');
  });

  it('shows the cost of what is held next to the paid-for figures', () => {
    mockHoldings([holding(3)]);
    act(() => root.render(<Harness />));

    expect(container.textContent).toContain('Cost of holding');
    expect(container.textContent).toContain('$1203.50');
  });

  it('says how many units have no known cost, rather than showing them as costing nothing', () => {
    const partly = holding(4);
    const none = holding(5);
    mockHoldings([
      {
        ...partly,
        position: {
          ...partly.position,
          costBasis: {
            id: 'security-4',
            amount: { raw: 800, formatted: '$800.00' },
            coveredQuantity: 3,
            unknownCostQuantity: 2,
          },
        },
      },
      {
        ...none,
        position: {
          ...none.position,
          costBasis: {
            id: 'security-5',
            amount: { raw: 0, formatted: '$0.00' },
            coveredQuantity: 0,
            unknownCostQuantity: 6,
          },
        },
      },
    ]);
    act(() => root.render(<Harness />));

    expect(container.textContent).toContain('$800.00 + 2 units at unknown cost');
    expect(container.textContent).toContain('6 units at unknown cost');
    expect(container.textContent).not.toContain('$0.00');
  });

  it('links each security to its own page', () => {
    mockHoldings([holding(7)]);
    act(() => root.render(<Harness />));

    const link = container.querySelector('a[href="/businesses/security-7"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain('Example Corp 7');
  });

  it('points at the toggle when nothing is held', () => {
    mockHoldings([]);
    act(() => root.render(<Harness />));

    expect(container.textContent).toContain('No open positions');
    expect(container.textContent).toContain('Show closed positions');
  });
});
