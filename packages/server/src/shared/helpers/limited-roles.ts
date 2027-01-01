/**
 * Roles that open only a small part of a business:
 *
 * - `employee`: someone who works for the business and is a member of it to see their own payroll
 *   and to send in their own expenses. They are not one of the people who keep its books.
 * - `netsuite_bank_feed`: the API key of the bank feed plug-in, which is kept in NetSuite.
 *
 * `@requiresAuth` asks only for a member of a business, so it would let these roles into everything
 * that names no role. The rule for them is therefore the other way round: every root field is
 * closed, unless it is in the list of the role below or names the role in `@requiresAnyRole`.
 * `auth-directives.ts` applies it, and a new field is closed until somebody adds it here.
 */

export const EMPLOYEE_ROLE = 'employee';
export const NETSUITE_BANK_FEED_ROLE = 'netsuite_bank_feed';

/**
 * A field belongs here only when it answers with nothing but the caller's own, whichever fields
 * are selected under it: what the resolvers return has to be checked, not only the root.
 */
const OPEN_TO_EMPLOYEES: ReadonlySet<string> = new Set([
  // what the web app reads as it opens: their memberships, and the currency and lock date it formats
  // with. Without these an employee could not open the app at all.
  'Query.userContext',
  'Query.workspaceFeatures',
  // their own login
  'Mutation.createAccessToken',
  // their own payroll
  'Query.myPayroll',
  'Mutation.giveMyPayslipConsent',
  'Mutation.logMyLeaveDays',
  'Mutation.removeMyLeaveDay',
  'Mutation.submitMyMonthInputs',
  // their own expenses, and those of the people they manage
  'Query.myExpenses',
  'Mutation.approveTeamExpenses',
  'Mutation.deleteMyExpense',
  'Mutation.openMyBusinessTrip',
  'Mutation.readMyReceipt',
  'Mutation.rejectTeamExpense',
  'Mutation.saveMyExpense',
  'Mutation.submitMyExpenses',
  // what an assistant tells the people who build the API, about the API
  'Mutation.submitAgentFeedback',
]);

type LimitedRole = {
  /** coordinates such as `Query.myPayroll` that do not name the role, and are open to it */
  opens: ReadonlySet<string>;
  /** the answer to everything else */
  message: string;
};

const LIMITED_ROLES: ReadonlyMap<string, LimitedRole> = new Map([
  [
    EMPLOYEE_ROLE,
    {
      opens: OPEN_TO_EMPLOYEES,
      message: 'Your role in this business opens only your own payroll and your own expenses',
    },
  ],
  [
    NETSUITE_BANK_FEED_ROLE,
    { opens: new Set<string>(), message: 'This API key only reads bank lines for NetSuite' },
  ],
]);

export function isEmployeeRole(roleId: string | null | undefined): boolean {
  return roleId === EMPLOYEE_ROLE;
}

/**
 * Why a role may not ask for a field of `Query` or `Mutation` that names no role, such as
 * `Query.allCharges`; null when it may.
 */
export function closedFieldMessage(roleId: string, coordinate: string): string | null {
  const limits = LIMITED_ROLES.get(roleId);
  return !limits || limits.opens.has(coordinate) ? null : limits.message;
}

/** Every coordinate of the lists, for the test that holds them against the schema. */
export function coordinatesOpenToLimitedRoles(): readonly string[] {
  return [...LIMITED_ROLES.values()].flatMap(({ opens }) => [...opens]);
}
