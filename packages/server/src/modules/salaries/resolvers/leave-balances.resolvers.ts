import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { UUID_REGEX } from '../../../shared/constants.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { EmployeesProvider } from '../providers/employees.provider.js';
import { LeaveBalancesProvider } from '../providers/leave-balances.provider.js';
import type { SalariesModule } from '../types.js';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The owner of the request, checked to employ `employeeId`. */
async function ownerOfEmployee(injector: Injector, employeeId: string): Promise<string> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const employees = await injector
    .get(EmployeesProvider)
    .getEmployeesByEmployerLoader.load(ownerId);
  if (!employees.some(employee => employee.business_id === employeeId)) {
    throw new GraphQLError(`Employee ${employeeId} is not an employee of this business`, {
      extensions: { code: 'NOT_FOUND' },
    });
  }
  return ownerId;
}

function assertMonth(asOfMonth: string) {
  if (!MONTH.test(asOfMonth)) {
    throw new GraphQLError(`asOfMonth must be YYYY-MM, got "${asOfMonth}"`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

export const leaveBalancesResolvers: SalariesModule.Resolvers = {
  Query: {
    employeeLeaveBalances: async (_, { employeeId }, { injector }) => {
      const ownerId = await ownerOfEmployee(injector, employeeId);
      return injector
        .get(LeaveBalancesProvider)
        .leaveBalancesByEmployeeLoader(ownerId)
        .load(employeeId);
    },
  },
  Mutation: {
    setEmployeeLeaveBalance: async (_, { input }, { injector }) => {
      assertMonth(input.asOfMonth);
      if (input.vacationDays == null && input.sicknessDays == null) {
        throw new GraphQLError('Give vacationDays, sicknessDays or both', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const ownerId = await ownerOfEmployee(injector, input.employeeId);
      const userId = (await injector.get(AuthContextProvider).getAuthContext())?.user?.userId;
      const row = await injector.get(LeaveBalancesProvider).upsertLeaveBalance({
        ownerId,
        employeeId: input.employeeId,
        asOfMonth: input.asOfMonth,
        vacationDays: input.vacationDays ?? null,
        sicknessDays: input.sicknessDays ?? null,
        note: input.note?.trim() || null,
        // on an existing entry, a field left out keeps its value; an explicit null clears it
        keepVacationDays: input.vacationDays === undefined,
        keepSicknessDays: input.sicknessDays === undefined,
        keepNote: input.note === undefined,
        createdBy: userId && UUID_REGEX.test(userId) ? userId : null,
      });
      if (!row) {
        throw new GraphQLError('Failed to save the leave balance');
      }
      return row;
    },
    deleteEmployeeLeaveBalance: async (_, { employeeId, asOfMonth }, { injector }) => {
      assertMonth(asOfMonth);
      const ownerId = await ownerOfEmployee(injector, employeeId);
      return injector
        .get(LeaveBalancesProvider)
        .deleteLeaveBalance({ ownerId, employeeId, asOfMonth });
    },
  },
  EmployeeLeaveBalance: {
    id: row => row.id,
    employeeId: row => row.employee_id,
    asOfMonth: row => row.as_of_month,
    vacationDays: row => (row.vacation_days == null ? null : Number(row.vacation_days)),
    sicknessDays: row => (row.sickness_days == null ? null : Number(row.sickness_days)),
    note: row => row.note,
  },
};
