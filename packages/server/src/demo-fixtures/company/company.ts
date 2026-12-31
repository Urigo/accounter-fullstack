import { makeUUID } from '../helpers/deterministic-uuid.js';
import { documentImageUrl } from './document-image.js';
import {
  addDays,
  bankDay,
  between,
  coreEntityId,
  demoId,
  inventedNumber,
  isoDate,
  lastDayOfMonth,
  monthLabel,
  round2,
  text,
  unit,
  yearMonth,
  type DemoLocale,
  type Text,
} from './helpers.js';
import { buildDemoPayroll, type DemoPayroll } from './payroll.js';

/**
 * The demo company: one invented small Israeli software company and a year of its books.
 *
 * Everything is made up: the company, its customers and suppliers, its workers, every number and
 * every identity number (see `inventedNumber` for the ranges those keep to). Nothing here was
 * taken from anybody's books.
 *
 * The company is built by code, not written out row by row, so a year of months that reconcile
 * stays a few hundred lines: each customer and supplier is a rule ("invoiced on the 1st, pays on
 * the 10th"), and the VAT payments, the card statements and the bank balances are added up from
 * what those rules produced. It reads no clock and no random source: the same options give the
 * same rows, with the same ids, on every run.
 *
 * What is not here is the ledger. Ledger records are written by the server from these rows
 * (`generate-ledger.ts`), as they are for a real business.
 */

/** The books cover this calendar year, which is also the tax year the payroll runs in. */
export const DEMO_YEAR = 2026;

/** The day the books stop at: nothing in the company is dated after it. */
export const DEMO_AS_OF = '2026-12-16';

/** The business `seedAdminCore` creates by default, which the demo company's books belong to. */
export const DEMO_OWNER_ID = makeUUID('business', 'Admin Business');

export const DEMO_VAT_RATE = 0.18;

export type DemoCurrency = 'ILS' | 'USD' | 'EUR';

export interface DemoBusiness {
  key: string;
  id: string;
  name: string;
  hebrewName: string | null;
  country: string;
  vatNumber: string | null;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  email: string | null;
  website: string | null;
  /** The ledger account its charges are booked to, when it has one. */
  taxCategoryId: string | null;
  noInvoicesRequired: boolean;
  optionalVat: boolean;
  /** Set for a customer: what the business page shows about it as a client. */
  client: { emails: string[]; remark: string } | null;
  /** The day the company first dealt with it; the business page shows the month. */
  since: string;
}

export interface DemoTaxCategory {
  key: string;
  id: string;
  name: string;
}

export interface DemoTag {
  key: string;
  id: string;
  name: string;
}

export interface DemoAccount {
  key: 'bank' | 'card';
  id: string;
  accountNumber: string;
  name: string;
  type: 'BANK_ACCOUNT' | 'CREDIT_CARD';
  bank: { bankNumber: number; branchNumber: number } | null;
  /** The ledger account of the money held in each currency. */
  taxCategoryIds: Partial<Record<DemoCurrency, string>>;
  openingBalances: Partial<Record<DemoCurrency, number>>;
}

export type DemoChargeType = 'PAYROLL' | 'CONVERSION' | null;

export interface DemoCharge {
  key: string;
  id: string;
  description: string | null;
  type: DemoChargeType;
  tagIds: string[];
  taxCategoryId: string | null;
  /** The invoice and the payment are in different currencies, and that is expected. */
  invoicePaymentCurrencyDiff: boolean;
  accountantStatus: 'UNAPPROVED' | 'PENDING' | 'APPROVED';
  /** Businesses this charge leaves with a balance on purpose, with the reason. */
  unbalancedBusinesses: { businessId: string; remark: string }[];
  /**
   * Why the charge is left incomplete on purpose, so the screens that ask for attention have
   * something to show. Null for a charge whose ledger must generate without errors.
   */
  attention: string | null;
  /** The date the charge is listed under: its earliest transaction or document. */
  date: string;
}

export interface DemoTransaction {
  id: string;
  chargeId: string;
  accountId: string;
  businessId: string | null;
  amount: number;
  currency: DemoCurrency;
  eventDate: string;
  debitDate: string;
  description: string;
  reference: string;
  isFee: boolean;
  /** The account's balance in this currency after the transaction. */
  currentBalance: number;
}

export type DemoDocumentType =
  'INVOICE' | 'INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_INVOICE' | 'UNPROCESSED';

export interface DemoDocument {
  id: string;
  chargeId: string;
  type: DemoDocumentType;
  serialNumber: string | null;
  date: string | null;
  totalAmount: number | null;
  vatAmount: number | null;
  currency: DemoCurrency | null;
  creditorId: string | null;
  debtorId: string | null;
  allocationNumber: string | null;
  description: string | null;
  imageUrl: string;
  fileUrl: string;
}

export interface DemoExchangeRate {
  date: string;
  usd: number;
  eur: number;
  gbp: number;
  cad: number;
  jpy: number;
  aud: number;
  sek: number;
}

export interface DemoCompany {
  ownerId: string;
  locale: DemoLocale;
  /** How the owner business itself is presented. */
  profile: {
    name: string;
    hebrewName: string;
    vatNumber: string;
    address: string;
    city: string;
    zipCode: string;
    email: string;
    website: string;
    registrationDate: string;
  };
  /** Display names for the entities `seedAdminCore` created under generic names. */
  coreEntityNames: { id: string; name: string }[];
  /** The ledger accounts of the authorities `seedAdminCore` created as businesses. */
  authorityTaxCategories: { businessId: string; taxCategoryId: string }[];
  /** `businesses_admin` columns the company sets, by column name. */
  adminContext: Record<string, string | number>;
  businesses: DemoBusiness[];
  taxCategories: DemoTaxCategory[];
  tags: DemoTag[];
  accounts: DemoAccount[];
  exchangeRates: DemoExchangeRate[];
  charges: DemoCharge[];
  transactions: DemoTransaction[];
  documents: DemoDocument[];
  payroll: DemoPayroll;
  /** Charges a screenshot or a test wants to find by what they are, not by position. */
  landmarks: {
    /** The office-supplies charge of November: one bank debit, one tax invoice. */
    exampleChargeId: string;
    /** The customer whose page is worth showing. */
    customerBusinessId: string;
    /** The latest month whose VAT report and payroll are complete. */
    reportMonth: `${number}-${number}`;
  };
}

export interface DemoCompanyOptions {
  ownerId?: string;
  /** The language of names and descriptions. Figures and dates are the same in both. */
  locale?: DemoLocale;
}

// ---------------------------------------------------------------------------------------------
// Who is who

type BusinessSpec = {
  key: string;
  name: Text;
  country: string;
  /** First eight digits of an invented company number, for an Israeli business. */
  number?: string;
  address?: Text;
  city?: Text;
  zipCode?: string;
  domain?: string;
  taxCategory?: TaxCategoryKey;
  noInvoicesRequired?: boolean;
  optionalVat?: boolean;
  client?: { remark: Text };
};

const TAX_CATEGORIES = {
  incomeLocal: text('Software services income', 'הכנסות משירותי תוכנה'),
  incomeExport: text('Export services income', 'הכנסות מיצוא שירותים'),
  rent: text('Rent', 'שכירות'),
  office: text('Office expenses', 'הוצאות משרד'),
  software: text('Cloud and software', 'ענן ותוכנה'),
  professional: text('Professional services', 'שירותים מקצועיים'),
  communications: text('Communications', 'תקשורת'),
  refreshments: text('Refreshments', 'כיבוד'),
  utilities: text('Electricity', 'חשמל'),
  insurance: text('Insurance', 'ביטוח'),
  training: text('Conferences and training', 'כנסים והשתלמויות'),
  bankIls: text('Yarden Bank, shekel account', 'בנק ירדן, חשבון שקלי'),
  bankUsd: text('Yarden Bank, dollar account', 'בנק ירדן, חשבון דולרי'),
  bankEur: text('Yarden Bank, euro account', 'בנק ירדן, חשבון אירו'),
  card: text('Credit card 4821', 'כרטיס אשראי 4821'),
  salaries: text('Salaries', 'שכר עבודה'),
  socialSecurityExpenses: text('National Insurance, employer share', 'ביטוח לאומי מעסיק'),
  pensionExpenses: text('Pension, employer share', 'פנסיה מעסיק'),
  severanceExpenses: text('Severance fund deposits', 'הפרשות לפיצויים'),
  trainingFundExpenses: text('Study fund, employer share', 'קרן השתלמות מעסיק'),
  imputedExpenses: text('Imputed benefits, expense', 'זקיפות שווי, הוצאה'),
  imputedIncome: text('Imputed benefits, income', 'זקיפות שווי, הכנסה'),
  vatSettlement: text('VAT settlement', 'התחשבנות מע״מ'),
} satisfies Record<string, Text>;

type TaxCategoryKey = keyof typeof TAX_CATEGORIES;

const TAGS = {
  income: text('Income', 'הכנסות'),
  rent: text('Rent', 'שכירות'),
  office: text('Office', 'משרד'),
  software: text('Software', 'תוכנה'),
  professional: text('Professional services', 'שירותים מקצועיים'),
  communications: text('Communications', 'תקשורת'),
  insurance: text('Insurance', 'ביטוח'),
  training: text('Training', 'הדרכה'),
  payroll: text('Payroll', 'שכר'),
  taxes: text('Taxes', 'מיסים'),
  bank: text('Bank', 'בנק'),
} satisfies Record<string, Text>;

type TagKey = keyof typeof TAGS;

const BUSINESSES: BusinessSpec[] = [
  // Customers
  {
    key: 'galil',
    name: text('Galil Freight Systems Ltd.', 'גליל מערכות שילוח בע״מ'),
    country: 'ISR',
    number: '51900214',
    address: text('12 HaTaasiya St.', 'התעשייה 12'),
    city: text('Haifa', 'חיפה'),
    zipCode: '3296812',
    domain: 'galil-freight.example',
    taxCategory: 'incomeLocal',
    client: {
      remark: text(
        'Dispatch platform: monthly retainer, invoiced on the 1st.',
        'פלטפורמת שיבוץ: ריטיינר חודשי, חשבונית ב-1 לחודש.',
      ),
    },
  },
  {
    key: 'tamar',
    name: text('Tamar Clinics Group Ltd.', 'קבוצת מרפאות תמר בע״מ'),
    country: 'ISR',
    number: '51900347',
    address: text('48 HaNassi Blvd.', 'שדרות הנשיא 48'),
    city: text('Rehovot', 'רחובות'),
    zipCode: '7645301',
    domain: 'tamar-clinics.example',
    taxCategory: 'incomeLocal',
    client: {
      remark: text(
        'Booking system: support and maintenance plan.',
        'מערכת זימון תורים: חבילת תמיכה ותחזוקה.',
      ),
    },
  },
  {
    key: 'mishor',
    name: text('Mishor Analytics Ltd.', 'מישור אנליטיקס בע״מ'),
    country: 'ISR',
    number: '51900478',
    address: text('7 HaOren St.', 'האורן 7'),
    city: text("Be'er Sheva", 'באר שבע'),
    zipCode: '8489312',
    domain: 'mishor-analytics.example',
    taxCategory: 'incomeLocal',
    client: { remark: text('Fixed-price projects.', 'פרויקטים במחיר קבוע.') },
  },
  {
    key: 'harbor',
    name: text('Harbor & Pine Logistics Inc.', 'Harbor & Pine Logistics Inc.'),
    country: 'USA',
    address: text('410 Wharf Row, Suite 6', '410 Wharf Row, Suite 6'),
    city: text('Portland, OR', 'Portland, OR'),
    zipCode: '97209',
    domain: 'harborpine.example',
    taxCategory: 'incomeExport',
    client: {
      remark: text(
        'Route planner: monthly subscription in dollars.',
        'מתכנן מסלולים: מנוי חודשי בדולרים.',
      ),
    },
  },
  {
    key: 'altmark',
    name: text('Altmark Robotik GmbH', 'Altmark Robotik GmbH'),
    country: 'DEU',
    address: text('Werkstrasse 21', 'Werkstrasse 21'),
    city: text('Leipzig', 'Leipzig'),
    zipCode: '04109',
    domain: 'altmark-robotik.example',
    taxCategory: 'incomeExport',
    client: {
      remark: text(
        'Fleet telemetry: monthly subscription in euros.',
        'טלמטריה לצי רכבים: מנוי חודשי באירו.',
      ),
    },
  },
  // Local suppliers
  {
    key: 'alon',
    name: text('Alon Towers Management Ltd.', 'מגדלי אלון ניהול בע״מ'),
    country: 'ISR',
    number: '51900612',
    address: text('3 HaMelacha St.', 'המלאכה 3'),
    city: text('Tel Aviv', 'תל אביב'),
    zipCode: '6721503',
    domain: 'alon-towers.example',
    taxCategory: 'rent',
  },
  {
    key: 'shaked',
    name: text('Shaked Office Supplies Ltd.', 'שקד ציוד משרדי בע״מ'),
    country: 'ISR',
    number: '51900745',
    address: text('19 HaSadna St.', 'הסדנא 19'),
    city: text('Holon', 'חולון'),
    zipCode: '5881504',
    domain: 'shaked-office.example',
    taxCategory: 'office',
  },
  {
    key: 'barkai',
    name: text('Barkai Accounting Services Ltd.', 'ברקאי שירותי חשבונאות בע״מ'),
    country: 'ISR',
    number: '51900876',
    address: text('25 Weizmann St.', 'ויצמן 25'),
    city: text('Givatayim', 'גבעתיים'),
    zipCode: '5323408',
    domain: 'barkai-cpa.example',
    taxCategory: 'professional',
  },
  {
    key: 'netiv',
    name: text('Netiv Telecom Ltd.', 'נתיב תקשורת בע״מ'),
    country: 'ISR',
    number: '51900923',
    address: text('60 HaYarkon Rd.', 'דרך הירקון 60'),
    city: text('Petah Tikva', 'פתח תקווה'),
    zipCode: '4951107',
    domain: 'netiv-telecom.example',
    taxCategory: 'communications',
  },
  {
    key: 'hadas',
    name: text('Hadas Coffee Roasters Ltd.', 'הדס בית קלייה בע״מ'),
    country: 'ISR',
    number: '51901054',
    address: text('8 Levontin St.', 'לבונטין 8'),
    city: text('Tel Aviv', 'תל אביב'),
    zipCode: '6511206',
    domain: 'hadas-coffee.example',
    taxCategory: 'refreshments',
  },
  {
    key: 'merkaz',
    name: text('Merkaz Energy Ltd.', 'מרכז אנרגיה בע״מ'),
    country: 'ISR',
    number: '51901187',
    address: text('100 HaHashmal St.', 'החשמל 100'),
    city: text('Ramat Gan', 'רמת גן'),
    zipCode: '5252007',
    domain: 'merkaz-energy.example',
    taxCategory: 'utilities',
  },
  {
    key: 'dror',
    name: text('Dror, Navon & Co. Law Offices', 'דרור, נבון ושות׳ עורכי דין'),
    country: 'ISR',
    number: '51901232',
    address: text('14 Rothschild Blvd.', 'שדרות רוטשילד 14'),
    city: text('Tel Aviv', 'תל אביב'),
    zipCode: '6688117',
    domain: 'dror-navon.example',
    taxCategory: 'professional',
  },
  {
    key: 'sela',
    name: text('Sela Insurance Agency Ltd.', 'סלע סוכנות לביטוח בע״מ'),
    country: 'ISR',
    number: '51901365',
    address: text('31 Jabotinsky St.', "ז'בוטינסקי 31"),
    city: text('Ramat Gan', 'רמת גן'),
    zipCode: '5251108',
    domain: 'sela-insurance.example',
    taxCategory: 'insurance',
    // Insurance premiums carry no VAT.
    optionalVat: true,
  },
  // Suppliers abroad
  {
    key: 'cumulus',
    name: text('Cumulus Peak Hosting Inc.', 'Cumulus Peak Hosting Inc.'),
    country: 'USA',
    address: text('2200 Ridgeline Way', '2200 Ridgeline Way'),
    city: text('Boise, ID', 'Boise, ID'),
    zipCode: '83702',
    domain: 'cumuluspeak.example',
    taxCategory: 'software',
  },
  {
    key: 'forgeline',
    name: text('Forgeline Inc.', 'Forgeline Inc.'),
    country: 'USA',
    address: text('77 Anvil Court', '77 Anvil Court'),
    city: text('Austin, TX', 'Austin, TX'),
    zipCode: '78701',
    domain: 'forgeline.example',
    taxCategory: 'software',
  },
  {
    key: 'mailwise',
    name: text('Mailwise Inc.', 'Mailwise Inc.'),
    country: 'USA',
    address: text('9 Lantern Square', '9 Lantern Square'),
    city: text('Denver, CO', 'Denver, CO'),
    zipCode: '80202',
    domain: 'mailwise.example',
    taxCategory: 'software',
  },
  {
    key: 'pixelgrove',
    name: text('Pixelgrove B.V.', 'Pixelgrove B.V.'),
    country: 'NLD',
    address: text('Tulpkade 5', 'Tulpkade 5'),
    city: text('Utrecht', 'Utrecht'),
    zipCode: '3511 AB',
    domain: 'pixelgrove.example',
    taxCategory: 'software',
  },
  {
    key: 'devsummit',
    name: text('Baltic Dev Summit OÜ', 'Baltic Dev Summit OÜ'),
    country: 'EST',
    address: text('Sadama 14', 'Sadama 14'),
    city: text('Tallinn', 'Tallinn'),
    zipCode: '10111',
    domain: 'balticdevsummit.example',
    taxCategory: 'training',
  },
  // The bank and the payroll funds
  {
    key: 'bank',
    name: text('Yarden Bank', 'בנק ירדן'),
    country: 'ISR',
    noInvoicesRequired: true,
  },
  {
    key: 'pensionFund',
    name: text('Arbel Pension Fund', 'ארבל קרן פנסיה'),
    country: 'ISR',
    noInvoicesRequired: true,
  },
  {
    key: 'trainingFund',
    name: text('Arbel Study Fund', 'ארבל קרן השתלמות'),
    country: 'ISR',
    noInvoicesRequired: true,
  },
  {
    key: 'taxDeductions',
    name: text('Income Tax, payroll deductions', 'מס הכנסה ניכויים'),
    country: 'ISR',
    noInvoicesRequired: true,
  },
];

const PROFILE = {
  name: text('Koralit Software Ltd.', 'קורלית תוכנה בע״מ'),
  number: '51900109',
  address: text('3 HaMelacha St., 4th floor', 'המלאכה 3, קומה 4'),
  city: text('Tel Aviv', 'תל אביב'),
  zipCode: '6721503',
  domain: 'koralit.example',
};

// ---------------------------------------------------------------------------------------------
// Exchange rates

/**
 * Invented daily exchange rates: a slow wave with a small wobble, close to where the shekel has
 * been, and not any day's real rate. Every currency column is filled on every day, since the
 * server reads the latest row whole.
 */
export function demoExchangeRate(date: string): DemoExchangeRate {
  const day = Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000) - 20_447;
  const wave = (base: number, swing: number, period: number, phase: number, digits: number) => {
    const value =
      base +
      swing * Math.sin(day / period + phase) +
      swing * 0.3 * Math.sin(day / 9 + phase * 2) +
      (unit(`rate:${date}:${base}`) - 0.5) * swing * 0.08;
    return Number(value.toFixed(digits));
  };
  return {
    date,
    usd: wave(3.36, 0.09, 58, 0, 3),
    eur: wave(3.82, 0.11, 71, 1, 4),
    gbp: wave(4.46, 0.12, 64, 2, 4),
    cad: wave(2.44, 0.06, 80, 3, 4),
    jpy: wave(0.0224, 0.0008, 90, 4, 4),
    aud: wave(2.19, 0.06, 75, 5, 4),
    sek: wave(0.345, 0.01, 85, 6, 4),
  };
}

function rateOf(currency: DemoCurrency, date: string): number {
  if (currency === 'ILS') {
    return 1;
  }
  const rates = demoExchangeRate(date);
  return currency === 'USD' ? rates.usd : rates.eur;
}

// ---------------------------------------------------------------------------------------------
// The books

export function buildDemoCompany(options: DemoCompanyOptions = {}): DemoCompany {
  const ownerId = options.ownerId ?? DEMO_OWNER_ID;
  const locale = options.locale ?? 'en';
  const say = (value: Text): string => value[locale];

  const core = (type: 'business' | 'tax_category', name: string) =>
    coreEntityId(type, name, ownerId);
  const vatBusinessId = core('business', 'VAT');
  const taxBusinessId = core('business', 'Tax');
  const socialSecurityBusinessId = core('business', 'Social Security');
  const generalFeeTaxCategoryId = core('tax_category', 'General Fee');
  const exchangeRatesTaxCategoryId = core('tax_category', 'Exchange Rates');

  const taxCategories: DemoTaxCategory[] = Object.entries(TAX_CATEGORIES).map(([key, name]) => ({
    key,
    id: demoId('tax-category', key),
    name: say(name),
  }));
  const taxCategoryId = (key: TaxCategoryKey) => demoId('tax-category', key);

  const tags: DemoTag[] = Object.entries(TAGS).map(([key, name]) => ({
    key,
    id: demoId('tag', key),
    name: say(name),
  }));
  const tagId = (key: TagKey) => demoId('tag', key);

  const businesses: DemoBusiness[] = BUSINESSES.map(spec => ({
    key: spec.key,
    id: demoId('business', spec.key),
    name: say(spec.name),
    hebrewName: spec.country === 'ISR' ? spec.name.he : null,
    country: spec.country,
    vatNumber: spec.number ? inventedNumber(spec.number) : null,
    address: spec.address ? say(spec.address) : null,
    city: spec.city ? say(spec.city) : null,
    zipCode: spec.zipCode ?? null,
    email: spec.domain ? `billing@${spec.domain}` : null,
    website: spec.domain ? `https://${spec.domain}` : null,
    taxCategoryId: spec.taxCategory ? taxCategoryId(spec.taxCategory) : null,
    noInvoicesRequired: spec.noInvoicesRequired ?? false,
    optionalVat: spec.optionalVat ?? false,
    client: spec.client
      ? { emails: [`accounts@${spec.domain}`], remark: say(spec.client.remark) }
      : null,
    since: addDays('2022-03-01', Math.floor(unit(`since:${spec.key}`) * 1200)),
  }));
  const business = (key: string): DemoBusiness => {
    const found = businesses.find(candidate => candidate.key === key);
    if (!found) {
      throw new Error(`The demo company has no business "${key}"`);
    }
    return found;
  };
  const owner = {
    id: ownerId,
    name: say(PROFILE.name),
    details: [
      `${locale === 'he' ? 'ח.פ.' : 'Company no.'} ${inventedNumber(PROFILE.number)}`,
      `${say(PROFILE.address)}, ${say(PROFILE.city)}`,
    ],
  };
  const partyOf = (found: DemoBusiness) => ({
    name: found.name,
    details: [
      ...(found.vatNumber
        ? [`${locale === 'he' ? 'ח.פ.' : 'Company no.'} ${found.vatNumber}`]
        : []),
      [found.address, found.city].filter(Boolean).join(', '),
    ].filter(Boolean),
  });

  const accounts: DemoAccount[] = [
    {
      key: 'bank',
      id: demoId('account', 'bank'),
      accountNumber: '208415',
      name: say(text('Yarden Bank, business account', 'בנק ירדן, חשבון עסקי')),
      type: 'BANK_ACCOUNT',
      // No bank answers to number 99: the account belongs to the invented Yarden Bank.
      bank: { bankNumber: 99, branchNumber: 104 },
      taxCategoryIds: {
        ILS: taxCategoryId('bankIls'),
        USD: taxCategoryId('bankUsd'),
        EUR: taxCategoryId('bankEur'),
      },
      openingBalances: { ILS: 386_450.2, USD: 14_300, EUR: 6950 },
    },
    {
      key: 'card',
      id: demoId('account', 'card'),
      accountNumber: '4821',
      name: say(text('Company credit card', 'כרטיס אשראי של החברה')),
      type: 'CREDIT_CARD',
      bank: null,
      taxCategoryIds: { ILS: taxCategoryId('card') },
      openingBalances: { ILS: 0 },
    },
  ];
  const accountId = (key: 'bank' | 'card') => demoId('account', key);

  // -- builders -------------------------------------------------------------------------------

  const charges: DemoCharge[] = [];
  const transactions: Omit<DemoTransaction, 'currentBalance'>[] = [];
  const documents: DemoDocument[] = [];

  const addCharge = (
    key: string,
    spec: {
      description: Text | null;
      tags: TagKey[];
      type?: DemoChargeType;
      taxCategoryId?: string;
      invoicePaymentCurrencyDiff?: boolean;
      unbalanced?: { businessId: string; remark: Text }[];
      attention?: string;
    },
  ): string => {
    const id = demoId('charge', key);
    charges.push({
      key,
      id,
      description: spec.description ? say(spec.description) : null,
      type: spec.type ?? null,
      tagIds: spec.tags.map(tagId),
      taxCategoryId: spec.taxCategoryId ?? null,
      invoicePaymentCurrencyDiff: spec.invoicePaymentCurrencyDiff ?? false,
      accountantStatus: 'PENDING',
      unbalancedBusinesses: (spec.unbalanced ?? []).map(entry => ({
        businessId: entry.businessId,
        remark: say(entry.remark),
      })),
      attention: spec.attention ?? null,
      date: DEMO_AS_OF,
    });
    return id;
  };

  const addTransaction = (
    chargeId: string,
    key: string,
    spec: {
      account: 'bank' | 'card';
      businessId: string | null;
      amount: number;
      currency?: DemoCurrency;
      date: string;
      description: Text;
      isFee?: boolean;
    },
  ): void => {
    transactions.push({
      id: demoId('transaction', key),
      chargeId,
      accountId: accountId(spec.account),
      businessId: spec.businessId,
      amount: round2(spec.amount),
      currency: spec.currency ?? 'ILS',
      eventDate: spec.date,
      debitDate: spec.date,
      description: say(spec.description),
      reference: String(between(`reference:${key}`, 10_000_000, 99_999_999)),
      isFee: spec.isFee ?? false,
    });
  };

  const DOCUMENT_TITLES: Record<DemoDocumentType, Text> = {
    INVOICE: text('Tax invoice', 'חשבונית מס'),
    INVOICE_RECEIPT: text('Tax invoice / receipt', 'חשבונית מס / קבלה'),
    RECEIPT: text('Receipt', 'קבלה'),
    CREDIT_INVOICE: text('Credit invoice', 'חשבונית זיכוי'),
    UNPROCESSED: text('Document', 'מסמך'),
  };

  const addDocument = (
    chargeId: string,
    key: string,
    spec: {
      type: Exclude<DemoDocumentType, 'UNPROCESSED'>;
      serialNumber: string;
      date: string;
      /** Who issued it. The other side is the owner. */
      issuer: DemoBusiness | 'owner';
      counterparty: DemoBusiness;
      net: number;
      vat: number | null;
      currency?: DemoCurrency;
      line: Text;
    },
  ): void => {
    const currency = spec.currency ?? 'ILS';
    const total = round2(spec.net + (spec.vat ?? 0));
    const issuedByOwner = spec.issuer === 'owner';
    // The Tax Authority's allocation number, which an invoice with VAT above the threshold carries.
    const allocationNumber =
      spec.type !== 'RECEIPT' && currency === 'ILS' && (spec.vat ?? 0) > 0 && spec.net >= 5000
        ? String(between(`allocation:${key}`, 100_000_000, 999_999_999))
        : null;
    const image = documentImageUrl({
      locale,
      title: say(DOCUMENT_TITLES[spec.type]),
      serialNumber: spec.serialNumber,
      date: spec.date,
      issuer: issuedByOwner ? owner : partyOf(spec.counterparty),
      recipient: issuedByOwner ? partyOf(spec.counterparty) : owner,
      line: say(spec.line),
      currency,
      net: spec.net,
      vat: spec.type === 'RECEIPT' ? null : spec.vat,
      total,
      allocationNumber,
    });
    documents.push({
      id: demoId('document', key),
      chargeId,
      type: spec.type,
      serialNumber: spec.serialNumber,
      date: spec.date,
      totalAmount: total,
      vatAmount: spec.type === 'RECEIPT' ? null : (spec.vat ?? 0),
      currency,
      creditorId: issuedByOwner ? ownerId : spec.counterparty.id,
      debtorId: issuedByOwner ? spec.counterparty.id : ownerId,
      allocationNumber,
      description: say(spec.line),
      imageUrl: image,
      fileUrl: image,
    });
  };

  const upTo = (date: string): boolean => date <= DEMO_AS_OF;
  const vatOf = (net: number): number => round2(net * DEMO_VAT_RATE);

  // -- customers ------------------------------------------------------------------------------

  let invoiceSerial = 1040;
  let receiptSerial = 5210;

  /** An invoice the company issues, the payment that settles it and the receipt for the payment. */
  const customerInvoice = (spec: {
    key: string;
    customer: string;
    invoiceDate: string;
    payDate: string;
    net: number;
    currency?: DemoCurrency;
    description: Text;
    line: Text;
  }): void => {
    if (!upTo(spec.invoiceDate)) {
      return;
    }
    const customer = business(spec.customer);
    const currency = spec.currency ?? 'ILS';
    const vat = currency === 'ILS' ? vatOf(spec.net) : 0;
    const total = round2(spec.net + vat);
    const paid = upTo(spec.payDate);
    const chargeId = addCharge(spec.key, {
      description: spec.description,
      tags: ['income'],
      attention: paid ? undefined : 'An open invoice: the customer has not paid yet.',
    });
    addDocument(chargeId, `${spec.key}:invoice`, {
      type: 'INVOICE',
      serialNumber: String(invoiceSerial++),
      date: spec.invoiceDate,
      issuer: 'owner',
      counterparty: customer,
      net: spec.net,
      vat,
      currency,
      line: spec.line,
    });
    if (!paid) {
      return;
    }
    addTransaction(chargeId, `${spec.key}:payment`, {
      account: 'bank',
      businessId: customer.id,
      amount: total,
      currency,
      date: spec.payDate,
      description: text(
        `Incoming transfer ${customer.name.toUpperCase()}`,
        `העברה נכנסת ${customer.name}`,
      ),
    });
    addDocument(chargeId, `${spec.key}:receipt`, {
      type: 'RECEIPT',
      serialNumber: String(receiptSerial++),
      date: spec.payDate,
      issuer: 'owner',
      counterparty: customer,
      net: total,
      vat: null,
      currency,
      line: spec.line,
    });
  };

  // -- suppliers ------------------------------------------------------------------------------

  /**
   * A supplier's invoice and the payment for it. A supplier abroad invoices in its own currency
   * and the card pays in shekels at the day's rate, so the charge is marked as one whose invoice
   * and payment differ in currency; when the two fall on different days the ledger books the
   * difference between the rates.
   */
  const supplierInvoice = (spec: {
    key: string;
    supplier: string;
    invoiceDate: string;
    payDate: string;
    account: 'bank' | 'card';
    net: number;
    currency?: DemoCurrency;
    documentType?: 'INVOICE' | 'INVOICE_RECEIPT';
    serialNumber: string;
    description: Text;
    line: Text;
    tag: TagKey;
    bankText: Text;
    /** What the payment was, when it is not the invoice's total: a deliberate mismatch. */
    paidAmount?: number;
    attention?: string;
  }): void => {
    if (!upTo(spec.invoiceDate)) {
      return;
    }
    const supplier = business(spec.supplier);
    const currency = spec.currency ?? 'ILS';
    const vat = currency === 'ILS' && !supplier.optionalVat ? vatOf(spec.net) : 0;
    const total = round2(spec.net + vat);
    const paid = upTo(spec.payDate);
    const chargeId = addCharge(spec.key, {
      description: spec.description,
      tags: [spec.tag],
      invoicePaymentCurrencyDiff: currency !== 'ILS',
      attention:
        spec.attention ??
        (paid ? undefined : 'A bill that is not paid yet: no transaction to match it to.'),
    });
    addDocument(chargeId, `${spec.key}:invoice`, {
      type: spec.documentType ?? 'INVOICE',
      serialNumber: spec.serialNumber,
      date: spec.invoiceDate,
      issuer: supplier,
      counterparty: supplier,
      net: spec.net,
      vat,
      currency,
      line: spec.line,
    });
    if (!paid) {
      return;
    }
    addTransaction(chargeId, `${spec.key}:payment`, {
      account: spec.account,
      businessId: supplier.id,
      amount: -(spec.paidAmount ?? round2(total * rateOf(currency, spec.payDate))),
      date: spec.payDate,
      description: spec.bankText,
    });
  };

  const cardText = (name: string): Text => text(name.toUpperCase(), name);

  for (let month = 1; month <= 12; month++) {
    const label = monthLabel(DEMO_YEAR, month);
    const on = (day: number) => isoDate(DEMO_YEAR, month, day);
    const nextMonthOn = (day: number) => isoDate(DEMO_YEAR, month + 1, day);
    const m = String(month).padStart(2, '0');

    // Customers, invoiced on the 1st for the month ahead.
    customerInvoice({
      key: `galil:${m}`,
      customer: 'galil',
      invoiceDate: on(1),
      payDate: bankDay(on(10)),
      net: 48_000,
      description: text(`Monthly retainer, ${label.en}`, `ריטיינר חודשי, ${label.he}`),
      line: text(`Dispatch platform development, ${label.en}`, `פיתוח פלטפורמת שיבוץ, ${label.he}`),
    });
    customerInvoice({
      key: `tamar:${m}`,
      customer: 'tamar',
      invoiceDate: on(1),
      payDate: bankDay(nextMonthOn(5)),
      net: 16_500,
      description: text(`Support plan, ${label.en}`, `חבילת תמיכה, ${label.he}`),
      line: text(
        `Booking system support and maintenance, ${label.en}`,
        `תמיכה ותחזוקה למערכת זימון תורים, ${label.he}`,
      ),
    });
    customerInvoice({
      key: `harbor:${m}`,
      customer: 'harbor',
      invoiceDate: on(1),
      payDate: bankDay(nextMonthOn(2 + between(`harbor-pay:${m}`, 0, 4))),
      net: 9800,
      currency: 'USD',
      description: text(
        `Route planner subscription, ${label.en}`,
        `מנוי מתכנן מסלולים, ${label.he}`,
      ),
      line: text(
        `Route planner subscription, ${label.en}`,
        `Route planner subscription, ${label.en}`,
      ),
    });
    customerInvoice({
      key: `altmark:${m}`,
      customer: 'altmark',
      invoiceDate: on(1),
      payDate: bankDay(nextMonthOn(15)),
      net: 6400,
      currency: 'EUR',
      description: text(`Fleet telemetry subscription, ${label.en}`, `מנוי טלמטריה, ${label.he}`),
      line: text(
        `Fleet telemetry subscription, ${label.en}`,
        `Fleet telemetry subscription, ${label.en}`,
      ),
    });

    // Rent, by standing order on the 1st.
    supplierInvoice({
      key: `rent:${m}`,
      supplier: 'alon',
      invoiceDate: on(1),
      payDate: bankDay(on(1)),
      account: 'bank',
      net: 9200,
      serialNumber: String(70_310 + month * 12),
      description: text(`Office rent, ${label.en}`, `שכירות משרד, ${label.he}`),
      line: text(`Office rent and management fee, ${label.en}`, `שכירות ודמי ניהול, ${label.he}`),
      tag: 'rent',
      bankText: text('Standing order ALON TOWERS MGMT', 'הוראת קבע מגדלי אלון ניהול'),
    });

    // The accountants invoice at the end of the month and are paid on the 10th.
    supplierInvoice({
      key: `accounting:${m}`,
      supplier: 'barkai',
      invoiceDate: lastDayOfMonth(DEMO_YEAR, month),
      payDate: bankDay(nextMonthOn(10)),
      account: 'bank',
      net: 2400,
      serialNumber: String(4480 + month * 9),
      description: text(`Bookkeeping review, ${label.en}`, `ביקורת הנהלת חשבונות, ${label.he}`),
      line: text(`Monthly accounting services, ${label.en}`, `שירותי חשבונאות, ${label.he}`),
      tag: 'professional',
      bankText: text('Transfer to BARKAI ACCOUNTING', 'העברה לברקאי שירותי חשבונאות'),
    });

    // Office supplies, by direct debit on the day of the invoice. November's is the charge the
    // landing page draws: 400 and 72 of VAT, tax invoice 2291.
    const suppliesDate = bankDay(on(12));
    supplierInvoice({
      key: `office-supplies:${m}`,
      supplier: 'shaked',
      invoiceDate: suppliesDate,
      payDate: suppliesDate,
      account: 'bank',
      net: month === 11 ? 400 : 250 + between(`supplies:${m}`, 0, 14) * 25,
      serialNumber: String(2291 - (11 - month) * 41),
      description: text(`Office supplies, ${label.en}`, `ציוד משרדי, ${label.he}`),
      line: text('Paper, toner and stationery', 'נייר, טונר וכלי כתיבה'),
      tag: 'office',
      bankText: text('Direct debit SHAKED OFFICE SUPPLIES', 'הרשאה לחיוב שקד ציוד משרדי'),
    });

    // Internet and phones, on the card. December's was charged more than it was invoiced for.
    supplierInvoice({
      key: `telecom:${m}`,
      supplier: 'netiv',
      invoiceDate: on(5),
      payDate: on(5),
      account: 'card',
      net: 289,
      documentType: 'INVOICE_RECEIPT',
      serialNumber: String(918_200 + month * 131),
      description: text(`Internet and phones, ${label.en}`, `אינטרנט וטלפונים, ${label.he}`),
      line: text('Fibre line and four mobile plans', 'קו סיבים וארבעה מנויי סלולר'),
      tag: 'communications',
      bankText: cardText(business('netiv').name),
      ...(month === 12
        ? {
            paidAmount: 359,
            attention:
              'The card was charged 359.00 and the invoice says 341.02: the ledger does not balance.',
          }
        : {}),
    });

    // Coffee for the office, on the card.
    const coffeeDate = on(14 + between(`coffee-day:${m}`, 0, 5));
    if (month < 12) {
      supplierInvoice({
        key: `coffee:${m}`,
        supplier: 'hadas',
        invoiceDate: coffeeDate,
        payDate: coffeeDate,
        account: 'card',
        net: 150 + between(`coffee:${m}`, 0, 9) * 10,
        documentType: 'INVOICE_RECEIPT',
        serialNumber: String(30_500 + month * 77),
        description: text(`Coffee for the office, ${label.en}`, `קפה למשרד, ${label.he}`),
        line: text('Coffee beans, 4 kg', 'פולי קפה, 4 ק״ג'),
        tag: 'office',
        bankText: cardText(business('hadas').name),
      });
    }

    // Electricity, every second month, by direct debit two weeks after the bill.
    if (month % 2 === 0) {
      supplierInvoice({
        key: `electricity:${m}`,
        supplier: 'merkaz',
        invoiceDate: on(8),
        payDate: bankDay(on(22)),
        account: 'bank',
        net: 620 + between(`electricity:${m}`, 0, 12) * 20,
        serialNumber: String(55_100_300 + month * 4117),
        description: text(
          `Electricity, two months to ${label.en}`,
          `חשמל, דו־חודשי עד ${label.he}`,
        ),
        line: text('Electricity, office meter', 'חשמל, מונה המשרד'),
        tag: 'office',
        bankText: text('Direct debit MERKAZ ENERGY', 'הרשאה לחיוב מרכז אנרגיה'),
      });
    }

    // Suppliers abroad, on the card. The hosting bill is paid the day after it is issued, so its
    // charge books an exchange-rate difference; the others are paid on the day.
    supplierInvoice({
      key: `hosting:${m}`,
      supplier: 'cumulus',
      invoiceDate: on(3),
      payDate: on(4),
      account: 'card',
      net: 1120 + month * 22 + between(`hosting:${m}`, 0, 40),
      currency: 'USD',
      serialNumber: `CP-${DEMO_YEAR}${m}-${between(`hosting-serial:${m}`, 1000, 9999)}`,
      description: text(`Cloud hosting, ${label.en}`, `אירוח ענן, ${label.he}`),
      line: text('Compute, storage and data transfer', 'Compute, storage and data transfer'),
      tag: 'software',
      bankText: cardText(business('cumulus').name),
    });
    supplierInvoice({
      key: `code-hosting:${m}`,
      supplier: 'forgeline',
      invoiceDate: on(18),
      payDate: on(18),
      account: 'card',
      net: 168,
      currency: 'USD',
      serialNumber: `FL-${between(`forgeline-serial:${m}`, 100_000, 999_999)}`,
      description: text(`Code hosting and CI, ${label.en}`, `אחסון קוד ו-CI, ${label.he}`),
      line: text('Team plan, 4 seats', 'Team plan, 4 seats'),
      tag: 'software',
      bankText: cardText(business('forgeline').name),
    });
    supplierInvoice({
      key: `mail:${m}`,
      supplier: 'mailwise',
      invoiceDate: on(1),
      payDate: on(1),
      account: 'card',
      net: 96,
      currency: 'USD',
      serialNumber: `MW-${between(`mailwise-serial:${m}`, 10_000, 99_999)}`,
      description: text(`Email and calendar, ${label.en}`, `דואר ויומן, ${label.he}`),
      line: text('Business mail, 6 mailboxes', 'Business mail, 6 mailboxes'),
      tag: 'software',
      bankText: cardText(business('mailwise').name),
    });
    supplierInvoice({
      key: `design-tools:${m}`,
      supplier: 'pixelgrove',
      invoiceDate: on(22),
      payDate: on(22),
      account: 'card',
      net: 54,
      currency: 'EUR',
      serialNumber: `PG${between(`pixelgrove-serial:${m}`, 1_000_000, 9_999_999)}`,
      description: text(`Design tools, ${label.en}`, `כלי עיצוב, ${label.he}`),
      line: text('Design suite, 2 editors', 'Design suite, 2 editors'),
      tag: 'software',
      bankText: cardText(business('pixelgrove').name),
    });
  }

  // Fixed-price projects for a third customer.
  for (const project of [
    { month: 3, day: 12, net: 22_000, name: text('data pipeline audit', 'ביקורת צנרת נתונים') },
    { month: 7, day: 8, net: 27_500, name: text('reporting dashboard', 'לוח מחוונים לדוחות') },
    { month: 10, day: 20, net: 18_000, name: text('forecasting model', 'מודל חיזוי') },
  ]) {
    const invoiceDate = isoDate(DEMO_YEAR, project.month, project.day);
    customerInvoice({
      key: `mishor:${project.month}`,
      customer: 'mishor',
      invoiceDate,
      payDate: bankDay(addDays(invoiceDate, 30)),
      net: project.net,
      description: text(`Project: ${project.name.en}`, `פרויקט: ${project.name.he}`),
      line: text(
        `Fixed-price project: ${project.name.en}`,
        `פרויקט במחיר קבוע: ${project.name.he}`,
      ),
    });
  }

  // One-off suppliers.
  supplierInvoice({
    key: 'insurance:01',
    supplier: 'sela',
    invoiceDate: isoDate(DEMO_YEAR, 1, 6),
    payDate: isoDate(DEMO_YEAR, 1, 6),
    account: 'bank',
    net: 4800,
    documentType: 'INVOICE_RECEIPT',
    serialNumber: '60417',
    description: text('Professional liability insurance, 2026', 'ביטוח אחריות מקצועית, 2026'),
    line: text(
      'Professional liability policy, annual premium',
      'פוליסת אחריות מקצועית, פרמיה שנתית',
    ),
    tag: 'insurance',
    bankText: text('Transfer to SELA INSURANCE AGENCY', 'העברה לסלע סוכנות לביטוח'),
  });
  for (const matter of [
    { month: 2, day: 17, net: 3500, name: text('customer agreement review', 'בדיקת הסכם לקוח') },
    { month: 8, day: 4, net: 5200, name: text('employment agreements', 'הסכמי העסקה') },
  ]) {
    const invoiceDate = isoDate(DEMO_YEAR, matter.month, matter.day);
    supplierInvoice({
      key: `legal:${matter.month}`,
      supplier: 'dror',
      invoiceDate,
      payDate: bankDay(addDays(invoiceDate, 14)),
      account: 'bank',
      net: matter.net,
      serialNumber: String(8800 + matter.month * 53),
      description: text(`Legal: ${matter.name.en}`, `ייעוץ משפטי: ${matter.name.he}`),
      line: text(`Legal services: ${matter.name.en}`, `שירותים משפטיים: ${matter.name.he}`),
      tag: 'professional',
      bankText: text('Transfer to DROR NAVON LAW', 'העברה לדרור נבון עורכי דין'),
    });
  }
  supplierInvoice({
    key: 'conference:05',
    supplier: 'devsummit',
    invoiceDate: isoDate(DEMO_YEAR, 5, 11),
    payDate: isoDate(DEMO_YEAR, 5, 12),
    account: 'card',
    net: 690,
    currency: 'EUR',
    serialNumber: 'BDS-26-0418',
    description: text('Conference ticket, Baltic Dev Summit', 'כרטיס לכנס Baltic Dev Summit'),
    line: text('Conference pass, 2 days', 'Conference pass, 2 days'),
    tag: 'training',
    bankText: cardText(business('devsummit').name),
  });

  // -- the bank's own lines -------------------------------------------------------------------

  const bank = business('bank');
  for (let month = 1; month <= 12; month++) {
    const label = monthLabel(DEMO_YEAR, month);
    const m = String(month).padStart(2, '0');

    // Account fees, on the 28th.
    const feeDate = bankDay(isoDate(DEMO_YEAR, month, 28));
    if (upTo(feeDate)) {
      const chargeId = addCharge(`bank-fees:${m}`, {
        description: text(`Bank account fees, ${label.en}`, `עמלות ניהול חשבון, ${label.he}`),
        tags: ['bank'],
        taxCategoryId: generalFeeTaxCategoryId,
      });
      addTransaction(chargeId, `bank-fees:${m}`, {
        account: 'bank',
        businessId: bank.id,
        amount: -36.9,
        date: feeDate,
        description: text('Account management fee', 'עמלת ניהול חשבון'),
        isFee: true,
      });
    }

    // Dollars from the customer abroad are converted to shekels on the 12th; euros every second
    // month on the 20th. The bank gives a little less than the day's official rate.
    const conversions: { currency: DemoCurrency; amount: number; date: string }[] = [
      {
        currency: 'USD',
        amount: month === 1 ? 8000 : 9000,
        date: bankDay(isoDate(DEMO_YEAR, month, 12)),
      },
      ...(month % 2 === 0
        ? [
            {
              currency: 'EUR' as const,
              amount: 12_000,
              date: bankDay(isoDate(DEMO_YEAR, month, 20)),
            },
          ]
        : []),
    ];
    for (const conversion of conversions) {
      if (!upTo(conversion.date)) {
        continue;
      }
      const key = `conversion:${conversion.currency}:${m}`;
      const symbol = conversion.currency === 'USD' ? '$' : '€';
      const figure = conversion.amount.toLocaleString('en-US');
      const chargeId = addCharge(key, {
        description: text(
          `Conversion of ${symbol}${figure} to shekels`,
          `המרת ${symbol}${figure} לשקלים`,
        ),
        tags: ['bank'],
        type: 'CONVERSION',
        taxCategoryId: exchangeRatesTaxCategoryId,
      });
      const received = round2(
        conversion.amount * rateOf(conversion.currency, conversion.date) * 0.996,
      );
      addTransaction(chargeId, `${key}:out`, {
        account: 'bank',
        businessId: bank.id,
        amount: -conversion.amount,
        currency: conversion.currency,
        date: conversion.date,
        description: text('Foreign currency sale', 'מכירת מטבע חוץ'),
      });
      addTransaction(chargeId, `${key}:in`, {
        account: 'bank',
        businessId: bank.id,
        amount: received,
        date: conversion.date,
        description: text('Foreign currency sale, proceeds', 'תמורת מכירת מטבע חוץ'),
      });
    }
  }

  // -- payroll --------------------------------------------------------------------------------

  const payroll = buildDemoPayroll({
    ownerId,
    locale,
    bankAccountId: accountId('bank'),
    pensionFundId: business('pensionFund').id,
    trainingFundId: business('trainingFund').id,
    socialSecurityBusinessId,
    taxDeductionsBusinessId: business('taxDeductions').id,
    upTo,
  });
  // An employee is a business too: the counterparty of the salary transfer.
  for (const employee of payroll.employees) {
    businesses.push({
      key: `employee:${employee.key}`,
      id: employee.id,
      name: employee.name,
      hebrewName: null,
      country: 'ISR',
      vatNumber: null,
      address: null,
      city: null,
      zipCode: null,
      email: employee.email,
      website: null,
      taxCategoryId: null,
      noInvoicesRequired: true,
      optionalVat: false,
      client: null,
      since: employee.startDate,
    });
  }
  for (const month of payroll.months) {
    const label = monthLabel(DEMO_YEAR, month.monthNumber);
    const chargeId = addCharge(month.chargeKey, {
      description: text(`Salaries, ${label.en}`, `משכורות, ${label.he}`),
      tags: ['payroll'],
      type: 'PAYROLL',
    });
    for (const payment of month.payments) {
      addTransaction(chargeId, payment.key, {
        account: 'bank',
        businessId: payment.businessId,
        amount: -payment.amount,
        date: payment.date,
        description: payment.description,
      });
    }
  }

  // -- taxes ----------------------------------------------------------------------------------

  // What the VAT report of a month comes to: each document's VAT is rounded to the shekel, as the
  // report rounds it, sales less purchases.
  const vatDue = (month: number): number => {
    const prefix = `${yearMonth(DEMO_YEAR, month)}-`;
    let due = 0;
    for (const document of documents) {
      if (!document.date?.startsWith(prefix) || !document.vatAmount) {
        continue;
      }
      if (document.type !== 'INVOICE' && document.type !== 'INVOICE_RECEIPT') {
        continue;
      }
      const rounded = Math.round(document.vatAmount);
      due += document.creditorId === ownerId ? rounded : -rounded;
    }
    return due;
  };

  for (let month = 1; month <= 11; month++) {
    const label = monthLabel(DEMO_YEAR, month);
    const m = String(month).padStart(2, '0');
    const payDate = bankDay(isoDate(DEMO_YEAR, month + 1, 15));
    if (!upTo(payDate)) {
      continue;
    }

    // The ledger of a VAT payment reads the month it pays from the description.
    const vatChargeId = addCharge(`vat:${m}`, {
      description: text(`VAT for ${m}/${DEMO_YEAR}`, `מע״מ עבור ${m}/${DEMO_YEAR}`),
      tags: ['taxes'],
    });
    addTransaction(vatChargeId, `vat:${m}`, {
      account: 'bank',
      businessId: vatBusinessId,
      amount: -vatDue(month),
      date: payDate,
      description: text('VAT payment, Tax Authority', 'תשלום מע״מ, רשות המסים'),
    });

    // Advances on the year's income tax stay as a balance with the Tax Authority until the
    // annual return, so the charge is allowed to leave one.
    const advanceChargeId = addCharge(`tax-advance:${m}`, {
      description: text(`Income tax advance, ${label.en}`, `מקדמת מס הכנסה, ${label.he}`),
      tags: ['taxes'],
      unbalanced: [
        {
          businessId: taxBusinessId,
          remark: text(
            'An advance on the annual income tax: settled by the annual return.',
            'מקדמה על חשבון מס שנתי: מתקזזת בדוח השנתי.',
          ),
        },
      ],
    });
    addTransaction(advanceChargeId, `tax-advance:${m}`, {
      account: 'bank',
      businessId: taxBusinessId,
      amount: -(4100 + between(`advance:${m}`, 0, 8) * 50),
      date: payDate,
      description: text('Income tax advances', 'מקדמות מס הכנסה'),
    });
  }

  // -- the card's monthly statement -----------------------------------------------------------

  // Each month's card purchases are paid from the bank account on the 2nd of the month after.
  for (let month = 1; month <= 11; month++) {
    const label = monthLabel(DEMO_YEAR, month);
    const m = String(month).padStart(2, '0');
    const prefix = `${yearMonth(DEMO_YEAR, month)}-`;
    const spent = round2(
      transactions
        .filter(
          transaction =>
            transaction.accountId === accountId('card') &&
            transaction.amount < 0 &&
            transaction.debitDate.startsWith(prefix),
        )
        .reduce((sum, transaction) => sum - transaction.amount, 0),
    );
    const payDate = bankDay(isoDate(DEMO_YEAR, month + 1, 2));
    if (!upTo(payDate) || spent <= 0) {
      continue;
    }
    const chargeId = addCharge(`card-statement:${m}`, {
      description: text(
        `Credit card 4821 statement, ${label.en}`,
        `חיוב כרטיס אשראי 4821, ${label.he}`,
      ),
      tags: ['bank'],
    });
    addTransaction(chargeId, `card-statement:${m}:bank`, {
      account: 'bank',
      businessId: ownerId,
      amount: -spent,
      date: payDate,
      description: text('Credit card 4821 monthly debit', 'חיוב חודשי כרטיס אשראי 4821'),
    });
    addTransaction(chargeId, `card-statement:${m}:card`, {
      account: 'card',
      businessId: ownerId,
      amount: spent,
      date: payDate,
      description: text('Payment received, thank you', 'התקבל תשלום'),
    });
  }

  // -- left for a person to finish ------------------------------------------------------------

  // A card purchase nobody has explained yet: no counterparty, no document, nothing filled in.
  {
    const chargeId = addCharge('attention:unknown-card', {
      description: null,
      tags: [],
      attention: 'A new card purchase: no counterparty, no document, no description.',
    });
    addTransaction(chargeId, 'attention:unknown-card', {
      account: 'card',
      businessId: null,
      amount: -149.9,
      date: isoDate(DEMO_YEAR, 12, 7),
      description: text('WEB PAYMENT 77A1', 'WEB PAYMENT 77A1'),
    });
  }
  // A payment to the lawyers whose invoice has not arrived.
  {
    const chargeId = addCharge('attention:legal-no-invoice', {
      description: text('Legal: trademark filing', 'ייעוץ משפטי: רישום סימן מסחר'),
      tags: ['professional'],
      attention: 'Paid, and the invoice has not arrived: a transaction with no document.',
    });
    addTransaction(chargeId, 'attention:legal-no-invoice', {
      account: 'bank',
      businessId: business('dror').id,
      amount: -4130,
      date: isoDate(DEMO_YEAR, 12, 3),
      description: text('Transfer to DROR NAVON LAW', 'העברה לדרור נבון עורכי דין'),
    });
  }
  // An invoice that arrived by email and waits for the card to be charged.
  supplierInvoice({
    key: 'coffee:12',
    supplier: 'hadas',
    invoiceDate: isoDate(DEMO_YEAR, 12, 9),
    payDate: isoDate(DEMO_YEAR, 12, 28),
    account: 'card',
    net: 210,
    serialNumber: String(30_500 + 12 * 77),
    description: text('Coffee for the office, December 2026', 'קפה למשרד, דצמבר 2026'),
    line: text('Coffee beans, 4 kg', 'פולי קפה, 4 ק״ג'),
    tag: 'office',
    bankText: cardText(business('hadas').name),
    attention: 'An invoice read from email whose payment has not come through yet.',
  });
  // A file somebody uploaded that has not been read yet.
  {
    const chargeId = addCharge('attention:unprocessed', {
      description: null,
      tags: [],
      attention: 'An uploaded file that has not been read: an unprocessed document.',
    });
    const image = documentImageUrl({
      locale,
      title: say(text('Delivery note', 'תעודת משלוח')),
      serialNumber: '0931',
      date: isoDate(DEMO_YEAR, 12, 14),
      issuer: partyOf(business('shaked')),
      recipient: owner,
      line: say(text('Monitor arms, 2 units', 'זרועות למסך, 2 יחידות')),
      currency: 'ILS',
      net: 640,
      vat: vatOf(640),
      total: round2(640 + vatOf(640)),
    });
    documents.push({
      id: demoId('document', 'attention:unprocessed'),
      chargeId,
      type: 'UNPROCESSED',
      serialNumber: null,
      date: null,
      totalAmount: null,
      vatAmount: null,
      currency: null,
      creditorId: null,
      debtorId: null,
      allocationNumber: null,
      description: null,
      imageUrl: image,
      fileUrl: image,
    });
  }

  // -- balances, dates and review status ------------------------------------------------------

  // Each transaction carries the balance of its account and currency after it, as a bank lists it.
  const running = new Map<string, number>();
  for (const account of accounts) {
    for (const [currency, balance] of Object.entries(account.openingBalances)) {
      running.set(`${account.id}:${currency}`, balance);
    }
  }
  const ordered = transactions
    .map((transaction, index) => ({ transaction, index }))
    .sort(
      (a, b) => a.transaction.debitDate.localeCompare(b.transaction.debitDate) || a.index - b.index,
    );
  const withBalances: DemoTransaction[] = ordered.map(({ transaction }) => {
    const slot = `${transaction.accountId}:${transaction.currency}`;
    const balance = round2((running.get(slot) ?? 0) + transaction.amount);
    running.set(slot, balance);
    return { ...transaction, currentBalance: balance };
  });

  // A charge is listed under its earliest date. The accountant has been through everything up to
  // the end of September; what came after waits for review, and unfinished charges are untouched.
  for (const charge of charges) {
    const dates = [
      ...withBalances.filter(t => t.chargeId === charge.id).map(t => t.eventDate),
      ...documents.filter(d => d.chargeId === charge.id && d.date).map(d => d.date!),
    ].sort();
    charge.date = dates[0] ?? isoDate(DEMO_YEAR, 12, 14);
    charge.accountantStatus = charge.attention
      ? 'UNAPPROVED'
      : charge.date < isoDate(DEMO_YEAR, 10, 1)
        ? 'APPROVED'
        : 'PENDING';
  }

  const exchangeRates: DemoExchangeRate[] = [];
  for (let date = isoDate(DEMO_YEAR - 1, 12, 25); date <= DEMO_AS_OF; date = addDays(date, 1)) {
    exchangeRates.push(demoExchangeRate(date));
  }

  return {
    ownerId,
    locale,
    profile: {
      name: say(PROFILE.name),
      hebrewName: PROFILE.name.he,
      vatNumber: inventedNumber(PROFILE.number),
      address: say(PROFILE.address),
      city: say(PROFILE.city),
      zipCode: PROFILE.zipCode,
      email: `office@${PROFILE.domain}`,
      website: `https://${PROFILE.domain}`,
      registrationDate: '2022-03-01',
    },
    coreEntityNames: [
      { id: vatBusinessId, name: say(text('VAT, Tax Authority', 'מע״מ')) },
      { id: taxBusinessId, name: say(text('Income Tax, advances', 'מס הכנסה מקדמות')) },
      { id: socialSecurityBusinessId, name: say(text('National Insurance', 'ביטוח לאומי')) },
      // The server books the VAT on purchases to the category the admin context calls "output",
      // and the VAT on sales to the one it calls "input": the names here say what each holds.
      { id: core('tax_category', 'Output Vat'), name: say(text('Input VAT', 'מע״מ תשומות')) },
      { id: core('tax_category', 'Input Vat'), name: say(text('Output VAT', 'מע״מ עסקאות')) },
      { id: exchangeRatesTaxCategoryId, name: say(text('Exchange rate differences', 'הפרשי שער')) },
      {
        id: core('tax_category', 'Income Exchange Rates'),
        name: say(text('Exchange rate differences, income', 'הפרשי שער, הכנסות')),
      },
      { id: generalFeeTaxCategoryId, name: say(text('Bank fees', 'עמלות בנק')) },
      { id: core('tax_category', 'Tax Expenses'), name: say(text('Income tax', 'מס הכנסה')) },
    ],
    authorityTaxCategories: [
      { businessId: vatBusinessId, taxCategoryId: taxCategoryId('vatSettlement') },
      { businessId: taxBusinessId, taxCategoryId: core('tax_category', 'Tax Expenses') },
    ],
    adminContext: {
      initial_accounter_year: DEMO_YEAR,
      // The bank column the fee transactions are recognised by, whichever bank it names.
      poalim_business_id: bank.id,
      tax_deductions_business_id: business('taxDeductions').id,
      salary_expenses_tax_category_id: taxCategoryId('salaries'),
      social_security_expenses_tax_category_id: taxCategoryId('socialSecurityExpenses'),
      pension_fund_expenses_tax_category_id: taxCategoryId('pensionExpenses'),
      compensation_fund_expenses_tax_category_id: taxCategoryId('severanceExpenses'),
      training_fund_expenses_tax_category_id: taxCategoryId('trainingFundExpenses'),
      zkufot_expenses_tax_category_id: taxCategoryId('imputedExpenses'),
      zkufot_income_tax_category_id: taxCategoryId('imputedIncome'),
    },
    businesses,
    taxCategories,
    tags,
    accounts,
    exchangeRates,
    charges,
    transactions: withBalances,
    documents,
    payroll,
    landmarks: {
      exampleChargeId: demoId('charge', 'office-supplies:11'),
      customerBusinessId: business('galil').id,
      reportMonth: yearMonth(DEMO_YEAR, 11),
    },
  };
}
