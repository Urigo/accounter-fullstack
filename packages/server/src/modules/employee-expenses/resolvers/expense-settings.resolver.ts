import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { isUniqueViolation } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { createInvitationForCurrentBusiness } from '../../auth/helpers/create-invitation.helper.js';
import { BusinessUsersProvider } from '../../auth/providers/business-users.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { PayrollWorkersProvider } from '../../payroll/providers/workers.provider.js';
import { bookkeeper, expenseCaller } from '../helpers/callers.helper.js';
import { DEFAULT_EXPENSE_TYPES } from '../helpers/default-types.helper.js';
import { createEmployeeBusiness } from '../helpers/employee-business.helper.js';
import type { ExpenseScope } from '../helpers/expense-rules.helper.js';
import { createTripTaxCategory } from '../helpers/trip-tax-category.helper.js';
import { ExpenseEmployeesProvider } from '../providers/expense-employees.provider.js';
import { ExpenseTypesProvider } from '../providers/expense-types.provider.js';
import type { EmployeeExpensesModule } from '../types.js';

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** Which employee a login of the business already belongs to, by name; null when to none. */
async function employeeOfLogin(
  injector: Injector,
  ownerId: string,
  userId: string,
): Promise<string | null> {
  const worker = await injector.get(PayrollWorkersProvider).getWorkerByUserId(ownerId, userId);
  const people = injector.get(ExpenseEmployeesProvider);
  const employeeId =
    worker?.business_id ?? (await people.getEmployeeIdOfUser({ ownerId, userId, readOnly: true }));
  return employeeId ? (await people.requireEmployee(ownerId, employeeId)).name : null;
}

/** Setting expenses up: the types to choose from, and the people. */
export const expenseSettingsResolvers: EmployeeExpensesModule.Resolvers = {
  Query: {
    employeeExpenseTypes: async (_, __, { injector }) => {
      const { businessId } = await expenseCaller(injector);
      return injector.get(ExpenseTypesProvider).getTypes(businessId);
    },
    expenseEmployees: async (_, __, { injector }) => {
      const { businessId } = await expenseCaller(injector);
      return injector.get(ExpenseEmployeesProvider).getEmployees(businessId);
    },
  },
  Mutation: {
    setUpEmployeeExpenses: async (_, { language }, context) => {
      const { injector } = context;
      const { businessId: ownerId, roleId } = await bookkeeper(injector);
      const { businessTrips } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const types = injector.get(ExpenseTypesProvider);
      return injector.get(TenantAwareDBClient).transaction(async client => {
        await types.lockSetup(ownerId, client);
        const existing = await types.getTypes(ownerId, client);
        if (existing.length > 0) {
          return existing;
        }
        // which tax category plays which part is the owner's to decide, as in updateAdminContext
        if (!businessTrips.businessTripTaxCategoryId && roleId === 'business_owner') {
          await createTripTaxCategory(context, {
            ownerId,
            name: language === 'HEBREW' ? 'נסיעות לחו״ל' : 'Business trips abroad',
          });
        }
        await types.insertTypes(
          DEFAULT_EXPENSE_TYPES.map((type, index) => ({
            ownerId,
            name: language === 'HEBREW' ? type.hebrew : type.english,
            scope: type.scope,
            tripCategory: type.tripCategory,
            taxCategoryId: null,
            needsReceipt: type.needsReceipt,
            isActive: true,
            position: index + 1,
          })),
          client,
        );
        return types.getTypes(ownerId, client);
      });
    },
    saveEmployeeExpenseType: async (_, { input }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      const provider = injector.get(ExpenseTypesProvider);
      const all = await provider.getTypes(ownerId);
      const current = input.id ? all.find(type => type.id === input.id) : undefined;
      if (input.id && !current) {
        throw new GraphQLError('This expense type was not found', {
          extensions: { code: 'NOT_FOUND' },
        });
      }
      const name = input.name?.trim() || current?.name;
      if (!name) {
        throw badInput('An expense type needs a name');
      }
      const scope = (input.scope ?? current?.scope ?? 'BOTH') as ExpenseScope;
      const tripCategory =
        scope === 'LOCAL' ? null : (input.tripCategory ?? current?.trip_category ?? null);
      if (scope !== 'LOCAL' && !tripCategory) {
        throw badInput('Choose what this type of expense counts as on a trip');
      }
      const taxCategoryId =
        input.taxCategoryId === undefined
          ? (current?.tax_category_id ?? null)
          : input.taxCategoryId;
      if (taxCategoryId && taxCategoryId !== current?.tax_category_id) {
        const category = await injector
          .get(TaxCategoriesProvider)
          .taxCategoryByIdLoader.load(taxCategoryId);
        if (!category || category instanceof Error || category.owner_id !== ownerId) {
          throw badInput('Choose one of the tax categories of the business');
        }
      }
      const fields = {
        ownerId,
        name,
        scope,
        tripCategory,
        taxCategoryId,
        needsReceipt: input.needsReceipt ?? current?.needs_receipt ?? true,
        isActive: input.isActive ?? current?.is_active ?? true,
        position:
          input.position ?? current?.position ?? Math.max(0, ...all.map(type => type.position)) + 1,
      };
      try {
        const saved = current
          ? await provider.updateType({ ...fields, id: current.id })
          : (await provider.insertTypes([fields]))[0];
        if (!saved) {
          throw new Error('Failed to save an expense type');
        }
        return saved;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw badInput('There is already an expense type with this name');
        }
        throw error;
      }
    },
    addExpenseEmployee: async (_, { businessId, name, email }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      const people = injector.get(ExpenseEmployeesProvider);
      if (businessId) {
        const business = await injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(businessId);
        if (!business || business instanceof Error || business.owner_id !== ownerId) {
          throw new GraphQLError('This business was not found', {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        await people.addEmployee({ ownerId, employeeId: businessId });
        return people.requireEmployee(ownerId, businessId);
      }
      const fullName = name?.trim();
      if (!fullName) {
        throw badInput('Write the name of the employee');
      }
      const { locality } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const employeeId = await injector.get(TenantAwareDBClient).transaction(async client => {
        const id = await createEmployeeBusiness(
          injector,
          { ownerId, name: fullName, email: email?.trim() || null, country: locality },
          client,
        );
        await people.addEmployee({ ownerId, employeeId: id }, client);
        return id;
      });
      return people.requireEmployee(ownerId, employeeId);
    },
    setExpenseManager: async (_, { employeeId, managerId }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      const people = injector.get(ExpenseEmployeesProvider);
      await people.requireEmployee(ownerId, employeeId);
      if (managerId) {
        if (managerId === employeeId) {
          throw badInput('An employee cannot approve their own expenses');
        }
        await people.requireEmployee(ownerId, managerId);
      }
      await people.setManager({ ownerId, employeeId, managerId: managerId ?? null });
      return people.requireEmployee(ownerId, employeeId);
    },
    inviteExpenseEmployee: async (_, { employeeId, email, inviteRemovedMember }, { injector }) => {
      const { businessId: ownerId } = await bookkeeper(injector);
      const people = injector.get(ExpenseEmployeesProvider);
      const workers = injector.get(PayrollWorkersProvider);
      const employee = await people.requireEmployee(ownerId, employeeId);
      if (employee.has_login) {
        throw new GraphQLError('This employee already has a login', {
          extensions: { code: 'EMPLOYEE_ALREADY_LINKED' },
        });
      }
      // Someone who already signs in to the business cannot accept an invitation to it, so their
      // login is linked at once.
      const memberId = await injector
        .get(BusinessUsersProvider)
        .getMemberIdByEmail(ownerId, email.trim().toLowerCase());
      if (memberId) {
        const takenBy = await employeeOfLogin(injector, ownerId, memberId);
        if (takenBy) {
          throw new GraphQLError(`This login already belongs to ${takenBy}`, {
            extensions: { code: 'EMPLOYEE_LOGIN_TAKEN' },
          });
        }
        await (employee.is_worker
          ? workers.linkWorkerToUser(ownerId, employeeId, memberId)
          : people.linkToUser({ ownerId, employeeId, userId: memberId }));
        return { employee: await people.requireEmployee(ownerId, employeeId), invitation: null };
      }
      const invitation = await createInvitationForCurrentBusiness(
        injector,
        email,
        'employee',
        inviteRemovedMember,
      );
      const invitationId = String(invitation.id);
      await (employee.is_worker
        ? workers.setWorkerInvitation(ownerId, employeeId, invitationId)
        : people.setInvitation({ ownerId, employeeId, invitationId }));
      return { employee: await people.requireEmployee(ownerId, employeeId), invitation };
    },
  },
  ExpenseEmployee: {
    id: employee => employee.id,
    name: employee => employee.name,
    email: employee => employee.email,
    hasLogin: employee => employee.has_login,
    invitationPending: employee => employee.invitation_pending,
    managerId: employee => employee.manager_id,
    managerName: employee => employee.manager_name,
    trips: (employee, _, { injector }) =>
      injector
        .get(ExpenseEmployeesProvider)
        .tripsByEmployeeLoader.load({ ownerId: employee.owner_id, employeeId: employee.id }),
  },
  EmployeeExpenseKind: {
    id: type => type.id,
    name: type => type.name,
    scope: type => type.scope as ExpenseScope,
    tripCategory: type => type.trip_category,
    needsReceipt: type => type.needs_receipt,
    isActive: type => type.is_active,
    position: type => type.position,
    taxCategory: async (type, _, { injector }) => {
      if (!type.tax_category_id) {
        return null;
      }
      const category = await injector
        .get(TaxCategoriesProvider)
        .taxCategoryByIdLoader.load(type.tax_category_id);
      return category && !(category instanceof Error) ? category : null;
    },
  },
};
