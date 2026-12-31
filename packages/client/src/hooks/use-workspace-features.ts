import { useContext } from 'react';
import { UserContext, type WorkspaceFeatures } from '../providers/user-context.js';

const NONE: WorkspaceFeatures = {
  employeeExpenses: false,
  netSuite: false,
  myExpenses: false,
  myPayroll: false,
};

/**
 * Which optional parts of the app to offer. A business that uses none of them sees no sign of them,
 * and neither does anyone when they could not be read. After something that turns a part on or off,
 * such as connecting NetSuite, `refreshUserContext` asks again.
 */
export function useWorkspaceFeatures(): WorkspaceFeatures {
  return useContext(UserContext).features ?? NONE;
}
