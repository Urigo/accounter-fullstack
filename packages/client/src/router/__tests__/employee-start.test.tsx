import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  UserContext,
  type UserInfo,
  type WorkspaceFeatures,
} from '../../providers/user-context.js';
import { DashboardLayoutRoute } from '../layouts/dashboard-layout.js';
import { ROUTES } from '../routes.js';

/**
 * The first screen of someone who works for the business and does not keep its books. Every address
 * of the books leads there, and their own screens stay open.
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../components/layout/dashboard-layout.js', () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => children,
}));

const NONE: WorkspaceFeatures = {
  employeeExpenses: false,
  netSuite: false,
  myExpenses: false,
  myPayroll: false,
};

function userWith(role: string): UserInfo {
  return {
    context: {
      memberships: [{ businessId: 'business-1', role, businessName: 'Acme' }],
      activeReadScope: ['business-1'],
      adminBusinessId: 'business-1',
      defaultLocalCurrency: 'ILS',
      defaultCryptoConversionFiatCurrency: 'USD',
      ledgerLock: null,
      financialAccountsBusinessesIds: [],
      foreignSecuritiesBusinessId: null,
      locality: 'ISR',
    },
  };
}

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
});

/** Opens an address as somebody, and says at which one they end up. */
async function openAs(
  role: string,
  address: string,
  features: Partial<WorkspaceFeatures> | null,
): Promise<string> {
  const router = createMemoryRouter(
    [{ element: <DashboardLayoutRoute />, children: [{ path: '*', element: <div /> }] }],
    { initialEntries: [address] },
  );
  root = createRoot(document.createElement('div'));
  await act(async () => {
    root?.render(
      <UserContext.Provider
        value={{
          userContext: userWith(role),
          setUserContext: () => undefined,
          features: features && { ...NONE, ...features },
        }}
      >
        <RouterProvider router={router} />
      </UserContext.Provider>,
    );
  });
  return router.state.location.pathname;
}

describe('where an employee starts', () => {
  it.each([
    ['their payroll', { myPayroll: true }, ROUTES.MY_PAYROLL],
    ['their payroll when they have expenses too', { myPayroll: true, myExpenses: true }, ROUTES.MY_PAYROLL],
    ['their expenses when they are not paid through Accounter', { myExpenses: true }, ROUTES.MY_EXPENSES],
    ['their payroll when their parts could not be read', null, ROUTES.MY_PAYROLL],
  ])('is at %s', async (_, features, home) => {
    expect(await openAs('employee', ROUTES.CHARGES.ROOT, features)).toBe(home);
  });

  it.each([ROUTES.MY_EXPENSES, ROUTES.MY_PAYROLL, ROUTES.ACCOUNT])(
    'leaves them at %s',
    async address => {
      expect(await openAs('employee', address, { myPayroll: true, myExpenses: true })).toBe(
        address,
      );
    },
  );

  it('leaves whoever keeps the books where they are', async () => {
    expect(await openAs('accountant', ROUTES.CHARGES.ROOT, { myExpenses: true })).toBe(
      ROUTES.CHARGES.ROOT,
    );
  });
});
