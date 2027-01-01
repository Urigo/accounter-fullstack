import type { Injector } from 'graphql-modules';
import {
  NetSuiteSettingsProvider,
  type NetSuiteListEntry,
  type NetSuiteListKind,
  type NetSuiteListRow,
} from '../providers/netsuite-settings.provider.js';
import { NetSuiteProvider } from '../providers/netsuite.provider.js';
import type { NetSuiteContext } from './netsuite-context.helper.js';
import type { NetSuiteFormRecord } from './netsuite-forms.helper.js';

export const LIST_KINDS: NetSuiteListKind[] = [
  'SUBSIDIARY',
  'ACCOUNT',
  'EXPENSE_CATEGORY',
  'TAX_CODE',
  'EMPLOYEE',
  'FORM',
];

/** Reads NetSuite's lists and stores them in place of the copy that screens choose from */
export async function refreshLists(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
): Promise<void> {
  const netSuite = injector.get(NetSuiteProvider);
  const [subsidiaries, accounts, categories, { taxCodes }, employees, forms] = await Promise.all([
    netSuite.getSubsidiaries(),
    netSuite.getAccounts(),
    netSuite.getExpenseCategories(),
    netSuite.getTaxCodes(),
    netSuite.getEmployees(),
    netSuite.getForms(),
  ]);
  const lists = new Map<NetSuiteListKind, NetSuiteListEntry[]>([
    [
      'SUBSIDIARY',
      subsidiaries
        .filter(subsidiary => !subsidiary.isElimination)
        .map(({ id, name, currency, countryCode, parentId }) => ({
          id,
          number: null,
          name,
          details: { currency, countryCode, parentId },
          isInactive: false,
        })),
    ],
    [
      'ACCOUNT',
      accounts.map(({ id, number, name, type, currency, subsidiaryIds, isInactive }) => ({
        id,
        number,
        name,
        details: { type, currency, subsidiaryIds },
        isInactive,
      })),
    ],
    [
      'EXPENSE_CATEGORY',
      categories.map(({ id, name, accountId: expenseAccountId, subsidiaryIds, isInactive }) => ({
        id,
        number: null,
        name,
        details: { accountId: expenseAccountId, subsidiaryIds },
        isInactive,
      })),
    ],
    [
      'TAX_CODE',
      taxCodes.map(({ id, name, isInactive, ...details }) => ({
        id,
        number: null,
        name,
        details,
        isInactive,
      })),
    ],
    [
      'EMPLOYEE',
      employees.map(({ id, name, email, subsidiaryId, supervisorId, isInactive }) => ({
        id,
        number: null,
        name,
        details: { email, subsidiaryId, supervisorId },
        isInactive,
      })),
    ],
    [
      'FORM',
      forms.map(({ id, name, recordType }) => ({
        id,
        number: null,
        name,
        details: { recordType },
        isInactive: false,
      })),
    ],
  ]);
  await injector.get(NetSuiteSettingsProvider).replaceRecords(ownerId, accountId, lists);
}

/** One of NetSuite's lists as it was last stored, with what its details mean */
export type NetSuiteListItem = {
  id: string;
  number: string | null;
  name: string;
  isInactive: boolean;
  /** accounts: NetSuite's account type, e.g. `AcctPay` */
  accountType: string | null;
  /** accounts and subsidiaries: the currency they are kept in */
  currency: string | null;
  /** subsidiaries and tax codes: ISO country code, e.g. `IL` */
  countryCode: string | null;
  /** subsidiaries: the one above it */
  parentId: string | null;
  /** accounts, expense categories and tax codes: the subsidiaries that use it */
  subsidiaryIds: string[];
  /** expense categories: the account they post to */
  accountId: string | null;
  /** tax codes: a fraction, e.g. 0.18 */
  rate: number | null;
  /** tax codes: for what is sold, and never for what is bought */
  isForSales: boolean;
  /** tax codes: also for the subsidiaries below its own */
  includesChildren: boolean;
  /** employees */
  email: string | null;
  subsidiaryId: string | null;
  /** forms: what is made with it */
  recordType: NetSuiteFormRecord | null;
};

type Details = Partial<{
  type: string;
  currency: string | null;
  countryCode: string | null;
  parentId: string | null;
  subsidiaryIds: string[];
  accountId: string | null;
  rate: number | null;
  isForSales: boolean;
  includesChildren: boolean;
  email: string | null;
  subsidiaryId: string | null;
  recordType: NetSuiteFormRecord;
}>;

export function toListItem(row: NetSuiteListRow): NetSuiteListItem {
  const details = (row.details ?? {}) as Details;
  return {
    id: row.netsuite_id,
    number: row.number,
    name: row.name,
    isInactive: row.is_inactive,
    accountType: details.type ?? null,
    currency: details.currency ?? null,
    countryCode: details.countryCode ?? null,
    parentId: details.parentId ?? null,
    subsidiaryIds: details.subsidiaryIds ?? [],
    accountId: details.accountId ?? null,
    rate: details.rate ?? null,
    isForSales: details.isForSales ?? false,
    includesChildren: details.includesChildren ?? false,
    email: details.email ?? null,
    subsidiaryId: details.subsidiaryId ?? null,
    recordType: details.recordType ?? null,
  };
}

/** Whether a business can use an expense category: NetSuite refuses one of another subsidiary */
export function isUsableCategory(
  category: Pick<NetSuiteListItem, 'subsidiaryIds'>,
  subsidiaryId: string | null,
): boolean {
  const { subsidiaryIds } = category;
  return !subsidiaryId || subsidiaryIds.length === 0 || subsidiaryIds.includes(subsidiaryId);
}

type Subsidiary = Pick<NetSuiteListItem, 'id' | 'parentId' | 'countryCode'>;

/**
 * The subsidiaries that can use a tax code on what they buy; NetSuite refuses it from any other.
 * They are the ones it lists and, where it says so, those below them in its country.
 */
export function subsidiariesOfTaxCode(
  taxCode: Pick<
    NetSuiteListItem,
    'countryCode' | 'includesChildren' | 'isForSales' | 'subsidiaryIds'
  >,
  subsidiaries: ReadonlyMap<string, Subsidiary>,
): string[] {
  const listed = new Set(taxCode.subsidiaryIds);
  const isBelowListed = ({ parentId }: Subsidiary): boolean => {
    if (!parentId) {
      return false;
    }
    const parent = subsidiaries.get(parentId);
    // above one that the role may not see there may be one that is listed and hidden as well
    return (
      listed.has(parentId) ||
      (parent ? isBelowListed(parent) : [...listed].some(id => !subsidiaries.has(id)))
    );
  };
  const canUse = (subsidiary: Subsidiary): boolean => {
    if (listed.has(subsidiary.id)) {
      return true;
    }
    const isSameCountry =
      !taxCode.countryCode ||
      !subsidiary.countryCode ||
      taxCode.countryCode === subsidiary.countryCode;
    return (
      isSameCountry &&
      (listed.size === 0 || (taxCode.includesChildren && isBelowListed(subsidiary)))
    );
  };
  return taxCode.isForSales
    ? []
    : [...subsidiaries.values()].filter(canUse).map(subsidiary => subsidiary.id);
}

/** The stored lists, by kind and then by NetSuite id */
export type NetSuiteLists = Record<NetSuiteListKind, Map<string, NetSuiteListItem>>;

export async function storedLists(
  injector: Injector,
  { ownerId, accountId }: Pick<NetSuiteContext, 'ownerId' | 'accountId'>,
): Promise<NetSuiteLists> {
  const rows = await injector
    .get(NetSuiteSettingsProvider)
    .getRecords(ownerId, accountId, LIST_KINDS);
  const lists: NetSuiteLists = {
    SUBSIDIARY: new Map(),
    ACCOUNT: new Map(),
    EXPENSE_CATEGORY: new Map(),
    TAX_CODE: new Map(),
    EMPLOYEE: new Map(),
    FORM: new Map(),
  };
  for (const row of rows) {
    lists[row.kind as NetSuiteListKind].set(row.netsuite_id, toListItem(row));
  }
  return lists;
}
