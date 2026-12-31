import type {
  NetSuiteGroupCompanyInput,
  NetSuiteSettingsInput,
  NetSuiteSetupStep,
} from '../../../__generated__/types.js';
import type { IUpsertNetSuiteSettingsParams } from '../types.js';
import type { Mappings } from './expense-types.helper.js';
import { badInput, type NetSuiteSettings } from './netsuite-context.helper.js';
import type { NetSuiteFormRecord } from './netsuite-forms.helper.js';
import type { NetSuiteListItem, NetSuiteLists } from './netsuite-lists.helper.js';

/** Both NetSuite's own screens and its payments work with accounts of this type only */
export const PAYABLE_ACCOUNT_TYPE = 'AcctPay';
/**
 * What NetSuite lets a payment be made from; it refuses any other account. A clearing account that a
 * whole batch is paid out of has one of these types too: Oracle's guide to MASAV payments has it as
 * a Credit Card account.
 */
export const PAYMENT_ACCOUNT_TYPES: ReadonlySet<string> = new Set(['Bank', 'CredCard']);

/** The types of account that what companies of a group owe each other is kept on */
export const GROUP_ACCOUNT_TYPES: ReadonlySet<string> = new Set([
  'AcctRec',
  'AcctPay',
  'OthCurrAsset',
  'OthAsset',
  'OthCurrLiab',
  'LongTermLiab',
]);

/** The settings with what was sent in place of them; a field that was left out keeps its value */
export function mergeSettings(
  current: NetSuiteSettings,
  input: NetSuiteSettingsInput,
): NetSuiteSettings {
  const text = (value: string | null | undefined, before: string | null) =>
    value === undefined ? before : value?.trim() || null;
  const dueRule = input.dueRule ?? current.dueRule;
  return {
    expenseTarget: input.expenseTarget ?? current.expenseTarget,
    subsidiaryId: text(input.subsidiaryId, current.subsidiaryId),
    employeePayableAccountId: text(
      input.employeePayableAccountId,
      current.employeePayableAccountId,
    ),
    expenseReportFormId: text(input.expenseReportFormId, current.expenseReportFormId),
    journalFormId: text(input.journalFormId, current.journalFormId),
    paymentFormId: text(input.paymentFormId, current.paymentFormId),
    tripTaxCodeId: text(input.tripTaxCodeId, current.tripTaxCodeId),
    localTaxCodeId: text(input.localTaxCodeId, current.localTaxCodeId),
    approveOnSend: input.approveOnSend ?? current.approveOnSend,
    dueRule,
    dueValue:
      dueRule === 'SAME_DAY'
        ? null
        : input.dueValue === undefined
          ? current.dueValue
          : input.dueValue,
    payIn: input.payIn ?? current.payIn,
    rateMarkup: input.rateMarkup ?? current.rateMarkup,
    excessAccountId: text(input.excessAccountId, current.excessAccountId),
    paymentAccountId: text(input.paymentAccountId, current.paymentAccountId),
    vendorPayableAccountId: text(input.vendorPayableAccountId, current.vendorPayableAccountId),
    masavInstitutionCode: text(input.masavInstitutionCode, current.masavInstitutionCode),
    masavSenderCode: text(input.masavSenderCode, current.masavSenderCode),
    masavTextEncoding: input.masavTextEncoding ?? current.masavTextEncoding,
    listsRefreshedAt: current.listsRefreshedAt,
  };
}

/** Throws, saying what is wrong, when NetSuite would refuse something that these settings lead to */
export function assertValidSettings(settings: NetSuiteSettings, lists: NetSuiteLists): void {
  const account = (id: string | null): NetSuiteListItem | null => {
    if (!id) {
      return null;
    }
    const found = lists.ACCOUNT.get(id);
    if (!found) {
      throw badInput(
        'One of the accounts is not in your NetSuite account, so refresh the lists and choose again',
      );
    }
    return found;
  };
  for (const id of [settings.employeePayableAccountId, settings.vendorPayableAccountId]) {
    const payable = account(id);
    if (payable && payable.accountType !== PAYABLE_ACCOUNT_TYPE) {
      throw badInput(
        'The account that owes employees or vendors has to be of the type Accounts Payable in NetSuite',
      );
    }
  }
  const payment = account(settings.paymentAccountId);
  if (payment && !PAYMENT_ACCOUNT_TYPES.has(payment.accountType ?? '')) {
    throw badInput(
      'Payments can only be made from an account of the type Bank or Credit Card in NetSuite',
    );
  }
  account(settings.excessAccountId);
  if (settings.subsidiaryId && !lists.SUBSIDIARY.has(settings.subsidiaryId)) {
    throw badInput('This subsidiary is not in your NetSuite account, or the role cannot see it');
  }
  if (settings.dueRule === 'NET_DAYS' && !isBetween(settings.dueValue, 0, 365)) {
    throw badInput('Write in how many days expenses are paid back, from 0 to 365');
  }
  if (settings.dueRule === 'NEXT_MONTH_DAY' && !isBetween(settings.dueValue, 1, 31)) {
    throw badInput('Write on which day of the next month expenses are paid back, from 1 to 31');
  }
  if (!isBetween(settings.rateMarkup, -10, 10, false)) {
    throw badInput('The change of the exchange rate has to be between -10 and 10 percent');
  }
  if (settings.masavInstitutionCode && !/^\d{8}$/.test(settings.masavInstitutionCode)) {
    throw badInput('The MASAV institution code has 8 digits');
  }
  if (settings.masavSenderCode && !/^\d{5}$/.test(settings.masavSenderCode)) {
    throw badInput('The MASAV sender code has 5 digits');
  }
}

/** Throws, saying what is wrong, when another company cannot be charged on these accounts */
export function assertValidGroupCompany(
  { subsidiaryId, receivableAccountId, payableAccountId }: NetSuiteGroupCompanyInput,
  settings: Pick<NetSuiteSettings, 'subsidiaryId'>,
  lists: Pick<NetSuiteLists, 'ACCOUNT' | 'SUBSIDIARY'>,
): void {
  const chosen = [receivableAccountId, payableAccountId].filter(id => !!id) as string[];
  if (!lists.SUBSIDIARY.has(subsidiaryId) || chosen.some(id => !lists.ACCOUNT.has(id))) {
    throw badInput(
      'One of the choices is not in your NetSuite account, so refresh the lists and choose again',
    );
  }
  if (subsidiaryId === settings.subsidiaryId) {
    throw badInput('Choose another company than the one whose books these are');
  }
  if (chosen.some(id => !GROUP_ACCOUNT_TYPES.has(lists.ACCOUNT.get(id)!.accountType ?? ''))) {
    throw badInput(
      'What companies owe each other goes on a receivable or payable account, or on another account of assets or liabilities',
    );
  }
}

/** Throws when a form that was just chosen is not one NetSuite makes this kind of record with */
export function assertKnownForms(input: NetSuiteSettingsInput, forms: NetSuiteLists['FORM']): void {
  const chosen: Array<[NetSuiteFormRecord, string | null | undefined]> = [
    ['EXPENSE_REPORT', input.expenseReportFormId],
    ['JOURNAL_ENTRY', input.journalFormId],
    ['BILL_PAYMENT', input.paymentFormId],
  ];
  if (chosen.some(([recordType, id]) => id && forms.get(id)?.recordType !== recordType)) {
    throw badInput(
      'One of the forms is not in your NetSuite account, so refresh the lists and choose again',
    );
  }
}

function isBetween(value: number | null, min: number, max: number, whole = true): boolean {
  return value !== null && value >= min && value <= max && (!whole || Number.isInteger(value));
}

export function toSettingsParams(
  ownerId: string,
  settings: NetSuiteSettings,
): IUpsertNetSuiteSettingsParams {
  const { listsRefreshedAt: _, ...values } = settings;
  return { ownerId, ...values };
}

/** What still has to be done before expenses can go to NetSuite, in the order it is done */
export function missingSteps(params: {
  settings: NetSuiteSettings;
  /** the types that employees can choose now */
  activeTypeIds: readonly string[];
  mappings: Mappings;
  linkedEmployees: number;
}): NetSuiteSetupStep[] {
  const { settings, activeTypeIds, mappings, linkedEmployees } = params;
  const isMapped = (typeId: string) =>
    settings.expenseTarget === 'EXPENSE_REPORT'
      ? !!mappings.get(typeId)?.categoryId
      : !!mappings.get(typeId)?.accountId;
  const steps: Array<[NetSuiteSetupStep, boolean]> = [
    ['LISTS', !settings.listsRefreshedAt],
    [
      'EMPLOYEE_PAYABLE_ACCOUNT',
      settings.expenseTarget === 'JOURNAL_ENTRY' && !settings.employeePayableAccountId,
    ],
    ['EXPENSE_TYPES', activeTypeIds.length === 0],
    ['EXPENSE_MAPPINGS', activeTypeIds.some(id => !isMapped(id))],
    ['EMPLOYEES', linkedEmployees === 0],
  ];
  return steps.filter(([, isMissing]) => isMissing).map(([step]) => step);
}
