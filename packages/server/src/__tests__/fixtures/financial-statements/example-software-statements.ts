import type { DynamicReportNodeType } from '../../../modules/reports/helpers/dynamic-report.helper.js';
import type {
  StatementItemRow,
  StatementKey,
  StatementsSettings,
} from '../../../modules/financial-statements/helpers/settings.helper.js';
import { accountId, ACCOUNTS, type AccountKey } from './example-software-books.js';

/**
 * The two dynamic report templates of "Example Software Ltd" and what its accountant adds to the
 * statements' settings once a year is started from the standard layout. All of it is invented.
 */

export const BALANCE_SHEET_TEMPLATE = 'Example Software - balance sheet';
export const PROFIT_AND_LOSS_TEMPLATE = 'Example Software - profit and loss';

/** A heading of a template, with the headings and the accounts under it. */
type Branch = {
  id: string | number;
  /** The Hebrew name the report shows */
  label: string;
  name: string;
  branches?: Branch[];
  accounts?: AccountKey[];
};

/** The flat list of nodes the application stores for a tree of headings. */
function nodesOf(branches: Branch[], root: string | number): DynamicReportNodeType[] {
  return branches.flatMap(({ id, label, name, branches: inner = [], accounts = [] }) => [
    {
      id,
      parent: root,
      text: name,
      droppable: true,
      data: { nodeType: 'synthetic-branch' as const, isOpen: true, hebrewText: label },
    },
    ...nodesOf(inner, id),
    ...accounts.map(key => ({
      id: accountId(key),
      parent: id,
      text: ACCOUNTS[key].name,
      droppable: false,
      data: { nodeType: 'financial-entity' as const, isOpen: false },
    })),
  ]);
}

const REVENUES: AccountKey[] = [
  'revenueSubscriptionsIsrael',
  'revenueServicesIsrael',
  'revenueSubscriptionsExport',
  'revenueServicesExport',
];

const EXPENSES: AccountKey[] = [
  'hosting',
  'developerSalaries',
  'developerBenefits',
  'subcontractors',
  'developerTools',
  'conferenceTravel',
  'developmentDepreciation',
  'rent',
  'officeMaintenance',
  'accountingFees',
  'legalFees',
  'marketing',
  'insurance',
  'managementTravel',
  'feesAndTaxes',
  'furnitureDepreciationExpense',
  'officeSupplies',
  'communications',
  'bankFees',
  'exchangeDifferences',
  'interestIncome',
  'incomeTaxExpense',
];

/**
 * The balance sheet, with ids that are names and the root the application uses now. The books are
 * never closed, so the income and expense accounts sit under retained earnings, beside the
 * dividends.
 */
export const BALANCE_SHEET_NODES = nodesOf(
  [
    {
      id: 'bs-assets',
      label: 'נכסים',
      name: 'Assets',
      branches: [
        {
          id: 'bs-current-assets',
          label: 'נכסים שוטפים',
          name: 'Current assets',
          branches: [
            {
              id: 'bs-cash',
              label: 'מזומנים ושווי מזומנים',
              name: 'Cash and cash equivalents',
              accounts: ['bankIls', 'bankUsd', 'bankEur'],
            },
            {
              id: 'bs-deposits',
              label: 'פקדונות בבנקים',
              name: 'Bank deposits',
              accounts: ['deposit'],
            },
            {
              id: 'bs-customers',
              label: 'לקוחות',
              name: 'Customers',
              branches: [
                {
                  id: 'bs-customers-israel',
                  label: 'לקוחות בארץ',
                  name: 'Customers in Israel',
                  accounts: ['customerOrchard', 'customerHarbor', 'customerLantern'],
                },
                {
                  id: 'bs-customers-abroad',
                  label: 'לקוחות בחו"ל',
                  name: 'Customers abroad',
                  accounts: ['customerMaple', 'customerBluefin', 'customerAlpine'],
                },
              ],
            },
            {
              id: 'bs-debtors',
              label: 'חייבים ויתרות חובה',
              name: 'Other debtors',
              branches: [
                {
                  id: 'bs-debtors-income-receivable',
                  label: 'הכנסות לקבל',
                  name: 'Income receivable',
                  accounts: ['incomeReceivable'],
                },
                {
                  id: 'bs-debtors-government',
                  label: 'מוסדות ממשלתיים',
                  name: 'Government institutions',
                  accounts: ['withholdingTaxReceivable'],
                },
                {
                  id: 'bs-debtors-prepaid',
                  label: 'הוצאות מראש',
                  name: 'Prepaid expenses',
                  accounts: ['prepaidExpenses'],
                },
              ],
            },
          ],
        },
        {
          id: 'bs-non-current-assets',
          label: 'נכסים בלתי שוטפים',
          name: 'Non-current assets',
          branches: [
            {
              id: 'bs-intangible-assets',
              label: 'נכסים בלתי מוחשיים, נטו',
              name: 'Intangible assets, net',
              accounts: ['softwareLicenseCost', 'softwareLicenseAmortization'],
            },
            {
              id: 'bs-fixed-assets',
              label: 'רכוש קבוע, נטו',
              name: 'Fixed assets, net',
              branches: [
                {
                  id: 'bs-fixed-assets-cost',
                  label: 'עלות',
                  name: 'Cost',
                  accounts: ['computersCost', 'furnitureCost'],
                },
                {
                  id: 'bs-fixed-assets-depreciation',
                  label: 'פחת שנצבר',
                  name: 'Accumulated depreciation',
                  accounts: ['computersDepreciation', 'furnitureDepreciation'],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'bs-liabilities',
      label: 'התחייבויות',
      name: 'Liabilities',
      branches: [
        {
          id: 'bs-current-liabilities',
          label: 'התחייבויות שוטפות',
          name: 'Current liabilities',
          branches: [
            {
              id: 'bs-suppliers',
              label: 'ספקים ונותני שירותים',
              name: 'Suppliers',
              accounts: [
                'supplierNimbus',
                'supplierHilltop',
                'supplierPixelForge',
                'supplierCompass',
                'supplierQuill',
                'supplierAccountant',
                'supplierCedarLaw',
                'supplierSignal',
                'supplierShield',
                'supplierPaperclip',
                'supplierBeacon',
                'supplierSparkle',
                'supplierDeltaQa',
                'supplierCircuit',
                'supplierOakline',
              ],
            },
            {
              id: 'bs-creditors',
              label: 'זכאים ויתרות זכות',
              name: 'Other creditors',
              branches: [
                {
                  id: 'bs-creditors-employees',
                  label: 'עובדים ומוסדות בגין שכר',
                  name: 'Employees and payroll institutions',
                  accounts: [
                    'salariesPayable',
                    'payrollTaxWithheld',
                    'nationalInsurance',
                    'pensionEvergreen',
                    'pensionSummit',
                    'trainingFundHorizon',
                  ],
                },
                {
                  id: 'bs-creditors-vacation',
                  label: 'הפרשה לחופשה והבראה',
                  name: 'Vacation and recovery pay',
                  accounts: ['vacationProvision', 'recoveryProvision'],
                },
                {
                  id: 'bs-creditors-accrued',
                  label: 'הוצאות לשלם',
                  name: 'Accrued expenses',
                  accounts: ['accruedExpenses', 'accruedAudit'],
                },
                {
                  id: 'bs-creditors-deferred',
                  label: 'הכנסות מראש',
                  name: 'Deferred income',
                  accounts: ['deferredIncome'],
                },
                {
                  id: 'bs-creditors-government',
                  label: 'מוסדות ממשלתיים',
                  name: 'Government institutions',
                  accounts: ['vat', 'incomeTaxAuthority', 'dividendTaxWithheld'],
                },
                {
                  id: 'bs-creditors-shareholders',
                  label: 'בעלי מניות',
                  name: 'Shareholders',
                  accounts: ['shareholderDana', 'shareholderNoam', 'dividendPayable'],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'bs-equity',
      label: 'הון',
      name: 'Equity',
      branches: [
        {
          id: 'bs-share-capital',
          label: 'הון מניות',
          name: 'Share capital',
          accounts: ['shareCapital', 'sharePremium'],
        },
        {
          id: 'bs-retained-earnings',
          label: 'יתרת עודפים',
          name: 'Retained earnings',
          branches: [
            {
              id: 'bs-results',
              label: 'תוצאות הפעילות',
              name: 'Results of operations',
              branches: [
                { id: 'bs-results-income', label: 'הכנסות', name: 'Income', accounts: REVENUES },
                { id: 'bs-results-expenses', label: 'הוצאות', name: 'Expenses', accounts: EXPENSES },
              ],
            },
            {
              id: 'bs-dividends',
              label: 'דיבידנד',
              name: 'Dividends',
              accounts: ['dividendInterim', 'dividendFinal'],
            },
          ],
        },
      ],
    },
  ],
  'report',
);

/**
 * The profit and loss, with numbers as ids and the root 0, as older templates have. Every sum is a
 * heading around the headings it adds up: the profit for the period, around the profit before tax,
 * around the operating profit, around the gross profit, around the revenues.
 */
export const PROFIT_AND_LOSS_NODES = nodesOf(
  [
    {
      id: 1,
      label: 'רווח לתקופה',
      name: 'Profit for the period',
      branches: [
        {
          id: 2,
          label: 'רווח לפני מיסים על הכנסה',
          name: 'Profit before income tax',
          branches: [
            {
              id: 3,
              label: 'רווח תפעולי',
              name: 'Operating profit',
              branches: [
                {
                  id: 4,
                  label: 'רווח גולמי',
                  name: 'Gross profit',
                  branches: [
                    {
                      id: 5,
                      label: 'הכנסות',
                      name: 'Revenues',
                      branches: [
                        {
                          id: 6,
                          label: 'הכנסות בארץ',
                          name: 'Revenues in Israel',
                          accounts: ['revenueSubscriptionsIsrael', 'revenueServicesIsrael'],
                        },
                        {
                          id: 7,
                          label: 'הכנסות מחו"ל',
                          name: 'Revenues from abroad',
                          accounts: ['revenueSubscriptionsExport', 'revenueServicesExport'],
                        },
                      ],
                    },
                    {
                      id: 8,
                      label: 'הוצאות תפעול',
                      name: 'Cost of revenues',
                      accounts: ['hosting'],
                    },
                  ],
                },
                {
                  id: 9,
                  label: 'הוצאות מחקר ופיתוח',
                  name: 'Research and development',
                  branches: [
                    {
                      id: 10,
                      label: 'משכורות ונלוות לשכר',
                      name: 'Payroll',
                      accounts: ['developerSalaries', 'developerBenefits'],
                    },
                    { id: 11, label: 'קבלני משנה', name: 'Subcontractors', accounts: ['subcontractors'] },
                    {
                      id: 12,
                      label: 'תוכנה וכלי פיתוח',
                      name: 'Software and developer tools',
                      accounts: ['developerTools'],
                    },
                    {
                      id: 13,
                      label: 'נסיעות לחו"ל',
                      name: 'Travel abroad',
                      accounts: ['conferenceTravel'],
                    },
                    {
                      id: 14,
                      label: 'פחת',
                      name: 'Depreciation',
                      accounts: ['developmentDepreciation'],
                    },
                  ],
                },
                {
                  id: 15,
                  label: 'הוצאות הנהלה וכלליות',
                  name: 'General and administrative',
                  branches: [
                    { id: 16, label: 'שכר דירה', name: 'Rent', accounts: ['rent'] },
                    {
                      id: 17,
                      label: 'אחזקת משרד',
                      name: 'Office maintenance',
                      accounts: ['officeMaintenance'],
                    },
                    {
                      id: 18,
                      label: 'שירותים מקצועיים',
                      name: 'Professional services',
                      accounts: ['accountingFees', 'legalFees'],
                    },
                    { id: 19, label: 'שיווק', name: 'Marketing', accounts: ['marketing'] },
                    { id: 20, label: 'ביטוחים', name: 'Insurance', accounts: ['insurance'] },
                    {
                      id: 21,
                      label: 'נסיעות לחו"ל',
                      name: 'Travel abroad',
                      accounts: ['managementTravel'],
                    },
                    { id: 22, label: 'מיסים ואגרות', name: 'Taxes and fees', accounts: ['feesAndTaxes'] },
                    {
                      id: 23,
                      label: 'פחת',
                      name: 'Depreciation',
                      accounts: ['furnitureDepreciationExpense'],
                    },
                    {
                      id: 24,
                      label: 'משרדיות ותקשורת',
                      name: 'Office supplies and communications',
                      accounts: ['officeSupplies', 'communications'],
                    },
                  ],
                },
              ],
            },
            {
              id: 25,
              // the caption the standard layout had before: its finance row still finds it
              label: 'הכנסות מימון, נטו',
              name: 'Finance income, net',
              accounts: ['bankFees', 'exchangeDifferences', 'interestIncome'],
            },
          ],
        },
        { id: 26, label: 'מיסים על הכנסה', name: 'Income tax', accounts: ['incomeTaxExpense'] },
      ],
    },
  ],
  0,
);

/**
 * What starting a year from the standard layout links by itself: headings of the same name, and
 * for the finance row the heading with the name the row had before.
 */
export const LINKED_BY_NAME: Record<StatementKey, Record<string, string[]>> = {
  balanceSheet: {
    cash: ['bs-cash'],
    customers: ['bs-customers'],
    debtors: ['bs-debtors'],
    'debtors.incomeReceivable': ['bs-debtors-income-receivable'],
    // one heading of that name under each item: each note row takes its own
    'debtors.government': ['bs-debtors-government'],
    'debtors.prepaidExpenses': ['bs-debtors-prepaid'],
    intangibleAssets: ['bs-intangible-assets'],
    fixedAssets: ['bs-fixed-assets'],
    suppliers: ['bs-suppliers'],
    creditors: ['bs-creditors'],
    'creditors.employees': ['bs-creditors-employees'],
    'creditors.vacationProvision': ['bs-creditors-vacation'],
    'creditors.accruedExpenses': ['bs-creditors-accrued'],
    'creditors.deferredIncome': ['bs-creditors-deferred'],
    'creditors.government': ['bs-creditors-government'],
    'creditors.shareholders': ['bs-creditors-shareholders'],
    shareCapital: ['bs-share-capital'],
    retainedEarnings: ['bs-retained-earnings'],
  },
  // the settings keep node ids as text, whatever the template has
  profitAndLoss: {
    revenues: ['5'],
    operatingExpenses: ['8'],
    researchAndDevelopment: ['9'],
    'researchAndDevelopment.salaries': ['10'],
    'researchAndDevelopment.travelAbroad': ['13'],
    'researchAndDevelopment.depreciation': ['14'],
    'researchAndDevelopment.subcontractors': ['11'],
    generalAndAdministrative: ['15'],
    'generalAndAdministrative.rent': ['16'],
    'generalAndAdministrative.officeMaintenance': ['17'],
    'generalAndAdministrative.professionalServices': ['18'],
    'generalAndAdministrative.marketing': ['19'],
    'generalAndAdministrative.insurance': ['20'],
    'generalAndAdministrative.travelAbroad': ['21'],
    'generalAndAdministrative.taxesAndFees': ['22'],
    'generalAndAdministrative.depreciation': ['23'],
    financeIncome: ['25'],
    incomeTax: ['26'],
  },
};

const itemOf = (settings: StatementsSettings, statement: StatementKey, key: string) => {
  const row = settings.statements[statement].find(candidate => candidate.key === key);
  if (row?.kind !== 'item') {
    throw new Error(`The settings have no item "${key}"`);
  }
  return row;
};

const noteRowOf = (item: StatementItemRow, key: string) => {
  const noteRow = item.noteRows?.find(candidate => candidate.key === key);
  if (!noteRow) {
    throw new Error(`The item "${item.key}" has no note row "${key}"`);
  }
  return noteRow;
};

const TEXTS: Record<string, string> = {
  general: [
    '{{company}} (להלן - "החברה") התאגדה בישראל בחודש ינואר 2023 ועוסקת בפיתוח תוכנה ובמתן שירותי תוכנה ללקוחות בארץ ובחו"ל.',
    'הדוחות הכספיים ליום {{periodEnd}} אושרו על ידי דירקטוריון החברה ביום {{approvalDate}}.',
  ].join('\n\n'),
  accountingPolicies: [
    'הדוחות הכספיים ערוכים על בסיס העלות ההיסטורית, בהתאם לכללי חשבונאות מקובלים בישראל.\nמספרי ההשוואה מתייחסים לשנה שהסתיימה ביום {{priorPeriodEnd}}.',
    'הרכוש הקבוע מוצג לפי העלות בניכוי פחת שנצבר. הפחת מחושב בשיטת הקו הישר, בשיעורים שנתיים שווים:',
  ].join('\n\n'),
  incomeTax:
    'שיעור מס החברות שחל על החברה בשנת {{year}} ובשנת {{priorYear}} הוא 23%.\n\nלחברה טרם הוצאו שומות מס סופיות.',
};

/**
 * The settings of a year once the accountant is done with them: the links that starting the year
 * could not make, the dividend, the texts, and who signs and when.
 */
export function completedSettings(initialized: StatementsSettings, year: number): StatementsSettings {
  const settings = structuredClone(initialized);

  // The template calls the deposits, the developer tools and the office expenses by other names.
  const deposits = itemOf(settings, 'balanceSheet', 'fxDeposits');
  deposits.label = 'פקדונות בבנקים';
  deposits.nodeIds = ['bs-deposits'];
  const computing = noteRowOf(
    itemOf(settings, 'profitAndLoss', 'researchAndDevelopment'),
    'researchAndDevelopment.computing',
  );
  computing.label = 'תוכנה וכלי פיתוח';
  computing.nodeIds = ['12'];
  const other = noteRowOf(
    itemOf(settings, 'profitAndLoss', 'generalAndAdministrative'),
    'generalAndAdministrative.other',
  );
  other.label = 'משרדיות ותקשורת';
  other.nodeIds = ['24'];

  settings.retainedEarnings!.dividendNodeIds = ['bs-dividends'];

  // The standard layout keeps every supplier with the suppliers. This company shows a supplier
  // that was paid ahead as an advance, each supplier by its own balance.
  itemOf(settings, 'balanceSheet', 'suppliers').splitBySignTo = 'debtors.supplierAdvances';

  // The company holds no digital assets: neither the item nor its note prints.
  itemOf(settings, 'balanceSheet', 'digitalAssets').noteKey = 'digitalAssets';
  settings.notes.splice(2, 0, {
    key: 'digitalAssets',
    title: 'נכסים דיגיטליים',
    reviewed: false,
    blocks: [{ type: 'breakdown', itemKey: 'digitalAssets' }],
  });

  for (const note of settings.notes) {
    note.reviewed = note.key !== 'digitalAssets';
    for (const block of note.blocks) {
      if (block.type === 'text') {
        block.body = TEXTS[note.key] ?? block.body;
      } else if (block.type === 'table' && note.key === 'accountingPolicies') {
        block.rows = [
          ['מחשבים וציוד היקפי', '33%'],
          ['ריהוט וציוד משרדי', '7%'],
          ['רישיונות תוכנה', '33%'],
        ];
      } else if (block.type === 'table' && note.key === 'shareCapital') {
        block.columns = ['', 'רשום', 'מונפק ונפרע'];
        block.rows = [['מניות רגילות בנות 0.01 ש"ח ע.נ. כל אחת', '1,000,000', '10,000']];
      }
    }
  }

  return settingsOfYear(settings, year);
}

/** Completed settings for another year: the same, approved and audited a year apart. */
export function settingsOfYear(completed: StatementsSettings, year: number): StatementsSettings {
  const settings = structuredClone(completed);
  settings.approval = {
    date: `${year + 1}-03-31`,
    signatories: [
      { name: 'דנה לדוגמה', title: 'יו"ר הדירקטוריון' },
      { name: 'נועם לדוגמה', title: 'דירקטור' },
    ],
  };
  settings.auditorReport = {
    title: '',
    body: [
      'ביקרנו את המאזן המצורף של {{company}} ליום {{periodEnd}} ואת דוח רווח והפסד לשנה שהסתיימה באותו תאריך.',
      'לדעתנו, הדוחות הכספיים הנ"ל משקפים באופן נאות, מכל הבחינות המהותיות, את מצבה הכספי של החברה ליום {{periodEnd}} ואת תוצאות פעולותיה לשנת {{year}}.',
    ].join('\n\n'),
    signerName: 'Example & Co',
    signerTitle: 'רואי חשבון',
    date: `${year + 1}-03-31`,
  };
  return settings;
}
