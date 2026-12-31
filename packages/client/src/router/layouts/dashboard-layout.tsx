import { lazy, Suspense, useState, type ReactElement } from 'react';
import { Outlet, useLocation } from 'react-router';
import { DashboardLayout as DashboardUI } from '../../components/layout/dashboard-layout.js';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { ROUTES } from '../routes.js';

const EmployeeHome = lazy(() =>
  import('../../components/layout/employee-home.js').then(m => ({ default: m.EmployeeHome })),
);

/**
 * Dashboard layout route wrapper
 * Provides the dashboard UI with sidebar, header, footer
 */
export function DashboardLayoutRoute(): ReactElement {
  const [filtersContext, setFiltersContext] = useState<ReactElement | null>(null);
  const { isEmployee } = usePayrollRole();
  const { pathname } = useLocation();

  // An employee has only their own payroll, expenses and account here. Cosmetic: the server refuses
  // them everything else.
  if (isEmployee && !pathname.startsWith('/me/') && pathname !== ROUTES.ACCOUNT) {
    return (
      <Suspense fallback={null}>
        <EmployeeHome />
      </Suspense>
    );
  }

  return (
    <FiltersContext.Provider value={{ filtersContext, setFiltersContext }}>
      <DashboardUI filtersContext={filtersContext}>
        <Outlet />
      </DashboardUI>
    </FiltersContext.Provider>
  );
}
