import type { ReactElement } from 'react';
import { Navigate } from 'react-router';
import { useWorkspaceFeatures } from '../../hooks/use-workspace-features.js';
import { ROUTES } from '../../router/routes.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';

/**
 * Where an employee of the business starts: their payroll, or their expenses when they are not paid
 * through Accounter. Loaded on its own, since what decides it is read through Relay.
 */
export function EmployeeHome(): ReactElement {
  const { features, loaded } = useWorkspaceFeatures();
  if (!loaded) {
    return (
      <div className="flex justify-center p-8">
        <AccounterBarSpinner />
      </div>
    );
  }
  const onlyExpenses = features.myExpenses && !features.myPayroll;
  return <Navigate to={onlyExpenses ? ROUTES.MY_EXPENSES : ROUTES.MY_PAYROLL} replace />;
}
