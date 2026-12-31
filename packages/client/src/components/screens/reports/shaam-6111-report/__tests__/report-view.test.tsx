import React, { act } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// From source, not the package root: the root resolves through the package's `dist`, which the
// client's own `tsc` (the "Client Publish" build) runs without.
import {
  AccountingMethod as FileAccountingMethod,
  AccountingSystem as FileAccountingSystem,
  AuditOpinionType as FileAuditOpinionType,
  BusinessType as FileBusinessType,
  CurrencyType as FileCurrencyType,
  IFRSReportingOption as FileIfrsReportingOption,
  ReportingMethod as FileReportingMethod,
} from '../../../../../../../shaam6111-generator/src/types/header.js';
import type { HeaderTab_data$key } from '../../../../../relay/__generated__/HeaderTab_data.graphql.js';
import { fragmentKey } from '../../../../../relay/testing.js';
import {
  buttonByText,
  byLabel,
  clickAndSettle,
  clickOn,
  mountRoot,
  typeInto,
} from '../../form-1214-report/__tests__/editor-test-dom.js';
import { TAX_ADJUSTMENT_LAYOUT } from '../form-layout.js';
import { FormPart, type FormEntry } from '../form-parts.js';
import {
  ACCOUNTING_METHOD_OPTIONS,
  ACCOUNTING_SYSTEM_OPTIONS,
  AUDIT_OPINION_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  CURRENCY_TYPE_OPTIONS,
  IFRS_REPORTING_OPTIONS,
  REPORTING_METHOD_OPTIONS,
} from '../header-labels.js';
import { HeaderSettingsDialog, type HeaderSettingsValues } from '../header-settings-dialog.js';
import { HeaderTab } from '../header-tab.js';
import { ManualAmountsDialog } from '../manual-amounts-dialog.js';

type UpdateVariables = {
  businessId: string;
  year: number;
  header?: Record<string, unknown>;
  taxAdjustmentOverrides?: { code: number; amount: number }[];
};

const { updateMock } = vi.hoisted(() => ({
  updateMock: vi.fn<(variables: UpdateVariables) => Promise<boolean>>(),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../../../hooks/use-update-shaam6111-settings.js', () => ({
  useUpdateShaam6111Settings: () => ({ updateShaam6111Settings: updateMock, fetching: false }),
}));

vi.mock('../use-can-edit-settings.js', () => ({ useCanEditShaam6111Settings: () => true }));

// The tab under test stands alone: the real tabs render a panel only for the selected tab
vi.mock('../../../../ui/tabs.js', () => ({
  TabsContent: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
}));

// Native selects: the real one opens a popover happy-dom cannot drive
vi.mock('../../../../ui/select.js', () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value?: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) =>
    React.createElement(
      'select',
      {
        value: value ?? '',
        onChange: (event: { target: { value: string } }) => onValueChange(event.target.value),
      },
      children,
    ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) =>
    React.createElement('option', { value }, children),
}));

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';

/** The header the server sends for a business with nothing special: its "no" values included */
const serverDefaultHeader = {
  taxYear: '2025',
  businessDescription: 'שירותי תוכנה',
  taxFileNumber: '500000001',
  idNumber: '500000001',
  vatFileNumber: '500000001',
  withholdingTaxFileNumber: '900000001',
  businessType: 'SERVICE',
  reportingMethod: 'ACCRUAL',
  currencyType: 'SHEKELS',
  amountsInThousands: false,
  accountingMethod: 'DOUBLE_ENTRY',
  accountingSystem: 'COMPUTERIZED',
  softwareRegistrationNumber: '99999999',
  isPartnership: false,
  partnershipCount: null,
  partnershipProfitShare: null,
  ifrsImplementationYear: '9999',
  ifrsReportingOption: 'NONE',
  includesProfitLoss: true,
  includesTaxAdjustment: true,
  includesBalanceSheet: true,
  industryCode: '6201',
  auditOpinionType: 'UNQUALIFIED',
};

let mounted: ReturnType<typeof mountRoot>;

beforeEach(() => {
  updateMock.mockReset();
  updateMock.mockResolvedValue(true);
  mounted = mountRoot();
});

afterEach(() => {
  mounted.unmount();
  document.body.innerHTML = '';
});

function render(element: React.ReactElement): HTMLElement {
  act(() => mounted.root.render(element));
  return mounted.container;
}

/** The answers of a question that are ticked, by their text */
function tickedAnswers(scope: ParentNode, question: string): string[] {
  const label = [...scope.querySelectorAll('span')].find(
    candidate => candidate.textContent === `${question}:`,
  );
  if (!label?.parentElement) {
    throw new Error(`no "${question}" question`);
  }
  return [...label.parentElement.querySelectorAll('[data-checked="true"]')].map(
    option => option.lastElementChild?.textContent ?? '',
  );
}

const row = (scope: ParentNode, code: number) =>
  scope.querySelector<HTMLElement>(`[data-code="${code}"]`);

describe('a part of the form', () => {
  const entries: FormEntry[] = [
    { code: 100, amount: 1000 },
    { code: 110, amount: 250 },
    // a manual 0 that replaced a computed amount
    { code: 183, amount: 0, computedAmount: 400 },
    { code: 370, amount: 250 },
  ];
  const part = (props: Partial<React.ComponentProps<typeof FormPart>>) => (
    <FormPart
      part="חלק ב"
      title="נתוני דוח התאמה למס"
      layout={TAX_ADJUSTMENT_LAYOUT}
      taxYear="2025"
      entries={entries}
      showEmptyFields
      {...props}
    />
  );

  it('shows every printed line, with its text, code and amount', () => {
    const container = render(part({}));
    expect(row(container, 110)?.textContent).toContain('הוצאות עודפות');
    expect(row(container, 110)?.textContent).toContain('250');
    // an empty line is still on the form
    expect(row(container, 120)?.textContent).toContain('פחת בספרים');
  });

  it('hides empty lines and sections, but never a manual amount', () => {
    const container = render(part({ showEmptyFields: false }));
    expect(row(container, 110)).not.toBeNull();
    expect(row(container, 120)).toBeNull();
    // the manual 0 stays, with the amount it replaced
    expect(row(container, 183)?.textContent).toContain('ידני (מחושב: 400)');
    // a section with nothing to show goes with its title
    expect(container.textContent).not.toContain('נתונים נוספים');
    expect(container.textContent).toContain('התאמות נדרשות לצרכי מס');
  });

  it("shows the comparison year's amount and the change beside each line", () => {
    const container = render(
      part({
        showEmptyFields: false,
        referenceYear: '2024',
        referenceEntries: [
          { code: 100, amount: 800 },
          { code: 120, amount: 50 },
        ],
      }),
    );
    expect(row(container, 100)?.textContent).toContain('800');
    expect(row(container, 100)?.textContent).toContain('+25.0%');
    // a line with an amount only in the comparison year is shown
    expect(row(container, 120)?.textContent).toContain('50');
    // no change is computed against an empty comparison amount
    expect(row(container, 110)?.textContent).not.toContain('%');
  });
});

describe('the identification tab', () => {
  const tab = (header: object) => (
    <MemoryRouter>
      <HeaderTab
        data={fragmentKey<HeaderTab_data$key>({ id: 'data', header })}
        companyName={'דוגמה בע"מ'}
        businessId={BUSINESS_ID}
        year={2025}
        warnings={[]}
      />
    </MemoryRouter>
  );

  it("shows the report's company name as the registered name", () => {
    const container = render(tab(serverDefaultHeader));
    expect(container.textContent).toContain('השם הרשום');
    expect(container.textContent).toContain('דוגמה בע"מ');
  });

  it('ticks "no" where the header carries the file\'s "no" values', () => {
    const container = render(tab(serverDefaultHeader));
    expect(tickedAnswers(container, 'חייב ברישום תוכנה')).toEqual(['לא']);
    expect(tickedAnswers(container, 'יישום תקני חשבונאות (IFRS)')).toEqual(['לא']);
    expect(tickedAnswers(container, 'דו"ח זה בגין שותפות')).toEqual(['לא']);
    expect(container.textContent).not.toContain('99999999');
    expect(container.textContent).not.toContain('9999');
  });

  it('ticks the chosen answer of each question, number and text', () => {
    const container = render(tab(serverDefaultHeader));
    expect(tickedAnswers(container, 'סוג העסק המדווח')).toEqual(['3 - נותני שירותים']);
    expect(tickedAnswers(container, 'שיטת דיווח')).toEqual(['2 - מצטבר']);
    expect(tickedAnswers(container, 'שיטת חשבונאות')).toEqual(['2 - כפולה']);
    expect(tickedAnswers(container, 'מצורפים בזאת')).toHaveLength(3);
    // every answer is listed, not only the chosen one
    expect(container.textContent).toContain('1 - תעשייתי');
    expect(container.textContent).toContain('6 - המנעות');
  });

  it('shows a registration number, an IFRS year and option, and a partnership when set', () => {
    const container = render(
      tab({
        ...serverDefaultHeader,
        softwareRegistrationNumber: '00123456',
        ifrsImplementationYear: '2019',
        ifrsReportingOption: 'OPTION_2_ADJUSTMENTS',
        isPartnership: true,
        partnershipCount: 3,
        partnershipProfitShare: 40,
      }),
    );
    expect(tickedAnswers(container, 'חייב ברישום תוכנה')).toEqual(['כן, מספר תעודת רישום']);
    expect(tickedAnswers(container, 'יישום תקני חשבונאות (IFRS)')).toEqual(['כן, החל משנת המס']);
    expect(tickedAnswers(container, 'דו"ח זה בגין שותפות')).toEqual(['כן, מספר השותפים']);
    expect(container.textContent).toContain('00123456');
    expect(container.textContent).toContain('2019');
  });
});

describe('the header settings dialog', () => {
  const open = async () => {
    const container = render(
      <HeaderSettingsDialog businessId={BUSINESS_ID} year={2025} initialValues={serverDefaultHeader as HeaderSettingsValues} />,
    );
    await clickAndSettle(buttonByText(container, 'עריכת פרטי הכותרת'));
  };
  const yearInput = () =>
    byLabel(document.body, 'יישום תקני חשבונאות (IFRS) החל משנת המס') as HTMLInputElement;

  it('starts with an empty IFRS year, not the file\'s "no" year, and saves nothing unchanged', async () => {
    await open();
    expect(yearInput().value).toBe('');
    await clickAndSettle(buttonByText(document.body, 'שמירה'));
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('lists the audit opinions with number and text, and saves only what changed', async () => {
    await open();
    const options = [...document.body.querySelectorAll('option')].map(option => option.textContent);
    expect(options).toContain('1 - נוסח אחיד (בלתי מסוייג)');
    expect(options).toContain('9 - אין חוות דעת');
    typeInto(yearInput(), '2021');
    await clickAndSettle(buttonByText(document.body, 'שמירה'));
    expect(updateMock).toHaveBeenCalledWith({
      businessId: BUSINESS_ID,
      year: 2025,
      header: { ifrsImplementationYear: '2021' },
    });
  });

  it('saves the partnership share with its decimals', async () => {
    const partner = { ...serverDefaultHeader, isPartnership: true, partnershipCount: 3 };
    const container = render(
      <HeaderSettingsDialog businessId={BUSINESS_ID} year={2025} initialValues={partner as HeaderSettingsValues} />,
    );
    await clickAndSettle(buttonByText(container, 'עריכת פרטי הכותרת'));
    const share = byLabel(document.body, 'חלקי ברווחי השותפות (באחוזים)') as HTMLInputElement;
    typeInto(share, '33.33');
    await clickAndSettle(buttonByText(document.body, 'שמירה'));
    expect(updateMock).toHaveBeenCalledWith({
      businessId: BUSINESS_ID,
      year: 2025,
      header: { partnershipProfitShare: 33.33 },
    });
  });
});

describe('the manual amounts dialog', () => {
  it('saves the amounts typed, and leaves an empty field to the computed amount', async () => {
    const container = render(
      <ManualAmountsDialog
        businessId={BUSINESS_ID}
        year={2025}
        lines={[
          { code: 110, label: 'הוצאות עודפות', amount: 250 },
          { code: 183, label: 'הוצאות בגין תרומות', amount: 400 },
        ]}
        overrides={[{ code: 183, amount: 0 }]}
      />,
    );
    clickOn(buttonByText(container, 'סכומים ידניים'));
    const input = (label: string) => byLabel(document.body, label) as HTMLInputElement;
    expect(input('הוצאות בגין תרומות (183)').value).toBe('0');
    expect(input('הוצאות עודפות (110)').value).toBe('');
    typeInto(input('הוצאות עודפות (110)'), '300');
    await clickAndSettle(buttonByText(document.body, 'שמירה'));
    expect(updateMock).toHaveBeenCalledWith({
      businessId: BUSINESS_ID,
      year: 2025,
      taxAdjustmentOverrides: [
        { code: 110, amount: 300 },
        { code: 183, amount: 0 },
      ],
    });
  });
});

describe("the answers' numbers", () => {
  it('are the numbers the SHAAM file carries', () => {
    const fileNumbers: [readonly { value: string; code: number }[], Record<string, unknown>][] = [
      [BUSINESS_TYPE_OPTIONS, FileBusinessType],
      [REPORTING_METHOD_OPTIONS, FileReportingMethod],
      [CURRENCY_TYPE_OPTIONS, FileCurrencyType],
      [ACCOUNTING_METHOD_OPTIONS, FileAccountingMethod],
      [ACCOUNTING_SYSTEM_OPTIONS, FileAccountingSystem],
      [IFRS_REPORTING_OPTIONS, FileIfrsReportingOption],
      [AUDIT_OPINION_OPTIONS, FileAuditOpinionType],
    ];
    for (const [options, fileEnum] of fileNumbers) {
      const numbers = Object.values(fileEnum).filter(value => typeof value === 'number');
      // every value of the file's enum is an answer, under the same name and number
      expect(options.map(option => option.code).sort()).toEqual([...numbers].sort());
      for (const option of options) {
        expect(fileEnum[option.value], option.value).toBe(option.code);
      }
    }
  });
});
