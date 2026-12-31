import type { Injector } from 'graphql-modules';
import type { NetSuiteContext, NetSuiteSettings } from './netsuite-context.helper.js';
import { storedLists, type NetSuiteListItem } from './netsuite-lists.helper.js';

/** The records Accounter writes that are made with a form, as those of NetSuite's own screens are */
export type NetSuiteFormRecord = 'EXPENSE_REPORT' | 'JOURNAL_ENTRY' | 'BILL_PAYMENT';

/**
 * The forms that NetSuite's Israeli localization brings, by the names it gives them. The form of a
 * record decides which fields it keeps. On any other form NetSuite drops the Israeli ones without
 * saying so, such as the number of receipts that the detailed VAT file counts.
 */
const ISRAELI_FORMS: Record<NetSuiteFormRecord, string> = {
  EXPENSE_REPORT: 'IL Expense Report',
  JOURNAL_ENTRY: 'IL Journal Entry',
  BILL_PAYMENT: 'IL Bill Payment',
};

type Form = Pick<NetSuiteListItem, 'id' | 'name' | 'recordType'>;

/** Whether records are made with this form while the business has chosen none */
export function isDefaultForm({ name, recordType }: Pick<Form, 'name' | 'recordType'>): boolean {
  return recordType !== null && name === ISRAELI_FORMS[recordType];
}

/**
 * The form of each kind of record: the one the business chose, or else the Israeli one. Null leaves
 * it to NetSuite, which takes the form its role prefers.
 */
export function formIds(
  settings: Pick<NetSuiteSettings, 'expenseReportFormId' | 'journalFormId' | 'paymentFormId'>,
  forms: Iterable<Form>,
): Record<NetSuiteFormRecord, string | null> {
  const all = [...forms];
  const formOf = (recordType: NetSuiteFormRecord, chosenId: string | null) => {
    const own = all.filter(form => form.recordType === recordType);
    // a form that is gone from NetSuite counts as not chosen, since NetSuite would refuse it
    const form = own.find(({ id }) => id === chosenId) ?? own.find(isDefaultForm);
    return form?.id ?? null;
  };
  return {
    EXPENSE_REPORT: formOf('EXPENSE_REPORT', settings.expenseReportFormId),
    JOURNAL_ENTRY: formOf('JOURNAL_ENTRY', settings.journalFormId),
    BILL_PAYMENT: formOf('BILL_PAYMENT', settings.paymentFormId),
  };
}

export async function storedFormIds(
  injector: Injector,
  context: Pick<NetSuiteContext, 'ownerId' | 'accountId' | 'settings'>,
): Promise<Record<NetSuiteFormRecord, string | null>> {
  const { FORM } = await storedLists(injector, context);
  return formIds(context.settings, FORM.values());
}
