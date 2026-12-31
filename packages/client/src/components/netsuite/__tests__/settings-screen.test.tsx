// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EmployeeExpenseScope,
  MasavTextEncoding,
  NetSuiteDueRule,
  NetSuiteExpenseTarget,
  NetSuiteFormRecord,
  NetSuitePayIn,
  NetSuiteSetupStep,
} from '../../../gql/schema-types.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { NetSuiteSettings } from '../netsuite-settings/index.js';

const { queryMock, refresh, readLists, save, saveMapping, saveCompany, bringIn, link } = vi.hoisted(
  () => ({
    queryMock: vi.fn(),
    refresh: vi.fn(),
    readLists: vi.fn(async () => true),
    save: vi.fn(async () => true),
    saveMapping: vi.fn(async () => true),
    saveCompany: vi.fn(async () => true),
    bringIn: vi.fn(async () => true),
    link: vi.fn(async () => true),
  }),
);

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-netsuite-settings.js', () => ({
  useRefreshNetSuiteLists: () => ({ fetching: false, refreshNetSuiteLists: readLists }),
  useSaveNetSuiteSettings: () => ({ fetching: false, saveNetSuiteSettings: save }),
  useSaveNetSuiteExpenseMapping: () => ({
    fetching: false,
    saveNetSuiteExpenseMapping: saveMapping,
  }),
  useSaveNetSuiteGroupCompany: () => ({ fetching: false, saveNetSuiteGroupCompany: saveCompany }),
  useImportNetSuiteEmployees: () => ({ fetching: false, importNetSuiteEmployees: bringIn }),
  useLinkNetSuiteEmployee: () => ({ fetching: false, linkNetSuiteEmployee: link }),
}));

const SETTINGS = {
  id: 'settings',
  accountId: 'TSTDRV1234567',
  expenseTarget: NetSuiteExpenseTarget.JournalEntry as NetSuiteExpenseTarget,
  subsidiaryId: '3',
  employeePayableAccountId: '210',
  expenseReportFormId: null as string | null,
  journalFormId: null,
  paymentFormId: null,
  tripTaxCodeId: null,
  localTaxCodeId: '72',
  approveOnSend: true,
  dueRule: NetSuiteDueRule.NetDays,
  dueValue: 30,
  payIn: NetSuitePayIn.Local,
  rateMarkup: 1.5,
  excessAccountId: null,
  paymentAccountId: null,
  vendorPayableAccountId: null,
  masavInstitutionCode: null as string | null,
  masavSenderCode: null as string | null,
  masavTextEncoding: MasavTextEncoding.Masav_7Bit as MasavTextEncoding,
  listsRefreshedAt: '2026-12-30T10:00:00.000Z' as string | null,
  subsidiaries: [{ id: '3', name: 'Example Labs' }],
  accounts: [
    {
      id: '210',
      number: '2010',
      name: 'Payable Employees',
      type: 'OthCurrLiab',
      subsidiaryIds: ['3'],
      isInactive: false,
    },
    {
      id: '610',
      number: '6200',
      name: 'Travel: Hotels',
      type: 'Expense',
      subsidiaryIds: ['3'],
      isInactive: false,
    },
  ],
  expenseCategories: [{ id: '8', name: 'Hotels', accountId: '610', isInactive: false }],
  taxCodes: [
    { id: '72', name: 'Regular input', rate: 18, subsidiaryIds: ['3'], isInactive: false },
  ],
  forms: [
    { id: '201', name: 'Standard Expense Report', isDefault: false },
    { id: '202', name: 'IL Expense Report', isDefault: true },
  ].map(form => ({ ...form, recordType: NetSuiteFormRecord.ExpenseReport })),
  expenseMappings: [
    {
      id: 'hotel-type',
      type: {
        id: 'hotel-type',
        name: 'Hotel',
        scope: EmployeeExpenseScope.Trip,
        isActive: true,
      },
      categoryId: '8',
      accountId: null,
      tripTaxCodeId: null,
      localTaxCodeId: null,
    },
  ],
  groupCompanies: [] as Array<{
    id: string;
    name: string;
    receivableAccountId: string | null;
    payableAccountId: string | null;
  }>,
  missing: [] as NetSuiteSetupStep[],
};
const employee = (id: string, name: string, changes: Record<string, unknown> = {}) => ({
  id,
  name,
  email: null,
  subsidiaryId: '3',
  isInactive: false,
  employee: null,
  ...changes,
});

function show(settings: Partial<typeof SETTINGS> | null, employees = [employee('501', 'Dana L')]) {
  queryMock.mockReturnValue([
    {
      data: {
        netSuiteSettings: settings && { ...SETTINGS, ...settings },
        netSuiteEmployees: employees,
        expenseEmployees: [{ id: 'maya', name: 'Maya Example' }],
      },
      fetching: false,
    },
    refresh,
  ]);
  return renderWithRouter(<NetSuiteSettings />).container;
}

describe('the settings of NetSuite', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says how to connect it first', () => {
    expect(show(null).textContent).toContain('NetSuite is not connected');
  });

  it('asks for the lists of NetSuite before anything else can be chosen', async () => {
    const container = show({ listsRefreshedAt: null, missing: [NetSuiteSetupStep.Lists] });
    expect(container.querySelector('table')).toBeNull();
    await clickOn(container, 'Read the lists');
    expect(readLists).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('lists what is missing, or says that all is ready', () => {
    expect(show({}).textContent).toContain('Everything is ready');
    const container = show({
      missing: [NetSuiteSetupStep.ExpenseTypes, NetSuiteSetupStep.Employees],
    });
    expect([...container.querySelectorAll('ol li')].map(({ textContent }) => textContent)).toEqual([
      'Add the types of expenses that employees choose from',
      'Link the employees',
    ]);
  });

  it('says in words how an expense is booked', () => {
    const { textContent } = show({});
    expect(textContent).toContain('2010 Payable Employees');
    expect(textContent).toContain('The representative rate and 1.5%');
    expect(textContent).toContain('In Accounter, then straight into the books');
  });

  it('names the form that is used while none is chosen, and takes another by its name', async () => {
    const container = show({ expenseReportFormId: 'a form that is gone' });
    // the card of how expenses are booked comes first
    await clickOn(container, 'Change');
    const panel = document.body.querySelector('[role="dialog"]')!;
    // the account has no form of its own for journal entries
    expect(control(panel, "NetSuite's own choice")).not.toBeNull();
    await clickOn(panel, 'Automatic: IL Expense Report');
    const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
      ({ textContent }) => textContent === 'Standard Expense Report',
    );
    await act(async () => option!.click());
    await clickOn(panel, 'Save');
    await act(async () => new Promise(resolve => setTimeout(resolve, 0)));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ expenseReportFormId: '201', journalFormId: null }),
    );
  });

  it('writes the names of the payees the way the bank reads them', async () => {
    const container = show({ masavInstitutionCode: '12345678', masavSenderCode: '12345' });
    expect(container.textContent).toContain('MASAV file encodingMASAV');
    // the card of the payments comes after the one of how expenses are booked
    const [, change] = [...container.querySelectorAll('button')].filter(
      ({ textContent }) => textContent === 'Change',
    );
    await act(async () => change!.click());
    const panel = document.body.querySelector('[role="dialog"]')!;
    const encoding = [...panel.querySelectorAll('select')].find(({ options }) =>
      [...options].some(({ value }) => value === MasavTextEncoding.Windows_1255),
    )!;
    await act(async () => {
      encoding.value = MasavTextEncoding.Windows_1255;
      encoding.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await clickOn(panel, 'Save');
    await act(async () => new Promise(resolve => setTimeout(resolve, 0)));
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ masavSenderCode: '12345', masavTextEncoding: 'WINDOWS_1255' }),
    );
  });

  it('asks for what each target needs of a type', () => {
    // a journal entry has accounts, an expense report has categories
    expect(show({}).textContent).toContain('Needs an account');
    const { textContent } = show({ expenseTarget: NetSuiteExpenseTarget.ExpenseReport });
    expect(textContent).not.toContain('Needs a');
  });

  it('keeps what another company owes on an account of each of the two companies', async () => {
    expect(show({}).textContent).not.toContain('other companies of the group');
    const account = (id: string, name: string, type: string, companyId: string) => ({
      id,
      number: `19${id}`,
      name,
      type,
      subsidiaryIds: [companyId],
      isInactive: false,
    });
    const container = show({
      accounts: [
        account('90', 'Owed by Group Companies', 'OthCurrAsset', '3'),
        account('91', 'Owed to Group Companies', 'OthCurrLiab', '4'),
        account('92', 'Travel', 'Expense', '3'),
      ],
      groupCompanies: [
        { id: '4', name: 'Example Labs US', receivableAccountId: null, payableAccountId: '91' },
      ],
    });
    const books = container.querySelector<HTMLElement>(
      '[aria-label="What Example Labs US owes you, in your books"]',
    );
    await act(async () => books!.click());
    const options = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map(({ textContent }) => textContent)).toEqual(['1990 Owed by Group Companies']);
    await act(async () => options[0]!.click());
    // the other account may have changed since the page was read, so it is left out
    expect(saveCompany).toHaveBeenCalledWith({ subsidiaryId: '4', receivableAccountId: '90' });
    expect(refresh).toHaveBeenCalled();
  });

  it('saves only the choice that was made about a type', async () => {
    const container = show({});
    await act(async () =>
      container
        .querySelector<HTMLElement>('[aria-label="Tax code of Hotel on trips"]')!
        .click(),
    );
    const [taxCode] = document.body.querySelectorAll<HTMLElement>('[role="option"]');
    expect(taxCode!.textContent).toContain('Regular input');
    await act(async () => taxCode!.click());
    expect(saveMapping).toHaveBeenCalledWith({ typeId: 'hotel-type', tripTaxCodeId: '72' });
    expect(refresh).toHaveBeenCalled();
  });

  it('brings in who was chosen, and shows nobody of another subsidiary or who left', async () => {
    const container = show({}, [
      employee('501', 'Dana L'),
      employee('502', 'Omer K', { employee: { id: 'maya', name: 'Maya Example' } }),
      employee('503', 'Somebody Else', { subsidiaryId: '4' }),
      employee('504', 'Somebody Gone', { isInactive: true }),
    ]);
    expect(container.textContent).toContain('Omer K');
    expect(container.textContent).not.toContain('Somebody');
    expect(control(container, 'Bring in')).toHaveProperty('disabled', true);
    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Choose Dana L"]')!.click(),
    );
    await clickOn(container, 'Bring in (1)');
    expect(bringIn).toHaveBeenCalledWith(['501']);
    expect(refresh).toHaveBeenCalled();
  });
});
