/**
 * The charges the e2e database holds, shared by the seed and the tests so a test can name the exact
 * rows a page should show.
 *
 * Every charge has one transaction on its own date, so sorting by date is a total order and a page
 * holds a known slice. Each group has its own counterparty and description prefix, so a free-text
 * filter on the prefix selects exactly that group (it matches the description and the counterparty
 * name, and nothing else in the database contains it).
 */

/** How many charges the All Charges list asks for at a time (`CHARGES_WINDOW_SIZE`). */
export const WINDOW_SIZE = 30;

export type ChargeGroup = {
  /** Free text that selects exactly this group. */
  search: string;
  counterparty: string;
  /** Descriptions in date order. */
  descriptions: string[];
  /** First charge's date; each next charge is one day later. */
  firstDate: string;
  /** Tag added to every `taggedEvery`-th charge. */
  tag?: { name: string; every: number };
  /**
   * A tag the group's counterparty suggests for its charges (the business's suggestion data). The
   * charges have no tags, so each row offers it, with a button to accept it.
   */
  suggestedTag?: string;
  /**
   * Descriptions of extra charges with no transaction. The server deletes a charge only while
   * nothing is linked to it, so these are the ones a test can delete. With no transaction they
   * have no date: a date filter leaves them out, and a date sort puts them last.
   */
  empty?: string[];
  /** Descriptions of charges that also hold one invoice, in the order they are listed in. */
  withDocument?: string[];
  /** Discussions on the group's charges, and on the invoices of those that hold one. */
  discussions?: SeededDiscussion[];
};

/** One discussion the seed writes, with a single message. */
export type SeededDiscussion = {
  /** The description of the charge it is on, or whose invoice it is on. */
  charge: string;
  on: 'charge' | 'document';
  kind: 'note' | 'issue';
  /** Only an issue can be resolved. */
  resolved?: boolean;
  text: string;
};

const numbered = (prefix: string, count: number, width: number): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix} ${String(i + 1).padStart(width, '0')}`);

/**
 * People of the seeded business who sign in by email. Each test has its own: the server limits how
 * many links it sends to one address.
 */
export const MEMBERS = {
  link: 'link@e2e.example',
  passkey: 'passkey@e2e.example',
  secondStep: 'second-step@e2e.example',
  tabs: 'tabs@e2e.example',
  expiry: 'expiry@e2e.example',
  assistant: 'assistant@e2e.example',
  backup: 'backup@e2e.example',
  files: 'files@e2e.example',
} as const;

/** Five windows of the list: 150 charges. */
export const ACME: ChargeGroup = {
  search: 'acme',
  counterparty: 'Acme Supplies',
  descriptions: numbered('Acme charge', 150, 3),
  firstDate: '2025-01-01',
  tag: { name: 'Office', every: 10 },
};

/** Exactly one window. */
export const GLOBEX: ChargeGroup = {
  search: 'globex',
  counterparty: 'Globex Media',
  descriptions: numbered('Globex charge', 30, 2),
  firstDate: '2025-06-01',
  tag: { name: 'Marketing', every: 1 },
};

/** Two charges for the merge test, which merges them; no other test reads them. */
export const MERGEABLE: ChargeGroup = {
  search: 'mergeable',
  counterparty: 'Initech Partners',
  descriptions: ['Mergeable charge A', 'Mergeable charge B'],
  firstDate: '2025-08-01',
};

/** For the tests that edit rows, which change these charges; no other test reads them. */
export const EDITABLE: ChargeGroup = {
  search: 'editable',
  counterparty: 'Hooli Rentals',
  descriptions: ['Editable charge A', 'Editable charge B'],
  firstDate: '2025-09-01',
  empty: ['Editable charge C (empty)'],
};

/** For the test that uploads an invoice, which changes this charge; no other test reads it. */
export const UPLOADABLE: ChargeGroup = {
  search: 'uploadable',
  counterparty: 'Umbrella Printing',
  descriptions: ['Uploadable charge A'],
  firstDate: '2025-02-20',
};

/** For the test that accepts a suggested tag, which changes this charge; no other test reads it. */
export const TAGGABLE: ChargeGroup = {
  search: 'taggable',
  counterparty: 'Stark Tooling',
  descriptions: ['Taggable charge A'],
  firstDate: '2025-10-01',
  suggestedTag: 'Tools',
};

/**
 * For the tests that read the discussion counters; none of them writes. Dated before Globex, so
 * the unfiltered list's newest window is the one it was before this group existed.
 *  - A: an open issue on its invoice, and a note on the charge itself: a filled counter, "1".
 *  - B: a note, and an issue that was resolved: an outlined counter, with no number.
 *  - C: no discussions: no counter.
 */
export const DISCUSSED: ChargeGroup = {
  search: 'discussed',
  counterparty: 'Wayne Logistics',
  descriptions: ['Discussed charge A', 'Discussed charge B', 'Discussed charge C'],
  firstDate: '2025-03-01',
  withDocument: ['Discussed charge A'],
  discussions: [
    {
      charge: 'Discussed charge A',
      on: 'document',
      kind: 'issue',
      text: 'Is this the invoice for this payment?',
    },
    {
      charge: 'Discussed charge A',
      on: 'charge',
      kind: 'note',
      text: 'Paid in two instalments.',
    },
    {
      charge: 'Discussed charge B',
      on: 'charge',
      kind: 'note',
      text: 'Agreed with the supplier by phone.',
    },
    {
      charge: 'Discussed charge B',
      on: 'charge',
      kind: 'issue',
      resolved: true,
      text: 'Which project is this for?',
    },
  ],
};

/** An employee of the admin business, with every tab a worker's page has. */
export const WORKER = { firstName: 'Tuvia', lastName: 'Seeded', startDate: '2025-01-01' };

/**
 * A trip abroad of `WORKER`, with nothing spent on it yet: four nights in a country whose ceilings
 * are 25% higher. Dated before Globex, so that a charge booked from it does not reach the newest
 * window of the unfiltered list.
 */
export const TRIP = {
  name: 'Tuvia in Berlin',
  countryCode: 'DEU',
  city: 'Berlin',
  arrival: '2025-02-09',
  departure: '2025-02-13',
  /** What a dollar is worth on every day of the trip, in ILS. */
  usdRate: 3.6,
};

/** A node of a dynamic report template, as the server stores it. */
export type TemplateNodeSeed = {
  id: string;
  parent: string;
  text: string;
  droppable: boolean;
  data:
    | { nodeType: 'synthetic-branch'; isOpen: boolean; hebrewText: string }
    | { nodeType: 'financial-entity'; isOpen: boolean };
};

const templateHeading = (id: string, parent: string, hebrewText: string): TemplateNodeSeed => ({
  id,
  parent,
  text: hebrewText,
  droppable: true,
  data: { nodeType: 'synthetic-branch', isOpen: true, hebrewText },
});

const templateAccount = (id: string, parent: string, text: string): TemplateNodeSeed => ({
  id,
  parent,
  text,
  droppable: false,
  data: { nodeType: 'financial-entity', isOpen: false },
});

/**
 * The accounts of the invented books the statements are computed from: tax categories with ids of
 * their own, so the templates can hold them. A sort code from 800 up makes a profit and loss one.
 */
export const STATEMENT_ACCOUNTS = {
  bank: {
    id: '00000000-0000-4000-8000-0000000e2ea1',
    name: 'E2E statements bank',
    sortCode: 110,
  },
  customers: {
    id: '00000000-0000-4000-8000-0000000e2ea2',
    name: 'E2E statements customers',
    sortCode: 120,
  },
  shareCapital: {
    id: '00000000-0000-4000-8000-0000000e2ea3',
    name: 'E2E statements share capital',
    sortCode: 600,
  },
  revenues: {
    id: '00000000-0000-4000-8000-0000000e2ea4',
    name: 'E2E statements revenues',
    sortCode: 900,
  },
  expenses: {
    id: '00000000-0000-4000-8000-0000000e2ea5',
    name: 'E2E statements expenses',
    sortCode: 950,
  },
} as const;

type StatementAccount = keyof typeof STATEMENT_ACCOUNTS;

/** One balanced ledger record: an amount debited to one account and credited to another. */
export type LedgerRecordSeed = {
  date: string;
  debit: StatementAccount;
  credit: StatementAccount;
  amount: number;
};

/**
 * Two years of invented, round books, all under one charge (`STATEMENTS.booksCharge`). At the end
 * of 2024: bank 16,000, customers 15,000, share capital 1,000 and a profit of 30,000. At the end
 * of 2025: bank 46,000, customers 25,000, and a profit of 40,000 for the year.
 */
const STATEMENT_LEDGER: LedgerRecordSeed[] = [
  { date: '2024-01-15', debit: 'bank', credit: 'shareCapital', amount: 1000 },
  { date: '2024-03-31', debit: 'customers', credit: 'revenues', amount: 40_000 },
  { date: '2024-06-30', debit: 'bank', credit: 'customers', amount: 25_000 },
  { date: '2024-09-30', debit: 'expenses', credit: 'bank', amount: 10_000 },
  { date: '2025-03-31', debit: 'customers', credit: 'revenues', amount: 60_000 },
  { date: '2025-06-30', debit: 'bank', credit: 'customers', amount: 50_000 },
  { date: '2025-09-30', debit: 'expenses', credit: 'bank', amount: 20_000 },
];

const { bank, customers, shareCapital, revenues, expenses } = STATEMENT_ACCOUNTS;

/**
 * For the financial statements tests. Two tiny dynamic report templates, chosen as the working
 * templates (annual audit step 5) of both years below. Some headings carry the name of a standard
 * statement row, so starting the settings links them; "בנקים" does not, and is left for the test
 * to link. The accounts of `ledger` sit under the headings; the profit and loss ones are also under
 * the balance sheet's retained earnings, where their history adds up.
 *
 * - `year`: the settings test starts and saves this year's settings; no other test reads the year.
 * - `documentYear`: the document test starts this year's settings and reads its statements, with
 *   `year` as the prior year beside it. `figures` is what the ledger makes of two linked rows.
 * - `earlierYear`: the settings test starts it after `year`, as a copy of that later year.
 * - `printYear`: the print test starts it and prints its notes; it has no books and no templates.
 */
export const STATEMENTS = {
  year: 2024,
  documentYear: 2025,
  earlierYear: 2023,
  printYear: 2022,
  booksCharge: 'Statements books',
  ledger: STATEMENT_LEDGER,
  figures: {
    customers: { current: '25,000', prior: '15,000' },
    revenues: { current: '60,000', prior: '40,000' },
  },
  balanceSheet: {
    name: 'E2E balance sheet',
    nodes: [
      templateHeading('bs-current-assets', '0', 'נכסים שוטפים'),
      templateHeading('bs-banks', 'bs-current-assets', 'בנקים'),
      templateAccount(bank.id, 'bs-banks', bank.name),
      templateHeading('bs-customers', 'bs-current-assets', 'לקוחות'),
      templateAccount(customers.id, 'bs-customers', customers.name),
      templateHeading('bs-equity', '0', 'הון'),
      templateHeading('bs-share-capital', 'bs-equity', 'הון מניות'),
      templateAccount(shareCapital.id, 'bs-share-capital', shareCapital.name),
      templateHeading('bs-retained-earnings', 'bs-equity', 'יתרת עודפים'),
      templateAccount(revenues.id, 'bs-retained-earnings', revenues.name),
      templateAccount(expenses.id, 'bs-retained-earnings', expenses.name),
    ],
  },
  profitAndLoss: {
    name: 'E2E profit and loss',
    nodes: [
      templateHeading('pl-revenues', '0', 'הכנסות'),
      templateAccount(revenues.id, 'pl-revenues', revenues.name),
      templateHeading('pl-operating', '0', 'הוצאות תפעול'),
      templateAccount(expenses.id, 'pl-operating', expenses.name),
    ],
  },
} as const;

/**
 * For the tax adjustment document test: a year of invented books after the statements' years, on
 * accounts of its own, so that it changes none of their figures. The sort codes are ones the tax
 * report's profit and loss counts: 810 is revenue, 935 marketing, 940 general expenses. Revenues
 * of 50,000.40, expenses of 10,000, fines of 1,500.60 and a credit of 400.20 on the untaxable
 * gifts account make a profit of 38,900. The tax report adds the fines and takes off the gifts
 * credit, for a taxable income of 40,000.40. `fines` and `gifts` are the admin context's own tax
 * categories, given `adjustedSortCode`; `bank` is the statements' bank account.
 */
export const TAX_DOCUMENT = {
  year: 2026,
  taxRate: 23,
  adjustedSortCode: 940,
  accounts: {
    taxRevenues: {
      id: '00000000-0000-4000-8000-0000000e2eb1',
      name: 'E2E tax document revenues',
      sortCode: 810,
    },
    taxExpenses: {
      id: '00000000-0000-4000-8000-0000000e2eb2',
      name: 'E2E tax document expenses',
      sortCode: 935,
    },
  },
  ledger: [
    { date: '2026-03-31', debit: 'bank', credit: 'taxRevenues', amount: 50_000.4 },
    { date: '2026-06-30', debit: 'taxExpenses', credit: 'bank', amount: 10_000 },
    { date: '2026-07-31', debit: 'fines', credit: 'bank', amount: 1500.6 },
    { date: '2026-08-31', debit: 'bank', credit: 'gifts', amount: 400.2 },
  ],
  /** What the document prints of these books, in whole shekels that add up */
  figures: { profit: 38_900, fines: 1500, untaxableGifts: 400, taxableIncome: 40_000 },
} as const;

export const CHARGE_GROUPS = [
  ACME,
  GLOBEX,
  MERGEABLE,
  EDITABLE,
  UPLOADABLE,
  TAGGABLE,
  DISCUSSED,
] as const;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
