import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { bookReader } from '../../employee-expenses/helpers/callers.helper.js';
import { ExpenseEmployeesProvider } from '../../employee-expenses/providers/expense-employees.provider.js';
import { ExpenseTypesProvider } from '../../employee-expenses/providers/expense-types.provider.js';
import { expenseMappings, typesOfSubjects } from '../helpers/expense-types.helper.js';
import { linkEmployees } from '../helpers/link-employees.helper.js';
import {
  badInput,
  netSuiteContext,
  toSettings,
  type NetSuiteContext,
} from '../helpers/netsuite-context.helper.js';
import { isDefaultForm } from '../helpers/netsuite-forms.helper.js';
import {
  isUsableCategory,
  refreshLists,
  storedLists,
  subsidiariesOfTaxCode,
} from '../helpers/netsuite-lists.helper.js';
import {
  assertKnownForms,
  assertValidGroupCompany,
  assertValidSettings,
  mergeSettings,
  missingSteps,
  toSettingsParams,
} from '../helpers/netsuite-settings.helper.js';
import { NetSuiteLinksProvider } from '../providers/netsuite-links.provider.js';
import { NetSuiteSettingsProvider } from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetSuiteEmployeeLinkProto, NetsuiteModule } from '../types.js';

/** The stored employees of the account, by name, with who each one is here */
async function employeeLinks(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
): Promise<NetSuiteEmployeeLinkProto[]> {
  const [{ EMPLOYEE }, links] = await Promise.all([
    storedLists(injector, context),
    injector.get(NetSuiteLinksProvider).getLinks(context.ownerId, context.accountId, ['employee']),
  ]);
  const employeeIds = new Map(links.map(link => [link.netsuite_id, link.business_id]));
  return [...EMPLOYEE.values()].map(employee => ({
    ...employee,
    employeeId: employeeIds.get(employee.id) ?? null,
  }));
}

async function employeeLink(
  injector: Injector,
  context: NetSuiteContext,
  netSuiteEmployeeId: string,
): Promise<NetSuiteEmployeeLinkProto> {
  const link = (await employeeLinks(injector, context)).find(
    employee => employee.id === netSuiteEmployeeId,
  );
  if (!link) {
    throw badInput(
      'This employee is not in your NetSuite account, so refresh the lists and choose again',
    );
  }
  return link;
}

/** Setting up what NetSuite and Accounter call the same things */
export const netSuiteSettingsResolvers: NetsuiteModule.Resolvers = {
  Query: {
    netSuiteSettings: async (_, __, { injector }) => {
      await bookReader(injector);
      const accountId = await injector.get(NetSuiteProvider).findAccountId();
      return accountId ? netSuiteContext(injector, { readsOnly: true }) : null;
    },
    netSuiteEmployees: async (_, __, { injector }) => {
      const { businessId: ownerId } = await bookReader(injector);
      const accountId = await injector.get(NetSuiteProvider).findAccountId();
      return accountId ? employeeLinks(injector, { ownerId, accountId }) : [];
    },
  },
  Mutation: {
    refreshNetSuiteLists: async (_, __, { injector }) => {
      const context = await netSuiteContext(injector);
      await refreshLists(injector, context);
      return netSuiteContext(injector);
    },
    saveNetSuiteSettings: async (_, { input }, { injector }) => {
      const context = await netSuiteContext(injector);
      const provider = injector.get(NetSuiteSettingsProvider);
      const lists = await storedLists(injector, context);
      assertKnownForms(input, lists.FORM);
      const saved = await injector.get(TenantAwareDBClient).transaction(async client => {
        const current = toSettings(await provider.getSettings(context.ownerId, client));
        const settings = mergeSettings(current, input);
        assertValidSettings(settings, lists);
        return provider.saveSettings(toSettingsParams(context.ownerId, settings), client);
      });
      return { ...context, settings: toSettings(saved) };
    },
    saveNetSuiteExpenseMappings: async (_, { mappings }, { injector }) => {
      const context = await netSuiteContext(injector);
      const { ownerId, accountId } = context;
      const [types, lists] = await Promise.all([
        injector.get(ExpenseTypesProvider).getTypes(ownerId),
        storedLists(injector, context),
      ]);
      const typeIds = new Set(types.map(type => type.id));
      for (const mapping of mappings) {
        if (!typeIds.has(mapping.typeId)) {
          throw badInput('This expense type was not found');
        }
        if (
          (mapping.categoryId && !lists.EXPENSE_CATEGORY.has(mapping.categoryId)) ||
          (mapping.accountId && !lists.ACCOUNT.has(mapping.accountId)) ||
          (mapping.tripTaxCodeId && !lists.TAX_CODE.has(mapping.tripTaxCodeId)) ||
          (mapping.localTaxCodeId && !lists.TAX_CODE.has(mapping.localTaxCodeId))
        ) {
          throw badInput(
            'One of the choices is not in your NetSuite account, so refresh the lists and choose again',
          );
        }
      }
      await injector.get(NetSuiteSettingsProvider).saveMappings(ownerId, accountId, mappings);
      return context;
    },
    addExpenseTypesFromNetSuite: async (_, { categoryIds }, { injector }) => {
      const context = await netSuiteContext(injector);
      const { EXPENSE_CATEGORY } = await storedLists(injector, context);
      const subjects = categoryIds.map(id => {
        const category = EXPENSE_CATEGORY.get(id);
        if (!category) {
          throw badInput(
            'One of the choices is not in your NetSuite account, so refresh the lists and choose again',
          );
        }
        return { categoryId: id, accountId: null, name: category.name };
      });
      await typesOfSubjects(injector, context, subjects);
      return context;
    },
    saveNetSuiteGroupCompany: async (_, { input }, { injector }) => {
      const context = await netSuiteContext(injector);
      assertValidGroupCompany(input, context.settings, await storedLists(injector, context));
      await injector
        .get(NetSuiteSettingsProvider)
        .saveGroupCompany(context.ownerId, context.accountId, input);
      return context;
    },
    importNetSuiteEmployees: async (_, { netSuiteEmployeeIds }, { injector }) => {
      const context = await netSuiteContext(injector);
      const employees = await injector.get(NetSuiteProvider).getEmployees();
      const known = new Set(employees.map(employee => employee.id));
      if (netSuiteEmployeeIds.some(id => !known.has(id))) {
        throw badInput(
          'This employee is not in your NetSuite account, so refresh the lists and choose again',
        );
      }
      await linkEmployees(injector, context, new Set(netSuiteEmployeeIds), employees);
      const wanted = new Set(netSuiteEmployeeIds);
      return (await employeeLinks(injector, context)).filter(({ id }) => wanted.has(id));
    },
    linkNetSuiteEmployee: async (_, { netSuiteEmployeeId, employeeId }, { injector }) => {
      const context = await netSuiteContext(injector);
      const { ownerId, accountId: netsuiteAccountId } = context;
      const links = injector.get(NetSuiteLinksProvider);
      await employeeLink(injector, context, netSuiteEmployeeId);
      const key = {
        ownerId,
        netsuiteAccountId,
        recordType: 'employee' as const,
        netsuiteId: netSuiteEmployeeId,
      };
      if (employeeId) {
        await injector.get(ExpenseEmployeesProvider).requireEmployee(ownerId, employeeId);
        await links.setLink({ ...key, businessId: employeeId });
      } else {
        await links.deleteLink(key);
      }
      return employeeLink(injector, context, netSuiteEmployeeId);
    },
  },
  NetSuiteSettings: {
    id: context => context.accountId,
    accountId: context => context.accountId,
    expenseTarget: ({ settings }) => settings.expenseTarget,
    subsidiaryId: ({ settings }) => settings.subsidiaryId,
    employeePayableAccountId: ({ settings }) => settings.employeePayableAccountId,
    expenseReportFormId: ({ settings }) => settings.expenseReportFormId,
    journalFormId: ({ settings }) => settings.journalFormId,
    paymentFormId: ({ settings }) => settings.paymentFormId,
    tripTaxCodeId: ({ settings }) => settings.tripTaxCodeId,
    localTaxCodeId: ({ settings }) => settings.localTaxCodeId,
    approveOnSend: ({ settings }) => settings.approveOnSend,
    dueRule: ({ settings }) => settings.dueRule,
    dueValue: ({ settings }) => settings.dueValue,
    payIn: ({ settings }) => settings.payIn,
    rateMarkup: ({ settings }) => settings.rateMarkup,
    excessAccountId: ({ settings }) => settings.excessAccountId,
    paymentAccountId: ({ settings }) => settings.paymentAccountId,
    vendorPayableAccountId: ({ settings }) => settings.vendorPayableAccountId,
    masavInstitutionCode: ({ settings }) => settings.masavInstitutionCode,
    masavSenderCode: ({ settings }) => settings.masavSenderCode,
    masavTextEncoding: ({ settings }) => settings.masavTextEncoding,
    listsRefreshedAt: ({ settings }) => settings.listsRefreshedAt,
    subsidiaries: async (context, _, { injector }) =>
      [...(await storedLists(injector, context)).SUBSIDIARY.values()].map(subsidiary => ({
        id: subsidiary.id,
        name: subsidiary.name,
        countryCode: subsidiary.countryCode,
        currency: subsidiary.currency,
        isElimination: false,
      })),
    accounts: async (context, _, { injector }) =>
      [...(await storedLists(injector, context)).ACCOUNT.values()].map(account => ({
        id: account.id,
        number: account.number,
        name: account.name,
        type: account.accountType,
        currency: account.currency,
        subsidiaryIds: account.subsidiaryIds,
        isInactive: account.isInactive,
      })),
    expenseCategories: async (context, _, { injector }) => {
      const { EXPENSE_CATEGORY, ACCOUNT } = await storedLists(injector, context);
      return [...EXPENSE_CATEGORY.values()]
        .filter(category => isUsableCategory(category, context.settings.subsidiaryId))
        .map(category => ({
          ...category,
          description: null,
          accountName: category.accountId ? (ACCOUNT.get(category.accountId)?.name ?? null) : null,
        }));
    },
    taxCodes: async (context, _, { injector }) => {
      const { TAX_CODE, SUBSIDIARY } = await storedLists(injector, context);
      return [...TAX_CODE.values()].map(taxCode => ({
        id: taxCode.id,
        name: taxCode.name,
        rate: taxCode.rate === null ? null : Math.round(taxCode.rate * 1e6) / 1e4,
        subsidiaryIds: subsidiariesOfTaxCode(taxCode, SUBSIDIARY),
        isInactive: taxCode.isInactive,
      }));
    },
    forms: async (context, _, { injector }) =>
      [...(await storedLists(injector, context)).FORM.values()].flatMap(form =>
        form.recordType
          ? [
              {
                id: form.id,
                name: form.name,
                recordType: form.recordType,
                isDefault: isDefaultForm(form),
              },
            ]
          : [],
      ),
    expenseMappings: async (context, _, { injector }) => {
      const [types, mappings] = await Promise.all([
        injector.get(ExpenseTypesProvider).getTypes(context.ownerId),
        expenseMappings(injector, context),
      ]);
      return types.map(type => ({ type, mapping: mappings.get(type.id) }));
    },
    groupCompanies: async (context, _, { injector }) => {
      const { ownerId, accountId, settings } = context;
      if (!settings.subsidiaryId) {
        return [];
      }
      const [{ SUBSIDIARY }, rows] = await Promise.all([
        storedLists(injector, context),
        injector.get(NetSuiteSettingsProvider).getGroupCompanies(ownerId, accountId),
      ]);
      const chosen = new Map(rows.map(row => [row.subsidiary_id, row]));
      return [...SUBSIDIARY.values()]
        .filter(({ id }) => id !== settings.subsidiaryId)
        .map(({ id, name, currency }) => ({
          id,
          name,
          currency,
          receivableAccountId: chosen.get(id)?.receivable_account_id ?? null,
          payableAccountId: chosen.get(id)?.payable_account_id ?? null,
        }));
    },
    missing: async (context, _, { injector }) => {
      const { ownerId, accountId, settings } = context;
      const [types, mappings, links] = await Promise.all([
        injector.get(ExpenseTypesProvider).getTypes(ownerId),
        expenseMappings(injector, context),
        injector.get(NetSuiteLinksProvider).getLinks(ownerId, accountId, ['employee']),
      ]);
      return missingSteps({
        settings,
        activeTypeIds: types.filter(type => type.is_active).map(type => type.id),
        mappings,
        linkedEmployees: links.length,
      });
    },
  },
  NetSuiteExpenseMapping: {
    id: ({ type }) => type.id,
    type: ({ type }) => type,
    categoryId: ({ mapping }) => mapping?.categoryId ?? null,
    accountId: ({ mapping }) => mapping?.accountId ?? null,
    tripTaxCodeId: ({ mapping }) => mapping?.tripTaxCodeId ?? null,
    localTaxCodeId: ({ mapping }) => mapping?.localTaxCodeId ?? null,
  },
  NetSuiteEmployeeLink: {
    id: employee => employee.id,
    name: employee => employee.name,
    email: employee => employee.email,
    subsidiaryId: employee => employee.subsidiaryId,
    isInactive: employee => employee.isInactive,
    employee: async (employee, _, { injector }) => {
      if (!employee.employeeId) {
        return null;
      }
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const person = await injector
        .get(ExpenseEmployeesProvider)
        .employeeByIdLoader.load({ ownerId, employeeId: employee.employeeId });
      return person ?? null;
    },
  },
};
