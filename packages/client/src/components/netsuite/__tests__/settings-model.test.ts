import { describe, expect, it } from 'vitest';
import {
  MasavTextEncoding,
  NetSuiteDueRule,
  NetSuiteExpenseTarget,
  NetSuiteFormRecord,
  NetSuitePayIn,
} from '../../../gql/schema-types.js';
import {
  accountLabel,
  accountOptions,
  bookingSchema,
  chosenFormId,
  formChoices,
  PAYABLE_ACCOUNT_TYPES,
  paymentsSchema,
  taxCodeLabel,
  taxCodeOptions,
  toBookingInput,
  toBookingValues,
  toPaymentsInput,
  type Account,
  type BookingValues,
} from '../netsuite-settings/settings-model.js';

const account = (changes: Partial<Account> & { id: string }): Account => ({
  number: changes.id,
  name: 'Account',
  type: 'Expense',
  subsidiaryIds: [],
  isInactive: false,
  ...changes,
});

const values: BookingValues = {
  expenseTarget: NetSuiteExpenseTarget.ExpenseReport,
  subsidiaryId: null,
  employeePayableAccountId: '2010',
  excessAccountId: null,
  tripTaxCodeId: null,
  localTaxCodeId: null,
  approveOnSend: false,
  dueRule: NetSuiteDueRule.SameDay,
  dueValue: '',
  payIn: NetSuitePayIn.Local,
  rateMarkup: '0',
  expenseReportFormId: null,
  journalFormId: null,
};

const FORMS = [
  { id: '104', name: 'Standard Expense Report', isDefault: false },
  { id: '105', name: 'IL Expense Report', isDefault: true },
].map(form => ({ ...form, recordType: NetSuiteFormRecord.ExpenseReport }));

function problems(changes: Partial<BookingValues>): Record<string, string> {
  const result = bookingSchema.safeParse({ ...values, ...changes });
  return Object.fromEntries(
    result.success ? [] : result.error.issues.map(({ path, message }) => [path.join('.'), message]),
  );
}

describe('the accounts to choose from', () => {
  it('shows the number once', () => {
    expect(accountLabel({ number: '2010', name: 'Payable Employees' })).toBe(
      '2010 Payable Employees',
    );
    expect(accountLabel({ number: '2010', name: '2010 Payable Employees' })).toBe(
      '2010 Payable Employees',
    );
    expect(accountLabel({ number: null, name: 'Payable Employees' })).toBe('Payable Employees');
  });

  it('lists those in use, of the type asked for', () => {
    const accounts = [
      account({ id: '1', type: 'AcctPay' }),
      account({ id: '2', type: 'AcctPay', isInactive: true }),
      account({ id: '3', type: 'Bank' }),
    ];
    const ids = (options: Parameters<typeof accountOptions>[1]) =>
      accountOptions(accounts, options).map(({ value }) => value);
    expect(ids({ types: PAYABLE_ACCOUNT_TYPES })).toEqual(['1']);
    expect(ids({ exceptTypes: ['Bank'] })).toEqual(['1']);
    // what was chosen before still shows, whatever became of it
    expect(ids({ types: PAYABLE_ACCOUNT_TYPES, keepId: '2' })).toEqual(['1', '2']);
  });

  it('leaves out the accounts of other subsidiaries', () => {
    const accounts = [
      account({ id: 'everyone' }),
      account({ id: 'ours', subsidiaryIds: ['a', 'b'] }),
      account({ id: 'theirs', subsidiaryIds: ['c'] }),
    ];
    expect(accountOptions(accounts, { subsidiaryId: 'a' }).map(({ value }) => value)).toEqual([
      'everyone',
      'ours',
    ]);
  });
});

describe('the tax codes to choose from', () => {
  it('adds the rate where the name does not say it', () => {
    expect(taxCodeLabel({ name: 'Petty cash', rate: 18 })).toBe('Petty cash (18%)');
    expect(taxCodeLabel({ name: 'Petty cash 18%', rate: 18 })).toBe('Petty cash 18%');
    expect(taxCodeLabel({ name: 'Unknown', rate: null })).toBe('Unknown');
  });

  it('leaves out those that are no longer used', () => {
    const codes = [
      { id: '1', name: 'New', rate: 18, subsidiaryIds: ['3'], isInactive: false },
      { id: '2', name: 'Old', rate: 17, subsidiaryIds: ['3'], isInactive: true },
    ];
    expect(taxCodeOptions(codes).map(({ value }) => value)).toEqual(['1']);
    expect(taxCodeOptions(codes, { keepId: '2' }).map(({ value }) => value)).toEqual(['1', '2']);
  });

  it('leaves out those that NetSuite refuses from the company', () => {
    const code = { name: 'Input', rate: 18, isInactive: false };
    const codes = [
      { ...code, id: 'ours', subsidiaryIds: ['3', '4'] },
      { ...code, id: 'theirs', subsidiaryIds: ['4'] },
      { ...code, id: 'sales', subsidiaryIds: [] },
    ];
    const values = (choice: Parameters<typeof taxCodeOptions>[1]) =>
      taxCodeOptions(codes, choice).map(({ value }) => value);
    expect(values({ subsidiaryId: '3' })).toEqual(['ours']);
    expect(values({ subsidiaryId: '3', keepId: 'theirs' })).toEqual(['ours', 'theirs']);
    // before a company is chosen
    expect(values({ subsidiaryId: null })).toEqual(['ours', 'theirs']);
  });
});

describe('how expenses are booked', () => {
  it('takes the settings as they are', () => {
    expect(problems({})).toEqual({});
  });

  it('needs the account of the employees for a journal entry', () => {
    expect(
      problems({
        expenseTarget: NetSuiteExpenseTarget.JournalEntry,
        employeePayableAccountId: null,
      }),
    ).toEqual({
      employeePayableAccountId: 'A journal entry needs the account that owes employees',
    });
    // NetSuite chooses the account of an expense report itself
    expect(problems({ employeePayableAccountId: null })).toEqual({});
  });

  it.each([
    [NetSuiteDueRule.NetDays, '30', null],
    [NetSuiteDueRule.NetDays, '0', null],
    [NetSuiteDueRule.NetDays, '', 'A number of days from 0 to 365'],
    [NetSuiteDueRule.NetDays, '366', 'A number of days from 0 to 365'],
    [NetSuiteDueRule.NetDays, '1.5', 'A number of days from 0 to 365'],
    [NetSuiteDueRule.NextMonthDay, '9', null],
    [NetSuiteDueRule.NextMonthDay, '0', 'A day of the month, from 1 to 31'],
    [NetSuiteDueRule.NextMonthDay, '32', 'A day of the month, from 1 to 31'],
    [NetSuiteDueRule.SameDay, 'left over', null],
  ])('checks when it is due: %s %s', (dueRule, dueValue, problem) => {
    expect(problems({ dueRule, dueValue })).toEqual(problem ? { dueValue: problem } : {});
  });

  it('keeps the markup of the rate small, so that 105 is not taken for 5', () => {
    expect(problems({ rateMarkup: '1.5' })).toEqual({});
    expect(problems({ rateMarkup: '' })).toEqual({});
    expect(problems({ rateMarkup: '105' })).toEqual({
      rateMarkup: 'Between -10 and 10 percent',
    });
    expect(problems({ rateMarkup: 'a lot' })).toEqual({
      rateMarkup: 'Between -10 and 10 percent',
    });
  });

  it('sends the days only with a rule that has them', () => {
    expect(toBookingInput({ ...values, dueValue: '30' }).dueValue).toBeNull();
    expect(
      toBookingInput({ ...values, dueRule: NetSuiteDueRule.NetDays, dueValue: '30' }).dueValue,
    ).toBe(30);
    expect(toBookingInput({ ...values, rateMarkup: '' }).rateMarkup).toBe(0);
  });

  it('opens what was saved, unchanged', () => {
    const saved = {
      ...values,
      dueRule: NetSuiteDueRule.NextMonthDay,
      dueValue: 9,
      rateMarkup: 1.5,
      expenseReportFormId: '104',
      journalFormId: null,
    };
    expect(toBookingInput(toBookingValues({ ...saved, forms: FORMS }))).toEqual(saved);
  });
});

describe('the forms to choose from', () => {
  it('names the one that is used while none is chosen', () => {
    expect(formChoices(FORMS, NetSuiteFormRecord.ExpenseReport)).toEqual({
      options: [
        { value: '104', label: 'Standard Expense Report' },
        { value: '105', label: 'IL Expense Report' },
      ],
      emptyLabel: 'Automatic: IL Expense Report',
    });
    expect(formChoices(FORMS, NetSuiteFormRecord.JournalEntry)).toEqual({
      options: [],
      emptyLabel: "NetSuite's own choice",
    });
  });

  it('forgets a form that NetSuite no longer has', () => {
    expect(chosenFormId(FORMS, '104')).toBe('104');
    expect(chosenFormId(FORMS, '999')).toBeNull();
    expect(chosenFormId(FORMS, null)).toBeNull();
  });
});

describe('how the bank is paid', () => {
  const codes = (masavInstitutionCode: string, masavSenderCode: string) =>
    paymentsSchema.safeParse({
      paymentAccountId: null,
      vendorPayableAccountId: null,
      paymentFormId: null,
      masavInstitutionCode,
      masavSenderCode,
      masavTextEncoding: MasavTextEncoding.Windows_1255,
    });

  it('takes both codes, or neither', () => {
    expect(codes('12345678', '54321').success).toBe(true);
    expect(codes('', '').success).toBe(true);
    expect(codes('1234567', '54321').success).toBe(false);
    expect(codes('12345678', '5432').success).toBe(false);
  });

  it('clears a code that was emptied', () => {
    const { data } = codes('', '54321');
    expect(toPaymentsInput(data!)).toEqual({
      paymentAccountId: null,
      vendorPayableAccountId: null,
      paymentFormId: null,
      masavInstitutionCode: null,
      masavSenderCode: '54321',
      masavTextEncoding: 'WINDOWS_1255',
    });
  });
});
