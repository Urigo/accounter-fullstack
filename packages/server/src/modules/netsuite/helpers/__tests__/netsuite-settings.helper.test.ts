import { describe, expect, it } from 'vitest';
import type { Mapping } from '../expense-types.helper.js';
import { toSettings, type NetSuiteSettings } from '../netsuite-context.helper.js';
import type { NetSuiteListItem, NetSuiteLists } from '../netsuite-lists.helper.js';
import {
  assertKnownForms,
  assertValidGroupCompany,
  assertValidSettings,
  mergeSettings,
  missingSteps,
} from '../netsuite-settings.helper.js';

const settings = (over: Partial<NetSuiteSettings> = {}): NetSuiteSettings => ({
  ...toSettings(null),
  ...over,
});

const item = (id: string, over: Partial<NetSuiteListItem>): [string, NetSuiteListItem] => [
  id,
  {
    id,
    number: id,
    name: `Item ${id}`,
    isInactive: false,
    accountType: null,
    currency: null,
    countryCode: null,
    parentId: null,
    subsidiaryIds: [],
    accountId: null,
    rate: null,
    isForSales: false,
    includesChildren: false,
    email: null,
    subsidiaryId: null,
    recordType: null,
    ...over,
  },
];
const account = (id: string, accountType: string) => item(id, { accountType });
const lists: NetSuiteLists = {
  SUBSIDIARY: new Map([account('3', '')]),
  ACCOUNT: new Map([
    account('210', 'AcctPay'),
    account('610', 'Bank'),
    account('620', 'Expense'),
    account('630', 'OthCurrLiab'),
  ]),
  EXPENSE_CATEGORY: new Map(),
  TAX_CODE: new Map(),
  EMPLOYEE: new Map(),
  FORM: new Map([
    item('105', { recordType: 'EXPENSE_REPORT' }),
    item('106', { recordType: 'JOURNAL_ENTRY' }),
  ]),
};

describe('mergeSettings', () => {
  it('keeps what is left out, and empties what is sent empty', () => {
    const current = settings({ subsidiaryId: '3', excessAccountId: '620', masavSenderCode: '54321' });
    expect(mergeSettings(current, { excessAccountId: null, masavSenderCode: ' ' })).toEqual({
      ...current,
      excessAccountId: null,
      masavSenderCode: null,
    });
  });

  it('writes names as NetSuite does until the business chooses what its bank reads', () => {
    expect(settings().masavTextEncoding).toBe('MASAV_7BIT');
    const chosen = mergeSettings(settings(), { masavTextEncoding: 'WINDOWS_1255' });
    expect(chosen.masavTextEncoding).toBe('WINDOWS_1255');
    expect(mergeSettings(chosen, { masavSenderCode: '54321' }).masavTextEncoding).toBe(
      'WINDOWS_1255',
    );
  });

  it('forgets the number of days when expenses are due on the day they were spent', () => {
    const current = settings({ dueRule: 'NET_DAYS', dueValue: 30 });
    expect(mergeSettings(current, { payIn: 'SPENT' }).dueValue).toBe(30);
    expect(mergeSettings(current, { dueRule: 'NEXT_MONTH_DAY', dueValue: 9 })).toMatchObject({
      dueRule: 'NEXT_MONTH_DAY',
      dueValue: 9,
    });
    expect(mergeSettings(current, { dueRule: 'SAME_DAY' }).dueValue).toBeNull();
  });
});

describe('assertValidSettings', () => {
  const problem = (over: Partial<NetSuiteSettings>) => {
    try {
      assertValidSettings(settings(over), lists);
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

  it('takes settings that NetSuite would take', () => {
    expect(problem({})).toBeNull();
    expect(
      problem({
        subsidiaryId: '3',
        employeePayableAccountId: '210',
        vendorPayableAccountId: '210',
        paymentAccountId: '610',
        excessAccountId: '620',
        dueRule: 'NEXT_MONTH_DAY',
        dueValue: 9,
        rateMarkup: 2.5,
        masavInstitutionCode: '12345678',
        masavSenderCode: '54321',
      }),
    ).toBeNull();
  });

  it.each([
    [{ excessAccountId: '999' }, /not in your NetSuite account/],
    [{ employeePayableAccountId: '610' }, /has to be of the type Accounts Payable/],
    [{ paymentAccountId: '630' }, /only be made from an account of the type Bank or Credit Card/],
    [{ subsidiaryId: '4' }, /This subsidiary is not in your NetSuite account/],
    [{ dueRule: 'NET_DAYS', dueValue: null }, /in how many days/],
    [{ dueRule: 'NET_DAYS', dueValue: 400 }, /in how many days/],
    [{ dueRule: 'NEXT_MONTH_DAY', dueValue: 0 }, /on which day of the next month/],
    [{ dueRule: 'NEXT_MONTH_DAY', dueValue: 1.5 }, /on which day of the next month/],
    [{ rateMarkup: 11 }, /between -10 and 10 percent/],
    [{ masavInstitutionCode: '1234' }, /institution code has 8 digits/],
    [{ masavSenderCode: 'abcde' }, /sender code has 5 digits/],
  ] as const)('refuses %j', (over, message) => {
    expect(problem(over)).toMatch(message);
  });
});

describe('assertValidGroupCompany', () => {
  const groupLists = {
    ACCOUNT: lists.ACCOUNT,
    SUBSIDIARY: new Map([account('3', ''), account('4', '')]),
  };
  const save = (receivableAccountId: string | null, payableAccountId: string | null) => () =>
    assertValidGroupCompany(
      { subsidiaryId: '4', receivableAccountId, payableAccountId },
      settings({ subsidiaryId: '3' }),
      groupLists,
    );

  it('takes accounts of what one owes and is owed, and none at all', () => {
    expect(save('630', '210')).not.toThrow();
    expect(save(null, null)).not.toThrow();
  });

  it('refuses a cost account and a bank account', () => {
    expect(save('620', null)).toThrow('receivable or payable');
    expect(save(null, '610')).toThrow('receivable or payable');
  });
});

describe('assertKnownForms', () => {
  it('takes a form of the kind of record it is chosen for, or none', () => {
    expect(() =>
      assertKnownForms({ expenseReportFormId: '105', journalFormId: '106' }, lists.FORM),
    ).not.toThrow();
    expect(() =>
      assertKnownForms({ journalFormId: null, paymentFormId: null }, lists.FORM),
    ).not.toThrow();
  });

  it.each([{ expenseReportFormId: '106' }, { journalFormId: '107' }, { paymentFormId: '105' }])(
    'refuses %j',
    input => {
      expect(() => assertKnownForms(input, lists.FORM)).toThrow(/One of the forms is not in/);
    },
  );
});

describe('missingSteps', () => {
  const mapping = (over: Partial<Mapping>): Mapping => ({
    categoryId: null,
    accountId: null,
    tripTaxCodeId: null,
    localTaxCodeId: null,
    ...over,
  });
  const ready = {
    settings: settings({ listsRefreshedAt: new Date(0) }),
    activeTypeIds: ['hotel'],
    mappings: new Map([['hotel', mapping({ categoryId: '8' })]]),
    linkedEmployees: 1,
  };

  it('is empty once expenses can be sent', () => {
    expect(missingSteps(ready)).toEqual([]);
  });

  it('lists everything on the first day, in the order it is done', () => {
    expect(
      missingSteps({
        settings: settings({ expenseTarget: 'JOURNAL_ENTRY' }),
        activeTypeIds: [],
        mappings: new Map(),
        linkedEmployees: 0,
      }),
    ).toEqual(['LISTS', 'EMPLOYEE_PAYABLE_ACCOUNT', 'EXPENSE_TYPES', 'EMPLOYEES']);
  });

  it('asks for categories in expense reports, and for accounts in journal entries', () => {
    expect(missingSteps({ ...ready, activeTypeIds: ['hotel', 'taxi'] })).toEqual([
      'EXPENSE_MAPPINGS',
    ]);
    const journal = {
      ...ready,
      settings: settings({
        listsRefreshedAt: new Date(0),
        expenseTarget: 'JOURNAL_ENTRY',
        employeePayableAccountId: '210',
      }),
    };
    expect(missingSteps(journal)).toEqual(['EXPENSE_MAPPINGS']);
    expect(
      missingSteps({ ...journal, mappings: new Map([['hotel', mapping({ accountId: '620' })]]) }),
    ).toEqual([]);
  });
});
