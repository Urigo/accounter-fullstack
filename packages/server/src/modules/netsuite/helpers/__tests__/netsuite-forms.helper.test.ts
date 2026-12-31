import { describe, expect, it } from 'vitest';
import { formIds, isDefaultForm, type NetSuiteFormRecord } from '../netsuite-forms.helper.js';

const form = (id: string, name: string, recordType: NetSuiteFormRecord) => ({
  id,
  name,
  recordType,
});
const forms = [
  form('201', 'Standard Expense Report', 'EXPENSE_REPORT'),
  form('202', 'IL Expense Report', 'EXPENSE_REPORT'),
  form('211', 'Standard Journal Entry', 'JOURNAL_ENTRY'),
  form('212', 'IL Journal Entry', 'JOURNAL_ENTRY'),
  form('221', 'Standard Bill Payment', 'BILL_PAYMENT'),
];
const chosen = { expenseReportFormId: null, journalFormId: null, paymentFormId: null };

describe('formIds', () => {
  it('takes the Israeli form while none is chosen, and leaves it to NetSuite without one', () => {
    expect(formIds(chosen, forms)).toEqual({
      EXPENSE_REPORT: '202',
      JOURNAL_ENTRY: '212',
      BILL_PAYMENT: null,
    });
    expect(formIds(chosen, [])).toEqual({
      EXPENSE_REPORT: null,
      JOURNAL_ENTRY: null,
      BILL_PAYMENT: null,
    });
  });

  it('takes the form that was chosen, for the kind of record it was chosen for', () => {
    expect(
      formIds({ ...chosen, expenseReportFormId: '201', paymentFormId: '221' }, forms),
    ).toMatchObject({ EXPENSE_REPORT: '201', BILL_PAYMENT: '221' });
  });

  it('does not send a form that NetSuite no longer has, nor one of another record', () => {
    expect(
      formIds({ ...chosen, expenseReportFormId: '299', journalFormId: '201' }, forms),
    ).toMatchObject({ EXPENSE_REPORT: '202', JOURNAL_ENTRY: '212' });
  });
});

describe('isDefaultForm', () => {
  it("goes by the name the localization gives the form of that record, not by a copy's name", () => {
    expect(forms.filter(isDefaultForm).map(({ id }) => id)).toEqual(['202', '212']);
    expect(isDefaultForm(form('9', 'IL Expense Report', 'JOURNAL_ENTRY'))).toBe(false);
    expect(isDefaultForm(form('9', 'IL Expense Report (2)', 'EXPENSE_REPORT'))).toBe(false);
  });
});
