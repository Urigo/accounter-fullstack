import { useState, type ReactElement } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { DashboardLayout as DashboardUI } from '../../components/layout/dashboard-layout.js';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { ROUTES } from '../routes.js';

/**
 * Dashboard layout route wrapper
 * Provides the dashboard UI with sidebar, header, footer
 */
export function DashboardLayoutRoute(): ReactElement {
  const [filtersContext, setFiltersContext] = useState<ReactElement | null>(null);
  const { isEmployee } = usePayrollRole();
  const { pathname } = useLocation();

  // An employee has only their own payroll and account here. Cosmetic: the server refuses them
  // everything else.
  if (isEmployee && !pathname.startsWith('/me/') && pathname !== ROUTES.ACCOUNT) {
    return <Navigate to={ROUTES.MY_PAYROLL} replace />;
  }

  return (
    <FiltersContext.Provider value={{ filtersContext, setFiltersContext }}>
      <DashboardUI filtersContext={filtersContext}>
        <Outlet />
      </DashboardUI>
    </FiltersContext.Provider>
  );
}
