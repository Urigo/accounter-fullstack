import type { Injector } from 'graphql-modules';
import type { EmployeeExpenseRow } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { NetSuiteSettingsProvider } from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import { expenseMappings, taxCodeOf, type Mappings } from './expense-types.helper.js';
import { netSuiteContext, type NetSuiteSettings } from './netsuite-context.helper.js';
import { storedLists, type NetSuiteLists } from './netsuite-lists.helper.js';

type Rules = { settings: NetSuiteSettings; lists: NetSuiteLists; mappings: Mappings };

/** Read once for a request, whatever the number of expenses in it */
const rulesOfRequest = new WeakMap<NetSuiteSettingsProvider, Promise<Rules | null>>();

async function readRules(injector: Injector): Promise<Rules | null> {
  if (!(await injector.get(NetSuiteProvider).findAccountId())) {
    return null;
  }
  const context = await netSuiteContext(injector, { readsOnly: true });
  const [lists, mappings] = await Promise.all([
    storedLists(injector, context),
    expenseMappings(injector, context),
  ]);
  return { settings: context.settings, lists, mappings };
}

export type ExpenseBooking = {
  category: string | null;
  accountNumber: string | null;
  accountName: string | null;
  taxCodeId: string | null;
  taxCode: string | null;
};

/** How NetSuite books an expense, in the words and numbers of its own lists */
export async function expenseBooking(
  injector: Injector,
  expense: Pick<EmployeeExpenseRow, 'type_id' | 'tax_code_id' | 'business_trip_id'>,
): Promise<ExpenseBooking | null> {
  const request = injector.get(NetSuiteSettingsProvider);
  let rules = rulesOfRequest.get(request);
  if (!rules) {
    rules = readRules(injector);
    rulesOfRequest.set(request, rules);
  }
  const known = await rules;
  const mapping = known?.mappings.get(expense.type_id);
  if (!known || (!mapping?.categoryId && !mapping?.accountId)) {
    return null;
  }
  const { settings, lists } = known;
  const account = mapping.accountId ? lists.ACCOUNT.get(mapping.accountId) : undefined;
  const taxCodeId = taxCodeOf(expense, mapping, settings);
  return {
    category: mapping.categoryId
      ? (lists.EXPENSE_CATEGORY.get(mapping.categoryId)?.name ?? null)
      : null,
    accountNumber: account?.number ?? null,
    accountName: account?.name ?? null,
    taxCodeId,
    taxCode: taxCodeId ? (lists.TAX_CODE.get(taxCodeId)?.name ?? null) : null,
  };
}
