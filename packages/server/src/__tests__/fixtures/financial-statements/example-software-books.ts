import { makeUUID } from '../../../demo-fixtures/helpers/deterministic-uuid.js';

/**
 * The books of "Example Software Ltd": a made-up small Israeli software company, from the day it
 * was founded in January 2023 to the end of 2025. Every name, number and rate here is invented.
 *
 * - 2023: two developers are hired, the first customers arrive in the spring. A loss.
 * - 2024: more customers, in Israel and abroad. A profit, not yet enough to cover the loss of 2023.
 * - 2025: a larger profit, a first income tax provision, and two dividends: an interim one that is
 *   declared and paid, and a final one that is declared in December and still owed at year end.
 *
 * The books are never closed: the income and expense accounts keep their balances from year to
 * year, as they do in the application, and the balance sheet template counts them under retained
 * earnings.
 *
 * Amounts are kept in whole agorot while the entries are written, so every entry balances exactly.
 */

export const FIRST_YEAR = 2023;
export const LAST_YEAR = 2025;
export type BookYear = 2023 | 2024 | 2025;
const YEARS: BookYear[] = [2023, 2024, 2025];

export type Currency = 'ILS' | 'USD' | 'EUR';

export type Account = {
  name: string;
  sortCode: number;
  /** A business (a customer, a supplier, an institution) or a tax category (a general account). */
  type: 'business' | 'tax_category';
  country: string;
};

const general = (name: string, sortCode: number): Account => ({
  name,
  sortCode,
  type: 'tax_category',
  country: 'ISR',
});

const business = (name: string, sortCode: number, country = 'ISR'): Account => ({
  name,
  sortCode,
  type: 'business',
  country,
});

/** The sort codes of the chart. 800 and above are profit and loss ones. */
export const SORT_CODES: [key: number, name: string][] = [
  [110, 'Banks - ILS'],
  [111, 'Banks - foreign currency'],
  [120, 'Bank deposits'],
  [200, 'Customers - Israel'],
  [210, 'Customers - abroad'],
  [300, 'Other debtors'],
  [310, 'Tax withheld at source'],
  [400, 'Fixed assets - cost'],
  [410, 'Fixed assets - accumulated depreciation'],
  [420, 'Intangible assets'],
  [500, 'Suppliers'],
  [510, 'Employees and payroll institutions'],
  [520, 'Provisions for employees'],
  [530, 'Accrued expenses'],
  [540, 'Deferred income'],
  [550, 'Tax authorities'],
  [560, 'Shareholders'],
  [600, 'Share capital'],
  [610, 'Dividends'],
  [800, 'Revenues - Israel'],
  [810, 'Revenues - export'],
  [910, 'Cost of revenues'],
  [920, 'Research and development - payroll'],
  [921, 'Research and development - subcontractors'],
  [922, 'Research and development - software'],
  [923, 'Research and development - travel'],
  [924, 'Research and development - depreciation'],
  [940, 'Rent'],
  [941, 'Office maintenance'],
  [942, 'Professional services'],
  [943, 'Marketing'],
  [944, 'Insurance'],
  [945, 'Travel'],
  [946, 'Taxes and fees'],
  [947, 'Depreciation'],
  [948, 'Other general expenses'],
  [990, 'Bank fees'],
  [991, 'Exchange rate differences'],
  [992, 'Interest income'],
  [999, 'Income tax'],
];

export const ACCOUNTS = {
  // banks and deposits
  bankIls: general('Example Bank - ILS current account', 110),
  bankUsd: general('Example Bank - USD account', 111),
  bankEur: general('Example Bank - EUR account', 111),
  deposit: general('Example Bank - ILS deposit', 120),
  // customers
  customerOrchard: business('Orchard Retail Ltd', 200),
  customerHarbor: business('Harbor Logistics Ltd', 200),
  customerLantern: business('Lantern Media Ltd', 200),
  customerMaple: business('Maple Analytics Inc', 210, 'USA'),
  customerBluefin: business('Bluefin Health LLC', 210, 'USA'),
  customerAlpine: business('Alpine Robotics GmbH', 210, 'DEU'),
  // other debtors
  incomeReceivable: general('Interest receivable', 300),
  prepaidExpenses: general('Prepaid expenses', 300),
  withholdingTaxReceivable: general('Tax withheld by customers', 310),
  // fixed and intangible assets
  computersCost: general('Computers - cost', 400),
  furnitureCost: general('Office furniture - cost', 400),
  computersDepreciation: general('Computers - accumulated depreciation', 410),
  furnitureDepreciation: general('Office furniture - accumulated depreciation', 410),
  softwareLicenseCost: general('Software license - cost', 420),
  softwareLicenseAmortization: general('Software license - accumulated amortization', 420),
  // suppliers
  supplierNimbus: business('Nimbus Cloud Hosting Inc', 500, 'USA'),
  supplierHilltop: business('Hilltop Offices Ltd', 500),
  supplierPixelForge: business('Pixel Forge Studio Ltd', 500),
  supplierCompass: business('Compass Travel Ltd', 500),
  supplierQuill: business('Quill Developer Tools Inc', 500, 'USA'),
  supplierAccountant: business('Example & Co CPA', 500),
  supplierCedarLaw: business('Cedar Law Offices', 500),
  supplierSignal: business('Signal Telecom Ltd', 500),
  supplierShield: business('Shield Insurance Agency Ltd', 500),
  supplierPaperclip: business('Paperclip Office Supply Ltd', 500),
  supplierBeacon: business('Beacon Marketing Ltd', 500),
  supplierSparkle: business('Sparkle Maintenance Ltd', 500),
  supplierDeltaQa: business('Delta QA Services GmbH', 500, 'DEU'),
  supplierCircuit: business('Circuit Hardware Ltd', 500),
  supplierOakline: business('Oakline Furniture Ltd', 500),
  // employees and payroll institutions
  salariesPayable: business('Employees - salaries payable', 510),
  payrollTaxWithheld: business('Tax authority - payroll withholding', 510),
  nationalInsurance: business('National insurance institute', 510),
  pensionEvergreen: business('Evergreen Pension Fund', 510),
  pensionSummit: business('Summit Pension Fund', 510),
  trainingFundHorizon: business('Horizon Training Fund', 510),
  vacationProvision: general('Provision for vacation', 520),
  recoveryProvision: general('Provision for recovery pay', 520),
  // other creditors
  accruedExpenses: general('Accrued expenses', 530),
  accruedAudit: general('Accrued audit fees', 530),
  deferredIncome: general('Deferred income', 540),
  vat: business('VAT authority', 550),
  incomeTaxAuthority: business('Income tax authority', 550),
  dividendTaxWithheld: business('Tax authority - dividend withholding', 550),
  shareholderDana: business('Dana Example - shareholder account', 560),
  shareholderNoam: business('Noam Example - shareholder account', 560),
  dividendPayable: general('Dividend payable', 560),
  // equity
  shareCapital: general('Ordinary share capital', 600),
  sharePremium: general('Share premium', 600),
  dividendInterim: general('Interim dividend', 610),
  dividendFinal: general('Final dividend', 610),
  // revenues
  revenueSubscriptionsIsrael: general('Subscriptions - Israel', 800),
  revenueServicesIsrael: general('Professional services - Israel', 800),
  revenueSubscriptionsExport: general('Subscriptions - export', 810),
  revenueServicesExport: general('Professional services - export', 810),
  // expenses
  hosting: general('Cloud hosting', 910),
  developerSalaries: general('Developer salaries', 920),
  developerBenefits: general('Developer pension and social benefits', 920),
  subcontractors: general('Development subcontractors', 921),
  developerTools: general('Developer tools and software', 922),
  conferenceTravel: general('Conferences abroad', 923),
  developmentDepreciation: general('Depreciation - computers and software', 924),
  rent: general('Office rent', 940),
  officeMaintenance: general('Office maintenance', 941),
  accountingFees: general('Accounting and audit', 942),
  legalFees: general('Legal', 942),
  marketing: general('Marketing', 943),
  insurance: general('Insurance', 944),
  managementTravel: general('Management travel abroad', 945),
  feesAndTaxes: general('Fees and municipal taxes', 946),
  furnitureDepreciationExpense: general('Depreciation - furniture', 947),
  officeSupplies: general('Office supplies', 948),
  communications: general('Communications', 948),
  bankFees: general('Bank fees', 990),
  exchangeDifferences: general('Exchange rate differences', 991),
  interestIncome: general('Interest income', 992),
  incomeTaxExpense: general('Income tax', 999),
} satisfies Record<string, Account>;

export type AccountKey = keyof typeof ACCOUNTS;

export const ACCOUNT_KEYS = Object.keys(ACCOUNTS) as AccountKey[];

/** The id of an account's financial entity. */
export const accountId = (key: AccountKey): string =>
  makeUUID('financial-entity', `financial-statements-example:${key}`);

/** One side of an entry: the amount in shekels, and in the entry's currency when it is not ILS. */
export type Posting = { account: AccountKey; amount: number; foreign?: number };

/** A ledger record: at most two accounts debited and two credited, equal on both sides. */
export type LedgerLine = {
  date: string;
  description: string;
  currency: Currency;
  debit: Posting[];
  credit: Posting[];
};

// ---------------------------------------------------------------------------------------------
// Writing the entries
// ---------------------------------------------------------------------------------------------

/** One side while the entries are written: agorot, and cents of the foreign currency. */
type Side = [account: AccountKey, agorot: number, foreignCents?: number];
type Entry = { date: string; description: string; currency: Currency; debit: Side[]; credit: Side[] };

const entries: Entry[] = [];

const agorot = (shekels: number): number => Math.round(shekels * 100);
const percentOf = (amount: number, percent: number): number => Math.round((amount * percent) / 100);

const two = (value: number): string => String(value).padStart(2, '0');
const on = (year: number, month: number, day: number): string =>
  `${year}-${two(month)}-${two(day)}`;
const nextMonth = (year: number, month: number): [number, number] =>
  month === 12 ? [year + 1, 1] : [year, month + 1];
const monthAfter = (year: number, month: number, months: number): [number, number] => {
  let result: [number, number] = [year, month];
  for (let step = 0; step < months; step++) {
    result = nextMonth(...result);
  }
  return result;
};
const QUARTER_ENDS = [3, 6, 9, 12];
const FOREIGN_ACCOUNTS = [
  ['bankUsd', 'USD'],
  ['bankEur', 'EUR'],
] as const;

/** Writes an entry. One dated after the books end is not written: it has not happened yet. */
function post(
  date: string,
  description: string,
  debit: Side[],
  credit: Side[],
  currency: Currency = 'ILS',
): void {
  if (Number(date.slice(0, 4)) > LAST_YEAR) {
    return;
  }
  const sides = (all: Side[]) => all.filter(([, amount]) => amount !== 0);
  entries.push({ date, description, currency, debit: sides(debit), credit: sides(credit) });
}

/** The debit balance of an account at the end of a day, of the entries written so far. */
function debitBalance(account: AccountKey, date: string, foreign = false): number {
  let balance = 0;
  const amountOf = ([, amount, foreignCents]: Side) => (foreign ? (foreignCents ?? 0) : amount);
  for (const entry of entries) {
    if (entry.date > date) {
      continue;
    }
    for (const side of entry.debit) {
      if (side[0] === account) balance += amountOf(side);
    }
    for (const side of entry.credit) {
      if (side[0] === account) balance -= amountOf(side);
    }
  }
  return balance;
}

const VAT_PERCENT: Record<BookYear, number> = { 2023: 17, 2024: 17, 2025: 18 };
const vatOn = (year: BookYear, net: number): number => percentOf(net, VAT_PERCENT[year]);

/** Invented exchange rates: shekels for one dollar or one euro in a month. */
const USD_RATES: Record<BookYear, (month: number) => number> = {
  2023: month => 3.55 + 0.015 * month,
  2024: month => 3.75 - 0.008 * month,
  2025: month => 3.62 - 0.022 * month,
};
const EUR_RATES: Record<BookYear, (month: number) => number> = {
  2023: month => 3.9 + 0.01 * month,
  2024: month => 3.95 + 0.006 * month,
  2025: month => 3.8 + 0.012 * month,
};
const rateOf = (currency: 'USD' | 'EUR', year: number, month: number): number =>
  Math.round((currency === 'USD' ? USD_RATES : EUR_RATES)[year as BookYear](month) * 10_000) /
  10_000;
/** Cents of a foreign currency in agorot, at the rate of a month. */
const inShekels = (cents: number, currency: 'USD' | 'EUR', year: number, month: number): number =>
  Math.round(cents * rateOf(currency, year, month));

/** An invoice to a customer in Israel, with VAT. Returns what the customer owes for it. */
function invoiceIsrael(
  date: string,
  customer: AccountKey,
  revenue: AccountKey,
  net: number,
  description: string,
): number {
  const vat = vatOn(Number(date.slice(0, 4)) as BookYear, net);
  post(date, description, [[customer, net + vat]], [
    [revenue, net],
    ['vat', vat],
  ]);
  return net + vat;
}

/** A supplier's invoice in shekels, with VAT. Returns what is owed for it. */
function supplierInvoice(
  date: string,
  supplier: AccountKey,
  expense: AccountKey,
  net: number,
  description: string,
  withVat = true,
): number {
  const vat = withVat ? vatOn(Number(date.slice(0, 4)) as BookYear, net) : 0;
  post(date, description, [
    [expense, net],
    ['vat', vat],
  ], [[supplier, net + vat]]);
  return net + vat;
}

const payFromBank = (date: string, supplier: AccountKey, amount: number, description: string) =>
  post(date, description, [[supplier, amount]], [['bankIls', amount]]);

/**
 * An invoice in a foreign currency and its settlement through the bank account of that currency a
 * month later. The rate has moved by then, and the difference is an exchange rate difference.
 */
function foreignInvoice(params: {
  year: number;
  month: number;
  day: number;
  currency: 'USD' | 'EUR';
  /** The customer or the supplier */
  party: AccountKey;
  /** The revenue account, or the expense account */
  account: AccountKey;
  cents: number;
  kind: 'sale' | 'purchase';
  description: string;
  settleDay: number;
}): void {
  const { year, month, day, currency, party, account, cents, kind, description } = params;
  const bank: AccountKey = currency === 'USD' ? 'bankUsd' : 'bankEur';
  const invoiced = inShekels(cents, currency, year, month);
  const [settleYear, settleMonth] = nextMonth(year, month);
  // December's is settled after the books end: it stays open.
  const settled =
    settleYear > LAST_YEAR ? invoiced : inShekels(cents, currency, settleYear, settleMonth);
  const settleDate = on(settleYear, settleMonth, params.settleDay);
  if (kind === 'sale') {
    post(on(year, month, day), description, [[party, invoiced, cents]], [[account, invoiced, cents]], currency);
    post(
      settleDate,
      `${description} - received`,
      [
        [bank, settled, cents],
        ['exchangeDifferences', Math.max(invoiced - settled, 0)],
      ],
      [
        [party, invoiced, cents],
        ['exchangeDifferences', Math.max(settled - invoiced, 0)],
      ],
      currency,
    );
  } else {
    post(on(year, month, day), description, [[account, invoiced, cents]], [[party, invoiced, cents]], currency);
    post(
      settleDate,
      `${description} - paid`,
      [
        [party, invoiced, cents],
        ['exchangeDifferences', Math.max(settled - invoiced, 0)],
      ],
      [
        [bank, settled, cents],
        ['exchangeDifferences', Math.max(invoiced - settled, 0)],
      ],
      currency,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// What happens every month
// ---------------------------------------------------------------------------------------------

type YearPlan = {
  /** The first month of the year the company has it; 1 unless said otherwise */
  developerSalaries: number;
  salariesFrom: number;
  rent: number;
  rentFrom: number;
  bankFees: number;
  hostingUsd: number;
  orchardSubscription: number;
  orchardFrom: number;
  harborProject: number;
  harborQuarters: number[];
  mapleSubscriptionUsd: number;
  mapleFrom: number;
  /** 0 in a year the customer is not one yet */
  bluefinSubscriptionUsd: number;
  bluefinFrom: number;
  alpineProjectEur: number;
  lanternAnnualSubscription: number;
  telecom: number;
  officeSupplies: number;
  cleaning: number;
  bookkeeping: number;
  insurancePremium: number;
  incomeTaxAdvance: number;
};

const PLAN: Record<BookYear, YearPlan> = {
  2023: {
    developerSalaries: 38_400.4,
    salariesFrom: 2,
    rent: 7_200,
    rentFrom: 3,
    bankFees: 86.4,
    hostingUsd: 610.37,
    orchardSubscription: 14_200,
    orchardFrom: 5,
    harborProject: 38_500,
    harborQuarters: [9, 12],
    mapleSubscriptionUsd: 6_800,
    mapleFrom: 4,
    bluefinSubscriptionUsd: 0,
    bluefinFrom: 1,
    alpineProjectEur: 0,
    lanternAnnualSubscription: 0,
    telecom: 1_169.7,
    officeSupplies: 1_250.35,
    cleaning: 2_850,
    bookkeeping: 4_500,
    insurancePremium: 8_400,
    incomeTaxAdvance: 0,
  },
  2024: {
    developerSalaries: 52_300.75,
    salariesFrom: 1,
    rent: 7_600,
    rentFrom: 1,
    bankFees: 94.9,
    hostingUsd: 1_150.82,
    orchardSubscription: 21_650.5,
    orchardFrom: 1,
    harborProject: 46_200,
    harborQuarters: QUARTER_ENDS,
    mapleSubscriptionUsd: 14_500,
    mapleFrom: 1,
    bluefinSubscriptionUsd: 0,
    bluefinFrom: 1,
    alpineProjectEur: 18_000,
    lanternAnnualSubscription: 36_000,
    telecom: 1_229.7,
    officeSupplies: 1_480.9,
    cleaning: 3_100,
    bookkeeping: 4_800,
    insurancePremium: 9_360,
    incomeTaxAdvance: 0,
  },
  2025: {
    developerSalaries: 58_900.2,
    salariesFrom: 1,
    rent: 8_100,
    rentFrom: 1,
    bankFees: 102.3,
    hostingUsd: 1_890.44,
    orchardSubscription: 27_480.75,
    orchardFrom: 1,
    harborProject: 54_600,
    harborQuarters: QUARTER_ENDS,
    mapleSubscriptionUsd: 19_800,
    mapleFrom: 1,
    bluefinSubscriptionUsd: 6_200,
    bluefinFrom: 3,
    alpineProjectEur: 24_500,
    lanternAnnualSubscription: 42_000,
    telecom: 1_289.7,
    officeSupplies: 1_610.45,
    cleaning: 3_350,
    bookkeeping: 5_200,
    insurancePremium: 10_200,
    incomeTaxAdvance: 6_500,
  },
};

function monthOf(year: BookYear, month: number): void {
  const plan = PLAN[year];
  const date = (day: number) => on(year, month, day);
  const [nextYear, following] = nextMonth(year, month);
  const nextDate = (day: number) => on(nextYear, following, day);
  const name = `${year}-${two(month)}`;

  // VAT is reported every two months and settled on the 15th of the month after them.
  if (month % 2 === 1) {
    const owed = -debitBalance('vat', on(year, month, 0));
    if (owed > 0) {
      post(date(15), 'VAT report - paid', [['vat', owed]], [['bankIls', owed]]);
    } else {
      post(date(15), 'VAT report - refund', [['bankIls', -owed]], [['vat', -owed]]);
    }
  }

  post(date(1), `Bank fees ${name}`, [['bankFees', agorot(plan.bankFees)]], [
    ['bankIls', agorot(plan.bankFees)],
  ]);

  if (month >= plan.salariesFrom) {
    const gross = agorot(plan.developerSalaries);
    const withheld = percentOf(gross, 24);
    const pension = percentOf(gross, 12.5);
    const evergreen = percentOf(pension, 60);
    const insurance = percentOf(gross, 7.45);
    const training = percentOf(gross, 7.5);
    post(date(28), `Salaries ${name}`, [['developerSalaries', gross]], [
      ['salariesPayable', gross - withheld],
      ['payrollTaxWithheld', withheld],
    ]);
    post(date(28), `Pension ${name}`, [['developerBenefits', pension]], [
      ['pensionEvergreen', evergreen],
      ['pensionSummit', pension - evergreen],
    ]);
    post(date(28), `National insurance and training fund ${name}`, [
      ['developerBenefits', insurance + training],
    ], [
      ['nationalInsurance', insurance],
      ['trainingFundHorizon', training],
    ]);
    // All of it is paid in the following month, so December's is owed at year end.
    post(nextDate(9), `Salaries ${name} - paid`, [['salariesPayable', gross - withheld]], [
      ['bankIls', gross - withheld],
    ]);
    post(nextDate(15), `Payroll taxes ${name} - paid`, [
      ['payrollTaxWithheld', withheld],
      ['nationalInsurance', insurance],
    ], [['bankIls', withheld + insurance]]);
    post(nextDate(15), `Pension ${name} - paid`, [
      ['pensionEvergreen', evergreen],
      ['pensionSummit', pension - evergreen],
    ], [['bankIls', pension]]);
    post(nextDate(15), `Training fund ${name} - paid`, [['trainingFundHorizon', training]], [
      ['bankIls', training],
    ]);
  }

  if (month >= plan.rentFrom) {
    const owed = supplierInvoice(date(1), 'supplierHilltop', 'rent', agorot(plan.rent), `Rent ${name}`);
    payFromBank(date(3), 'supplierHilltop', owed, `Rent ${name} - paid`);
  }

  foreignInvoice({
    year,
    month,
    day: 28,
    currency: 'USD',
    party: 'supplierNimbus',
    account: 'hosting',
    cents: agorot(plan.hostingUsd),
    kind: 'purchase',
    description: `Hosting ${name}`,
    settleDay: 20,
  });

  if (month >= plan.orchardFrom) {
    const owed = invoiceIsrael(
      date(5),
      'customerOrchard',
      'revenueSubscriptionsIsrael',
      agorot(plan.orchardSubscription),
      `Orchard subscription ${name}`,
    );
    post(nextDate(12), `Orchard subscription ${name} - received`, [['bankIls', owed]], [
      ['customerOrchard', owed],
    ]);
  }

  if (plan.harborQuarters.includes(month)) {
    const owed = invoiceIsrael(
      date(25),
      'customerHarbor',
      'revenueServicesIsrael',
      agorot(plan.harborProject),
      `Harbor integration project ${name}`,
    );
    // Harbor pays two months later and withholds 2% tax at source.
    const withheld = percentOf(owed, 2);
    post(on(...monthAfter(year, month, 2), 10), `Harbor integration project ${name} - received`, [
      ['bankIls', owed - withheld],
      ['withholdingTaxReceivable', withheld],
    ], [['customerHarbor', owed]]);
  }

  if (month >= plan.mapleFrom) {
    foreignInvoice({
      year,
      month,
      day: 2,
      currency: 'USD',
      party: 'customerMaple',
      account: 'revenueSubscriptionsExport',
      cents: agorot(plan.mapleSubscriptionUsd),
      kind: 'sale',
      description: `Maple subscription ${name}`,
      settleDay: 6,
    });
  }

  if (plan.bluefinSubscriptionUsd > 0 && month >= plan.bluefinFrom) {
    foreignInvoice({
      year,
      month,
      day: 2,
      currency: 'USD',
      party: 'customerBluefin',
      account: 'revenueSubscriptionsExport',
      cents: agorot(plan.bluefinSubscriptionUsd),
      kind: 'sale',
      description: `Bluefin subscription ${name}`,
      settleDay: 18,
    });
  }

  if (QUARTER_ENDS.includes(month)) {
    if (plan.alpineProjectEur > 0) {
      foreignInvoice({
        year,
        month,
        day: 20,
        currency: 'EUR',
        party: 'customerAlpine',
        account: 'revenueServicesExport',
        cents: agorot(plan.alpineProjectEur),
        kind: 'sale',
        description: `Alpine robotics project ${name}`,
        settleDay: 22,
      });
    }
    const telecom = supplierInvoice(date(10), 'supplierSignal', 'communications', agorot(plan.telecom), `Telecom, quarter to ${name}`);
    payFromBank(date(10), 'supplierSignal', telecom, `Telecom, quarter to ${name} - paid`);
    const supplies = supplierInvoice(date(14), 'supplierPaperclip', 'officeSupplies', agorot(plan.officeSupplies), `Office supplies, quarter to ${name}`);
    payFromBank(date(14), 'supplierPaperclip', supplies, `Office supplies, quarter to ${name} - paid`);
    // The cleaning company and the accountant are paid in the following month.
    const cleaning = supplierInvoice(date(26), 'supplierSparkle', 'officeMaintenance', agorot(plan.cleaning), `Cleaning, quarter to ${name}`);
    payFromBank(nextDate(8), 'supplierSparkle', cleaning, `Cleaning, quarter to ${name} - paid`);
    const bookkeeping = supplierInvoice(date(27), 'supplierAccountant', 'accountingFees', agorot(plan.bookkeeping), `Bookkeeping, quarter to ${name}`);
    payFromBank(nextDate(8), 'supplierAccountant', bookkeeping, `Bookkeeping, quarter to ${name} - paid`);

  }

  // Foreign currency the company does not need is sold for shekels; 5,000 stay in each account.
  for (const [bank, currency] of FOREIGN_ACCOUNTS) {
    const cents = debitBalance(bank, date(26), true) - 500_000;
    if (cents > 0) {
      const shekels = inShekels(cents, currency, year, month);
      post(date(27), `Sold ${currency} ${name}`, [['bankIls', shekels]], [[bank, shekels, cents]], currency);
    }
  }

  if (month === 7) {
    // The insurance year and Lantern's subscription year both run from July to June.
    post(date(1), `Insurance, year from ${name}`, [['insurance', agorot(plan.insurancePremium)]], [
      ['supplierShield', agorot(plan.insurancePremium)],
    ]);
    payFromBank(date(4), 'supplierShield', agorot(plan.insurancePremium), `Insurance, year from ${name} - paid`);
    if (plan.lanternAnnualSubscription > 0) {
      const owed = invoiceIsrael(
        date(1),
        'customerLantern',
        'revenueSubscriptionsIsrael',
        agorot(plan.lanternAnnualSubscription),
        `Lantern annual subscription from ${name}`,
      );
      post(date(20), `Lantern annual subscription from ${name} - received`, [['bankIls', owed]], [
        ['customerLantern', owed],
      ]);
    }
  }

  if (plan.incomeTaxAdvance > 0) {
    post(date(15), `Income tax advance ${name}`, [['incomeTaxAuthority', agorot(plan.incomeTaxAdvance)]], [
      ['bankIls', agorot(plan.incomeTaxAdvance)],
    ]);
  }
}

// ---------------------------------------------------------------------------------------------
// What happens once
// ---------------------------------------------------------------------------------------------

/** Entries of a year that are not monthly, dated before its year-end entries. */
const ONE_OFFS: Record<BookYear, () => void> = {
  2023: () => {
    post('2023-01-01', 'Shares issued', [['bankIls', agorot(600_000)]], [
      ['shareCapital', agorot(100)],
      ['sharePremium', agorot(599_900)],
    ]);
    post('2023-01-10', 'Shareholder loan - Dana', [['bankIls', agorot(80_000)]], [
      ['shareholderDana', agorot(80_000)],
    ]);
    post('2023-06-01', 'Shareholder loan - Noam', [['bankIls', agorot(40_000)]], [
      ['shareholderNoam', agorot(40_000)],
    ]);
    // Dollars for the first months of hosting, before any customer pays in dollars.
    const dollars = agorot(4_000);
    const shekels = inShekels(dollars, 'USD', 2023, 1);
    post('2023-01-25', 'Bought dollars', [['bankUsd', shekels, dollars]], [['bankIls', shekels]], 'USD');
    const incorporation = supplierInvoice('2023-01-12', 'supplierCedarLaw', 'legalFees', agorot(9_400), 'Incorporation');
    payFromBank('2023-01-20', 'supplierCedarLaw', incorporation, 'Incorporation - paid');
    post('2023-01-15', 'Companies registrar fee', [['feesAndTaxes', agorot(2_614)]], [
      ['bankIls', agorot(2_614)],
    ]);
    const computers = supplierInvoice('2023-02-06', 'supplierCircuit', 'computersCost', agorot(42_000), 'Computers');
    payFromBank('2023-02-20', 'supplierCircuit', computers, 'Computers - paid');
    const furniture = supplierInvoice('2023-03-02', 'supplierOakline', 'furnitureCost', agorot(24_500), 'Office furniture');
    payFromBank('2023-03-16', 'supplierOakline', furniture, 'Office furniture - paid');
    developerTools(2023, 2, 3_600);
  },
  2024: () => {
    post('2024-02-12', 'Companies registrar fee', [['feesAndTaxes', agorot(1_338)]], [
      ['bankIls', agorot(1_338)],
    ]);
    const license = supplierInvoice('2024-01-08', 'supplierCircuit', 'softwareLicenseCost', agorot(54_000), 'Software license, three years');
    payFromBank('2024-01-22', 'supplierCircuit', license, 'Software license - paid');
    developerTools(2024, 1, 4_200);
    auditInvoice(2024);
    // The studio is paid after each piece of work, and ahead of the next one in December.
    for (const month of [3, 6, 9]) {
      const owed = supplierInvoice(on(2024, month, 18), 'supplierPixelForge', 'subcontractors', agorot(20_000), `Design work ${month}/2024`);
      payFromBank(on(2024, month + 1, 9), 'supplierPixelForge', owed, `Design work ${month}/2024 - paid`);
    }
    payFromBank('2024-12-19', 'supplierPixelForge', agorot(35_100), 'Advance for design work in 2025');
    post('2024-07-10', 'Recovery pay of 2023 - paid', [['recoveryProvision', agorot(RECOVERY_PAY[2023])]], [
      ['bankIls', agorot(RECOVERY_PAY[2023])],
    ]);
    post('2024-09-01', 'Deposit for a year', [['deposit', agorot(150_000)]], [
      ['bankIls', agorot(150_000)],
    ]);
    post('2024-09-30', 'Shareholder loan - Dana, partly repaid', [['shareholderDana', agorot(30_000)]], [
      ['bankIls', agorot(30_000)],
    ]);
    const campaign = supplierInvoice('2024-10-14', 'supplierBeacon', 'marketing', agorot(14_000), 'Launch campaign');
    payFromBank('2024-11-11', 'supplierBeacon', campaign, 'Launch campaign - paid');
    // Flights to a conference: no VAT, and paid only in January.
    const flights = supplierInvoice('2024-11-21', 'supplierCompass', 'conferenceTravel', agorot(18_340.25), 'Conference flights and hotel', false);
    payFromBank('2025-01-14', 'supplierCompass', flights, 'Conference flights and hotel - paid');
  },
  2025: () => {
    post('2025-02-10', 'Companies registrar fee', [['feesAndTaxes', agorot(1_376)]], [
      ['bankIls', agorot(1_376)],
    ]);
    developerTools(2025, 1, 4_650);
    auditInvoice(2025);
    // The first invoice of the year uses up the advance of December.
    const first = supplierInvoice('2025-02-17', 'supplierPixelForge', 'subcontractors', agorot(30_000), 'Design work 2/2025');
    payFromBank('2025-03-09', 'supplierPixelForge', first - agorot(35_100), 'Design work 2/2025 - paid, less the advance');
    for (const month of [5, 8]) {
      const owed = supplierInvoice(on(2025, month, 18), 'supplierPixelForge', 'subcontractors', agorot(28_500), `Design work ${month}/2025`);
      payFromBank(on(2025, month + 1, 9), 'supplierPixelForge', owed, `Design work ${month}/2025 - paid`);
    }
    // December's is still owed at year end: the studio is a creditor again.
    supplierInvoice('2025-12-18', 'supplierPixelForge', 'subcontractors', agorot(41_200.6), 'Design work 12/2025');
    for (const month of QUARTER_ENDS) {
      foreignInvoice({
        year: 2025,
        month,
        day: 24,
        currency: 'EUR',
        party: 'supplierDeltaQa',
        account: 'subcontractors',
        cents: agorot(3_200),
        kind: 'purchase',
        description: `QA, quarter to ${month}/2025`,
        settleDay: 23,
      });
    }
    post('2025-03-31', 'Shareholder loan - Noam, repaid', [['shareholderNoam', agorot(40_000)]], [
      ['bankIls', agorot(40_000)],
    ]);
    // The tax return of 2024: what customers withheld is credited by the tax authority.
    const withheld = debitBalance('withholdingTaxReceivable', '2024-12-31');
    post('2025-04-30', 'Tax withheld by customers in 2023-2024, credited', [['incomeTaxAuthority', withheld]], [
      ['withholdingTaxReceivable', withheld],
    ]);
    const campaign = supplierInvoice('2025-04-07', 'supplierBeacon', 'marketing', agorot(16_500), 'Spring campaign');
    payFromBank('2025-05-05', 'supplierBeacon', campaign, 'Spring campaign - paid');
    supplierInvoice('2025-12-08', 'supplierBeacon', 'marketing', agorot(22_000), 'Winter campaign');
    const trip = supplierInvoice('2025-05-12', 'supplierCompass', 'managementTravel', agorot(9_870.4), 'Customer visits abroad', false);
    payFromBank('2025-05-26', 'supplierCompass', trip, 'Customer visits abroad - paid');
    payFromBank('2025-12-10', 'supplierCompass', agorot(12_000), 'Deposit for a conference in 2026');
    const computers = supplierInvoice('2025-06-03', 'supplierCircuit', 'computersCost', agorot(31_800), 'Computers');
    payFromBank('2025-06-17', 'supplierCircuit', computers, 'Computers - paid');
    post('2025-07-10', 'Recovery pay of 2024 - paid', [['recoveryProvision', agorot(RECOVERY_PAY[2024])]], [
      ['bankIls', agorot(RECOVERY_PAY[2024])],
    ]);
    // The deposit's first year of interest, part of it earned in 2024.
    const accrued = debitBalance('incomeReceivable', '2025-08-31');
    post('2025-09-01', 'Deposit interest', [['bankIls', agorot(6_000)]], [
      ['incomeReceivable', accrued],
      ['interestIncome', agorot(6_000) - accrued],
    ]);
    const advice = supplierInvoice('2025-09-08', 'supplierCedarLaw', 'legalFees', agorot(6_800), 'Dividend resolution');
    payFromBank('2025-10-06', 'supplierCedarLaw', advice, 'Dividend resolution - paid');
    // An interim dividend, paid less the tax withheld from it, which is paid over in November.
    post('2025-09-15', 'Interim dividend declared', [['dividendInterim', agorot(150_000)]], [
      ['dividendPayable', agorot(150_000)],
    ]);
    post('2025-10-01', 'Interim dividend paid', [['dividendPayable', agorot(150_000)]], [
      ['bankIls', agorot(105_000)],
      ['dividendTaxWithheld', agorot(45_000)],
    ]);
    post('2025-11-15', 'Tax withheld from the dividend - paid', [['dividendTaxWithheld', agorot(45_000)]], [
      ['bankIls', agorot(45_000)],
    ]);
    // A final dividend, declared before year end and paid after it.
    post('2025-12-20', 'Final dividend declared', [['dividendFinal', agorot(40_000)]], [
      ['dividendPayable', agorot(40_000)],
    ]);
    // Next year's developer tools are paid for before the invoice arrives.
    const dollars = agorot(4_900);
    const shekels = inShekels(dollars, 'USD', 2025, 12);
    post('2025-12-22', 'Developer tools 2026 - paid ahead', [['supplierQuill', shekels, dollars]], [
      ['bankUsd', shekels, dollars],
    ], 'USD');
  },
};

/** The year's developer tools: invoiced in dollars and paid at once. */
function developerTools(year: BookYear, month: number, dollars: number): void {
  const cents = agorot(dollars);
  const shekels = inShekels(cents, 'USD', year, month);
  post(on(year, month, 11), `Developer tools ${year}`, [['developerTools', shekels, cents]], [
    ['supplierQuill', shekels, cents],
  ], 'USD');
  // Paid from the shekel account: the dollar account is still empty early in the year.
  post(on(year, month, 11), `Developer tools ${year} - paid`, [['supplierQuill', shekels, cents]], [
    ['bankIls', shekels],
  ], 'USD');
}

/** The audit of the year before: invoiced in April against what was accrued, paid in May. */
function auditInvoice(year: BookYear): void {
  const accrued = agorot(AUDIT_FEE[(year - 1) as BookYear]);
  const vat = vatOn(year, accrued);
  post(on(year, 4, 22), `Audit of ${year - 1}`, [
    ['accruedAudit', accrued],
    ['vat', vat],
  ], [['supplierAccountant', accrued + vat]]);
  payFromBank(on(year, 5, 20), 'supplierAccountant', accrued + vat, `Audit of ${year - 1} - paid`);
}

// ---------------------------------------------------------------------------------------------
// Year end
// ---------------------------------------------------------------------------------------------

const AUDIT_FEE: Record<BookYear, number> = { 2023: 18_000, 2024: 21_000, 2025: 24_000 };
const RECOVERY_PAY: Record<BookYear, number> = { 2023: 4_158, 2024: 4_536, 2025: 4_914 };
const VACATION_INCREASE: Record<BookYear, number> = {
  2023: 16_420.3,
  2024: 11_380.45,
  2025: 13_905.1,
};
const ACCRUED_UTILITIES: Record<BookYear, number> = { 2023: 1_840.55, 2024: 2_115.2, 2025: 2_390.85 };
const COMPUTERS_DEPRECIATION: Record<BookYear, number> = {
  2023: 12_705,
  2024: 13_860,
  2025: 19_981.5,
};
const FURNITURE_DEPRECIATION: Record<BookYear, number> = { 2023: 1_429.17, 2024: 1_715, 2025: 1_715 };
const LICENSE_AMORTIZATION: Record<BookYear, number> = { 2023: 0, 2024: 18_000, 2025: 18_000 };
const DEPOSIT_INTEREST_ACCRUED: Record<BookYear, number> = { 2023: 0, 2024: 2_005.48, 2025: 1_972.6 };
const INCOME_TAX_PERCENT = 23;

const PROFIT_AND_LOSS_ACCOUNTS = ACCOUNT_KEYS.filter(key => ACCOUNTS[key].sortCode >= 800);

/** The year's result before income tax, of the entries written so far: income less expenses. */
function resultBeforeTax(year: BookYear): number {
  let result = 0;
  for (const key of PROFIT_AND_LOSS_ACCOUNTS) {
    if (key !== 'incomeTaxExpense') {
      result -= debitBalance(key, on(year, 12, 31)) - debitBalance(key, on(year - 1, 12, 31));
    }
  }
  return result;
}

/** Losses of earlier years that later profits have not used up yet, as a positive amount. */
let lossesCarriedForward = 0;

function yearEnd(year: BookYear): void {
  const last = on(year, 12, 31);
  const firstOfNext = on(year + 1, 1, 1);
  const accrue = (
    description: string,
    debit: AccountKey,
    credit: AccountKey,
    shekels: number,
    reversedNextYear = false,
  ) => {
    post(last, description, [[debit, agorot(shekels)]], [[credit, agorot(shekels)]]);
    if (reversedNextYear) {
      post(firstOfNext, `${description} - reversed`, [[credit, agorot(shekels)]], [
        [debit, agorot(shekels)],
      ]);
    }
  };

  accrue(`Depreciation of computers ${year}`, 'developmentDepreciation', 'computersDepreciation', COMPUTERS_DEPRECIATION[year]);
  accrue(`Depreciation of furniture ${year}`, 'furnitureDepreciationExpense', 'furnitureDepreciation', FURNITURE_DEPRECIATION[year]);
  accrue(`Amortization of the software license ${year}`, 'developmentDepreciation', 'softwareLicenseAmortization', LICENSE_AMORTIZATION[year]);
  accrue(`Vacation days not taken, ${year}`, 'developerSalaries', 'vacationProvision', VACATION_INCREASE[year]);
  accrue(`Recovery pay of ${year}`, 'developerSalaries', 'recoveryProvision', RECOVERY_PAY[year]);
  accrue(`Audit of ${year}`, 'accountingFees', 'accruedAudit', AUDIT_FEE[year]);
  accrue(`Electricity and water not yet billed, ${year}`, 'officeMaintenance', 'accruedExpenses', ACCRUED_UTILITIES[year], true);
  accrue(`Deposit interest earned in ${year}`, 'incomeReceivable', 'interestIncome', DEPOSIT_INTEREST_ACCRUED[year]);
  // Half of the insurance year and of Lantern's subscription year belongs to next year.
  accrue(`Insurance paid for ${year + 1}`, 'prepaidExpenses', 'insurance', PLAN[year].insurancePremium / 2, true);
  accrue(`Subscription invoiced for ${year + 1}`, 'revenueSubscriptionsIsrael', 'deferredIncome', PLAN[year].lanternAnnualSubscription / 2, true);

  // The foreign currency accounts are restated at the rate of December.
  for (const [bank, currency] of FOREIGN_ACCOUNTS) {
    const restated = inShekels(debitBalance(bank, last, true), currency, year, 12);
    const difference = restated - debitBalance(bank, last);
    post(last, `Revaluation of the ${currency} account ${year}`, [
      [bank, Math.max(difference, 0)],
      ['exchangeDifferences', Math.max(-difference, 0)],
    ], [
      ['exchangeDifferences', Math.max(difference, 0)],
      [bank, Math.max(-difference, 0)],
    ], currency);
  }

  // Income tax on the year's profit, after the losses of earlier years.
  const result = resultBeforeTax(year);
  const taxable = Math.max(result - lossesCarriedForward, 0);
  lossesCarriedForward = Math.max(lossesCarriedForward - result, 0);
  const tax = percentOf(taxable, INCOME_TAX_PERCENT);
  post(last, `Income tax provision ${year}`, [['incomeTaxExpense', tax]], [['incomeTaxAuthority', tax]]);
}

for (const year of YEARS) {
  for (let month = 1; month <= 12; month++) {
    monthOf(year, month);
    if (month === 1) {
      ONE_OFFS[year]();
    }
  }
  yearEnd(year);
}

const posting = ([account, amount, foreignCents]: Side): Posting => ({
  account,
  amount: amount / 100,
  ...(foreignCents === undefined ? {} : { foreign: foreignCents / 100 }),
});

/** Every ledger record of the three years, in date order. */
export const LEDGER_LINES: LedgerLine[] = entries
  .filter(entry => entry.debit.length > 0)
  .map((entry, index) => ({ entry, index }))
  .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.index - b.index)
  .map(({ entry }) => ({
    date: entry.date,
    description: entry.description,
    currency: entry.currency,
    debit: entry.debit.map(posting),
    credit: entry.credit.map(posting),
  }));
