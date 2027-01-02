import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { agentClientOf } from '@accounter/yoga-plugin-agent-api';
import type { FlightClass } from '../../../__generated__/types.js';
import { formatFinancialAmount, todayTimelessDate } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { FilesProvider } from '../../documents/providers/files.provider.js';
import { isOwner } from '../../payroll/helpers/payroll-access.helper.js';
import {
  assertBooksOpen,
  assertCanBook,
  assertStillTravels,
  bookExpense,
  unbookExpense,
} from '../helpers/book-expense.helper.js';
import { bookkeeper, expenseCaller } from '../helpers/callers.helper.js';
import {
  assertAsRead,
  assertCanApprove,
  assertWaitsForApproval,
  waitsForManager,
} from '../helpers/expense-rules.helper.js';
import { generateLedgers } from '../helpers/generate-ledgers.helper.js';
import { saveExpense } from '../helpers/save-expense.helper.js';
import {
  EmployeeExpensesProvider,
  SENT_STATUSES,
  type EmployeeExpenseFilters,
} from '../providers/employee-expenses.provider.js';
import { ExpenseEmployeesProvider } from '../providers/expense-employees.provider.js';
import { ExpenseTypesProvider } from '../providers/expense-types.provider.js';
import type { EmployeeExpensesModule } from '../types.js';
import { readTimes, requireReason } from './my-expenses.resolver.js';

/** The types of the business by id, read inside the scope of a write. */
async function typesById(
  injector: Injector,
  ownerId: string,
  client: Parameters<ExpenseTypesProvider['getTypes']>[1],
) {
  const types = await injector.get(ExpenseTypesProvider).getTypes(ownerId, client);
  return new Map(types.map(type => [type.id, type]));
}

/** The bookkeeper's side: the expenses of every employee, and what is decided about them. */
export const employeeExpensesResolvers: EmployeeExpensesModule.Resolvers = {
  Query: {
    employeeExpenses: async (_, { filters }, { injector }) => {
      const { businessId } = await expenseCaller(injector);
      const statuses = SENT_STATUSES.filter(status => filters?.statuses?.includes(status) ?? true);
      const wanted: EmployeeExpenseFilters = {
        statuses,
        employeeIds: filters?.employeeIds,
        businessTripIds: filters?.businessTripIds,
        onTrip: filters?.onTrip,
        fromDate: filters?.fromDate,
        toDate: filters?.toDate,
      };
      return injector.get(EmployeeExpensesProvider).getExpenses(businessId, wanted);
    },
  },
  Mutation: {
    saveEmployeeExpense: async (_, { employeeId, input, receipt }, { injector }) => {
      const { businessId: ownerId, userId } = await bookkeeper(injector);
      await injector.get(ExpenseEmployeesProvider).requireEmployee(ownerId, employeeId);
      return saveExpense(injector, {
        ownerId,
        employeeId,
        userId,
        input,
        receipt: receipt ?? null,
        submit: true,
        byEmployee: false,
      });
    },
    approveEmployeeExpenses: async (_, { expenses: read }, context, info) => {
      const { injector } = context;
      const caller = await bookkeeper(injector);
      const ownerId = caller.businessId;
      const adminContext = injector.get(AdminContextProvider);
      const { businessTrips } = await adminContext.getVerifiedAdminContext();
      const expenses = injector.get(EmployeeExpensesProvider);
      const readAt = readTimes(read);
      const ids = [...readAt.keys()];

      const chargeIds = await injector.get(TenantAwareDBClient).transaction(async client => {
        const ledgerLock = await adminContext.getLedgerLockForWrite(client, ownerId);
        const waiting = await expenses.lockExpenses(ownerId, ids, client);
        for (const expense of waiting) {
          assertCanApprove(expense, { isOwner: isOwner(caller) });
          assertAsRead(expense, readAt.get(expense.id));
          assertCanBook(expense, {
            ledgerLock,
            tripTaxCategoryId: businessTrips.businessTripTaxCategoryId,
          });
          await assertStillTravels(injector, expense, client);
        }
        const types = await typesById(injector, ownerId, client);
        const booked: string[] = [];
        // one after the other: they share the connection of the transaction
        for (const expense of waiting) {
          const records = await bookExpense(
            injector,
            {
              expense,
              type: types.get(expense.type_id)!,
              remarks: `Expense of ${expense.employee_name}`,
            },
            client,
          );
          await expenses.approve(
            { ownerId, id: expense.id, userId: caller.userId, ...records },
            client,
          );
          booked.push(records.chargeId);
        }
        return booked;
      });

      await generateLedgers(context, chargeIds, info);
      return expenses.requireExpenses(ownerId, ids);
    },
    rejectEmployeeExpense: async (_, { id, reason }, { injector }) => {
      const text = requireReason(reason);
      const { businessId: ownerId, userId } = await bookkeeper(injector);
      const expenses = injector.get(EmployeeExpensesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const [expense] = await expenses.lockExpenses(ownerId, [id], client);
        assertWaitsForApproval(expense!);
        await expenses.reject({ ownerId, id, reason: text, userId }, client);
        return expenses.requireExpense(ownerId, id, client);
      });
    },
    undoEmployeeExpenseApproval: async (_, { id }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      const adminContext = injector.get(AdminContextProvider);
      await adminContext.getVerifiedAdminContext();
      const expenses = injector.get(EmployeeExpensesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const ledgerLock = await adminContext.getLedgerLockForWrite(client, ownerId);
        const [expense] = await expenses.lockExpenses(ownerId, [id], client);
        assertCanTakeBack(expense!);
        assertBooksOpen(expense!, ledgerLock);
        await unbookExpense(injector, expense!, client);
        await expenses.returnToSubmitted(ownerId, id, client);
        return expenses.requireExpense(ownerId, id, client);
      });
    },
    markEmployeeExpensesPaid: async (_, { ids, paidAt }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      if (paidAt && paidAt > todayTimelessDate()) {
        throw new GraphQLError('An expense cannot be paid back on a day that has not come', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const expenses = injector.get(EmployeeExpensesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        const rows = await expenses.lockExpenses(ownerId, ids, client);
        if (rows.some(row => row.status !== 'APPROVED' && row.status !== 'PAID')) {
          throw new GraphQLError('Only approved expenses can be paid back', {
            extensions: { code: 'EXPENSE_STATUS' },
          });
        }
        // what NetSuite paid stays paid: the next look there would not say it again
        if (!paidAt && rows.some(row => row.status === 'PAID' && !row.marked_paid)) {
          throw new GraphQLError('NetSuite says this expense was paid back, so change that there', {
            extensions: { code: 'EXPENSE_STATUS' },
          });
        }
        await expenses.markPaid({ ownerId, ids, paidAt: paidAt ?? null }, client);
        return expenses.requireExpenses(ownerId, ids, client);
      });
    },
  },
  EmployeeExpense: {
    id: expense => expense.id,
    employeeId: expense => expense.employee_id,
    employeeName: expense => expense.employee_name,
    type: async (expense, _, { injector }) => {
      const type = await injector.get(ExpenseTypesProvider).typeByIdLoader.load(expense.type_id);
      if (!type) {
        throw new Error(`Type ${expense.type_id} of expense ${expense.id} not found`);
      }
      return type;
    },
    date: expense => expense.date,
    amount: expense => formatFinancialAmount(expense.amount, expense.currency),
    vat: expense =>
      expense.vat_amount === null
        ? null
        : formatFinancialAmount(expense.vat_amount, expense.currency),
    merchant: expense => expense.merchant,
    description: expense => expense.description,
    businessTripId: expense => expense.business_trip_id,
    businessTripName: expense => expense.trip_name,
    nights: expense => expense.nights,
    flightClass: expense => expense.flight_class as FlightClass | null,
    businessClassPriceUsd: expense =>
      expense.business_class_price_usd === null ? null : Number(expense.business_class_price_usd),
    rentalDays: expense => expense.rental_days,
    isFuel: expense => expense.is_fuel,
    receiptUrl: ({ receipt_file_id, owner_id, receipt_file_url }, _, { injector }) =>
      injector
        .get(FilesProvider)
        .addressOf({ fileId: receipt_file_id, ownerId: owner_id, recorded: receipt_file_url }),
    receiptImageUrl: ({ receipt_file_id, owner_id, receipt_image_url }, _, { injector }) =>
      injector
        .get(FilesProvider)
        .addressOf({ fileId: receipt_file_id, ownerId: owner_id, recorded: receipt_image_url }, 1),
    status: expense => expense.current_status,
    source: expense => expense.source,
    submittedAt: expense => expense.submitted_at,
    waitsForManager: expense => waitsForManager(expense),
    managerApprovedAt: expense => expense.manager_decided_at,
    decidedAt: expense => expense.decided_at,
    rejectionReason: expense => expense.rejection_reason,
    paidAt: expense => (expense.current_status === 'PAID' ? expense.paid_on : null),
    isMarkedPaid: expense => expense.marked_paid,
    possibleDuplicate: expense => expense.possible_duplicate,
    updatedAt: expense => expense.updated_at,
    charge: async (expense, _, { injector }) =>
      expense.charge_id
        ? ((await injector.get(ChargesProvider).getChargeByIdLoader.load(expense.charge_id)) ??
          null)
        : null,
    businessTrip: async (expense, _, { injector }) =>
      expense.business_trip_id
        ? ((await injector
            .get(BusinessTripsProvider)
            .getBusinessTripsByIdLoader.load(expense.business_trip_id)) ?? null)
        : null,
  },
  BusinessTrip: {
    employeeExpenses: (trip, _, context) => {
      refuseAgent(context);
      return context.injector
        .get(EmployeeExpensesProvider)
        .expensesByTripLoader.load({ ownerId: trip.owner_id, businessTripId: trip.id });
    },
  },
};

/**
 * Employees write the texts of their expenses, and an agent would read them as if they were
 * instructions. The queries that list expenses are closed to agents for that reason
 * (`QUERIES_CLOSED_TO_AGENTS`), which holds for root fields only, so the way through a trip is
 * closed here.
 */
function refuseAgent(context: GraphQLModules.ModuleContext) {
  if (agentClientOf((context as { request?: Request }).request)) {
    throw new GraphQLError(
      'BusinessTrip.employeeExpenses is not available to agents: the approved ones are also among the expenses of the trip',
      {
        extensions: {
          code: 'AGENT_FORBIDDEN',
          coordinate: 'BusinessTrip.employeeExpenses',
        },
      },
    );
  }
}

/** Throws unless the approval of the expense can be taken back. */
function assertCanTakeBack(expense: {
  status: string;
  current_status: string;
  source: string;
  netsuite_document_id: string | null;
}) {
  const refuse = (message: string) =>
    new GraphQLError(message, { extensions: { code: 'EXPENSE_STATUS' } });
  if (expense.source === 'NETSUITE') {
    throw refuse('This expense was entered in NetSuite, so it can only be changed there');
  }
  if (expense.current_status === 'PAID') {
    throw refuse('This expense was already paid back, so its approval cannot be taken back');
  }
  if (expense.status !== 'APPROVED') {
    throw refuse('This expense is not approved');
  }
  if (expense.netsuite_document_id) {
    throw refuse('This expense was already sent to NetSuite, so its approval cannot be taken back');
  }
}
