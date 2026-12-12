import { useContext } from 'react';
import { getMembershipRole } from '../helpers/memberships.js';
import { UserContext, type UserInfo } from '../providers/user-provider.js';

export type PayrollRole = {
  /** the caller's role in the active business, if any */
  role: string | undefined;
  /** the business owner changes payroll: workers, terms, runs */
  isOwner: boolean;
  /** owner or accountant (the payroll provider): reads everything, comments on and approves runs */
  canReview: boolean;
  /** an employee sees only their own payroll (self-service) */
  isEmployee: boolean;
};

export function payrollRoleOf(context: UserInfo['context'] | null | undefined): PayrollRole {
  const role = getMembershipRole(context, context?.adminBusinessId);
  return {
    role,
    isOwner: role === 'business_owner',
    canReview: role === 'business_owner' || role === 'accountant',
    isEmployee: role === 'employee',
  };
}

/**
 * What the caller may do in payroll, from their role in the active business. Only decides what the
 * screens offer: the server checks every payroll request on its own.
 */
export function usePayrollRole(): PayrollRole {
  const { userContext } = useContext(UserContext);
  return payrollRoleOf(userContext?.context);
}
