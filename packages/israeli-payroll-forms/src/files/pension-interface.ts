import type { Gender, IsoDate, YearMonth } from '../common.js';
import { Validator } from '../validate.js';

/**
 * The uniform employer interface for pension and provident deposits ("ממשק מעסיקים", current report
 * "שוטף", SUG-MIMSHAK 12), XML version 006, under the Capital Market Authority's circular
 * "מבנה אחיד להעברת מידע ונתונים בשוק החיסכון הפנסיוני", Appendix ה'. Element names and order follow
 * `mimshak_maasikim_shotef_xsd_schema_006.xsd`. See the README for sources and open points.
 */
export const PENSION_INTERFACE_VERSION = '006';

/** SUG-MEZAHE codes (identifier types) used by the interface. */
export const PENSION_ID_TYPES = {
  company: 1,
  'public-company': 2,
  id: 3,
  passport: 4,
  'licensed-dealer': 5,
  association: 7,
  cooperative: 8,
  'government-company': 9,
  union: 10,
  partnership: 11,
} as const;
export type PensionIdType = keyof typeof PENSION_ID_TYPES;

/** SUG-HAFRASHA: deposit components. */
export const PENSION_COMPONENT_CODES = {
  severance: 1,
  employee: 2,
  employer: 3,
  'self-employed': 4,
  'disability-employee': 5,
  'disability-employer': 6,
  'other-employee': 7,
  'other-employer': 8,
} as const;
export type PensionComponentKind = keyof typeof PENSION_COMPONENT_CODES;

const PRODUCT_TYPES = { insurance: 1, pension: 2, provident: 3, 'training-fund': 4 } as const;
const PAYMENT_METHODS = {
  'bank-transfer': 1,
  'credit-card': 3,
  voucher: 4,
  'clearing-house': 5,
  'standing-order': 6,
  masav: 7,
  'debit-authorization': 9,
} as const;
const ACTIONS = {
  regular: 1,
  correction: 2,
  'additional-deposit': 3,
  'exempt-payments-correction': 7,
} as const;
const SECTION_14 = {
  'from-start': 1,
  'from-date': 2,
  'not-signed': 3,
  'no-longer': 4,
  unclear: 5,
} as const;
const PAYMENT_TYPES = { regular: 1, 'one-off': 2, differences: 4 } as const;
const SALARY_LAYERS = {
  base: 1,
  recreation: 3,
  overtime: 5,
  'expense-refund': 6,
  other: 7,
} as const;
/** STATUS-OVED-BECHODESH-MASKORET. */
export const PENSION_EMPLOYEE_STATUS = {
  monthly: 1,
  'hourly-or-daily': 2,
  'no-salary': 3,
  seasonal: 4,
  'left-job': 5,
  'unpaid-leave': 8,
  death: 9,
  'moved-to-another-fund': 10,
  'moved-within-group': 11,
  retirement: 12,
  'new-employee': 14,
  'left-with-severance': 17,
  'payment-with-future-leave': 18,
} as const;

export interface PensionContact {
  firstName: string;
  lastName: string;
  /** Landline, digits only. */
  phone: string;
  email: string;
  /** Digits only. */
  mobile?: string;
}

export interface PensionDepositComponent {
  kind: PensionComponentKind;
  ratePercent?: number;
  amount: number;
  /** SACH-TASHLUMIM-PTURIM: exempt payments in the amount. */
  exemptPayments?: number;
  /** MISPAR-MEZAHE-RESHUMA: an upper-case GUID that identifies this record. */
  recordId: string;
  previousRecordId?: string;
}

export interface PensionDepositEmployee {
  idType: 'id' | 'passport';
  id: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate;
  employeeNumber?: string;
  address?: {
    city?: string;
    street?: string;
    houseNumber?: string;
    apartment?: number;
    zipCode?: string;
    poBox?: string;
  };
  email: string;
  /** Digits only. */
  mobile: string;
  gender: Gender;
  employmentStartDate?: IsoDate;
  /**
   * SEIF-ARBA-ESRE-LAOVED: whether section 14 of the Severance Pay Law applies to the employee. A
   * training fund holds no severance pay: 'not-signed'.
   */
  section14: keyof typeof SECTION_14;
  /** When section 14 started ('from-date') or stopped ('no-longer') to apply. Required for these two. */
  section14Date?: IsoDate;
  /** Defaults to the file's salary month. */
  salaryMonth?: YearMonth;
  /** MAHAMAD-HAFKADA-BEKUPA: salaried (default) or self-employed. */
  depositStatus?: 'salaried' | 'self-employed';
  paymentType?: keyof typeof PAYMENT_TYPES;
  salaryLayer?: keyof typeof SALARY_LAYERS;
  /** SACHAR-MEDUVACH: the salary the deposit is based on. */
  salary: number;
  status?: keyof typeof PENSION_EMPLOYEE_STATUS;
  /** Defaults to the first day of the salary month. */
  statusStartDate?: IsoDate;
  jobPercent?: number;
  workDays?: number;
  policyOrAccountNumber?: string;
  /** HAFKADA-ACHRONA: the last deposit for this employee in this fund. */
  lastDeposit?: boolean;
  components: PensionDepositComponent[];
}

/** One transfer to one fund (PirteiHaavaratKsafim with one PirteiKupa). */
export interface PensionDeposit {
  /** KOD-MEZAHE-KUPA-H-P: 30 digits (the fund company's number, the fund's approval code, zeros). */
  fundCode: string;
  productType: keyof typeof PRODUCT_TYPES;
  /** Pension funds only. */
  pensionKind?: 'comprehensive' | 'general';
  action?: keyof typeof ACTIONS;
  paymentMethod: keyof typeof PAYMENT_METHODS;
  valueDate?: IsoDate;
  trustAccountValueDate?: IsoDate;
  transferReference: string;
  /** MISPAR-ZIHUI: an upper-case GUID for this transfer. */
  recordId: string;
  previousRecordId?: string;
  collectingAccount?: {
    kind: 'producer' | 'trust';
    bank?: number;
    branch?: string;
    account?: string;
  };
  fundNameAtEmployer?: string;
  fundNumberAtEmployer?: string;
  employees: PensionDepositEmployee[];
}

export interface PensionDepositFileData {
  salaryMonth: YearMonth;
  /** File creation time, local, `YYYY-MM-DDTHH:MM:SS`. */
  createdAt: string;
  environment: 'test' | 'production';
  /** Daily file sequence, 1–9999. */
  fileSequence: number;
  sender: {
    /** KOD-SHOLECH: the employer itself (default) or a service bureau. */
    kind?: 'employer' | 'service-bureau';
    idType: PensionIdType;
    id: string;
    name: string;
    contact: PensionContact;
  };
  /** KOD-NIMAAN. Defaults to the producer of the first deposit (its company number). */
  recipient?: {
    kind: 'producer' | 'clearing-house' | 'distributor' | 'service-bureau';
    idType: PensionIdType;
    id: string;
    idAtProducer?: string;
  };
  employer: {
    idType: PensionIdType;
    id: string;
    deductionFileNumber: string;
    name: string;
    contact: PensionContact;
    idAtProducer?: string;
    masavCode?: string;
    bank: { bank: number; branch: string; account: string; accountType?: string };
    accountKind?: 'employer' | 'trust';
    /** SUG-MAFKID: employer (default), self-employed, small employer. */
    depositorType?: 'employer' | 'self-employed' | 'small-employer';
  };
  deposits: PensionDeposit[];
}

const GUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

export function validatePensionDepositFile(data: PensionDepositFileData): void {
  const v = new Validator('pension deposit file');
  if (!v.object(data, 'data')) v.done();
  v.yearMonth(data.salaryMonth, 'salaryMonth');
  if (typeof data.createdAt !== 'string' || !DATE_TIME.test(data.createdAt))
    v.add('createdAt', 'must be YYYY-MM-DDTHH:MM:SS');
  v.oneOf(data.environment, 'environment', ['test', 'production']);
  v.integer(data.fileSequence, 'fileSequence', { min: 1, max: 9999 });
  const contact = (c: PensionContact | undefined, path: string) => {
    if (!v.object(c, path)) return;
    v.text(c.firstName, `${path}.firstName`, { max: 20 });
    v.text(c.lastName, `${path}.lastName`, { max: 20 });
    v.digits(c.phone, `${path}.phone`, { min: 9, max: 11 });
    v.text(c.email, `${path}.email`, { max: 50 });
    v.digits(c.mobile, `${path}.mobile`, { min: 10, max: 15 }, { required: false });
  };
  const identity = (idType: unknown, id: unknown, path: string) => {
    v.oneOf(idType, `${path}.idType`, Object.keys(PENSION_ID_TYPES));
    if (idType === 'passport') v.text(id, `${path}.id`, { max: 16 });
    else v.israeliId(id, `${path}.id`);
  };
  if (v.object(data.sender, 'sender')) {
    identity(data.sender.idType, data.sender.id, 'sender');
    v.text(data.sender.name, 'sender.name', { max: 100 });
    contact(data.sender.contact, 'sender.contact');
  }
  if (data.recipient) identity(data.recipient.idType, data.recipient.id, 'recipient');
  if (v.object(data.employer, 'employer')) {
    identity(data.employer.idType, data.employer.id, 'employer');
    v.deductionFile(data.employer.deductionFileNumber, 'employer.deductionFileNumber');
    v.text(data.employer.name, 'employer.name', { max: 100 });
    contact(data.employer.contact, 'employer.contact');
    // The employer contact's mobile is not nillable in the XSD.
    v.digits(data.employer.contact?.mobile, 'employer.contact.mobile', { min: 9, max: 15 });
    if (v.object(data.employer.bank, 'employer.bank')) {
      v.integer(data.employer.bank.bank, 'employer.bank.bank', { min: 1, max: 999 });
      v.digits(data.employer.bank.branch, 'employer.bank.branch', { min: 1, max: 3 });
      v.digits(data.employer.bank.account, 'employer.bank.account', { min: 1, max: 20 });
    }
  }
  if (!Array.isArray(data.deposits) || data.deposits.length === 0) {
    v.add('deposits', 'must list at least one deposit');
  } else {
    for (const [i, deposit] of data.deposits.entries()) {
      const path = `deposits[${i}]`;
      if (typeof deposit.fundCode !== 'string' || !/^\d{30}$/.test(deposit.fundCode))
        v.add(`${path}.fundCode`, 'must be exactly 30 digits');
      v.oneOf(deposit.productType, `${path}.productType`, Object.keys(PRODUCT_TYPES));
      v.oneOf(deposit.paymentMethod, `${path}.paymentMethod`, Object.keys(PAYMENT_METHODS));
      v.oneOf(deposit.action, `${path}.action`, Object.keys(ACTIONS), { required: false });
      v.date(deposit.valueDate, `${path}.valueDate`, { required: false });
      v.text(deposit.transferReference, `${path}.transferReference`, { max: 50 });
      if (typeof deposit.recordId !== 'string' || !GUID.test(deposit.recordId))
        v.add(`${path}.recordId`, 'must be an upper-case GUID');
      if (!Array.isArray(deposit.employees) || deposit.employees.length === 0) {
        v.add(`${path}.employees`, 'must list at least one employee');
        continue;
      }
      for (const [j, employee] of deposit.employees.entries()) {
        const ePath = `${path}.employees[${j}]`;
        if (employee.idType === 'passport') v.text(employee.id, `${ePath}.id`, { max: 16 });
        else v.israeliId(employee.id, `${ePath}.id`);
        v.text(employee.firstName, `${ePath}.firstName`, { max: 20 });
        v.text(employee.lastName, `${ePath}.lastName`, { max: 20 });
        v.date(employee.birthDate, `${ePath}.birthDate`);
        v.text(employee.email, `${ePath}.email`, { max: 50 });
        v.digits(employee.mobile, `${ePath}.mobile`, { min: 9, max: 15 });
        v.oneOf(employee.gender, `${ePath}.gender`, ['male', 'female']);
        v.oneOf(employee.section14, `${ePath}.section14`, Object.keys(SECTION_14));
        v.date(employee.section14Date, `${ePath}.section14Date`, {
          required: employee.section14 === 'from-date' || employee.section14 === 'no-longer',
        });
        v.yearMonth(employee.salaryMonth, `${ePath}.salaryMonth`, { required: false });
        v.amount(employee.salary, `${ePath}.salary`, { required: true });
        v.oneOf(employee.status, `${ePath}.status`, Object.keys(PENSION_EMPLOYEE_STATUS), {
          required: false,
        });
        if (
          employee.jobPercent !== undefined &&
          (employee.jobPercent < 1 || employee.jobPercent > 100)
        ) {
          v.add(`${ePath}.jobPercent`, 'must be from 1 to 100');
        }
        v.integer(employee.workDays, `${ePath}.workDays`, { required: false, max: 31 });
        v.text(employee.policyOrAccountNumber, `${ePath}.policyOrAccountNumber`, {
          required: false,
          max: 20,
        });
        if (!Array.isArray(employee.components) || employee.components.length === 0) {
          v.add(`${ePath}.components`, 'must list at least one deposit component');
          continue;
        }
        const kinds = new Set<string>();
        for (const [k, component] of employee.components.entries()) {
          const cPath = `${ePath}.components[${k}]`;
          v.oneOf(component.kind, `${cPath}.kind`, Object.keys(PENSION_COMPONENT_CODES));
          if (kinds.has(component.kind))
            v.add(`${cPath}.kind`, `${component.kind} appears twice for one salary month`);
          kinds.add(component.kind);
          if (
            deposit.productType !== 'insurance' &&
            [
              'disability-employee',
              'disability-employer',
              'other-employee',
              'other-employer',
            ].includes(component.kind)
          ) {
            v.add(`${cPath}.kind`, `${component.kind} is only for insurance products (קופת ביטוח)`);
          }
          if (
            deposit.productType === 'training-fund' &&
            !['employee', 'employer'].includes(component.kind)
          ) {
            v.add(`${cPath}.kind`, 'a training fund takes only employee and employer components');
          }
          if (
            component.ratePercent !== undefined &&
            (component.ratePercent < 0 || component.ratePercent >= 100)
          ) {
            v.add(`${cPath}.ratePercent`, 'must be from 0 to 99.99');
          }
          v.amount(component.amount, `${cPath}.amount`, { required: true });
          if (typeof component.recordId !== 'string' || !GUID.test(component.recordId)) {
            v.add(`${cPath}.recordId`, 'must be an upper-case GUID');
          }
        }
      }
    }
  }
  v.done();
}

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const decimal = (value: number) => (Math.round(value * 100) / 100).toFixed(2);
const cents = (values: number[]) =>
  Math.round(values.reduce((s, value) => s + Math.round(value * 100), 0)) / 100;

type XmlValue = string | number | null | undefined;
type XmlNode = [tag: string, value: XmlValue | XmlNode[]];

function render(nodes: XmlNode[], depth: number): string {
  const indent = '  '.repeat(depth);
  return nodes
    .map(([tag, value]) => {
      if (Array.isArray(value))
        return `${indent}<${tag}>\n${render(value, depth + 1)}\n${indent}</${tag}>`;
      if (value === null || value === undefined || value === '')
        return `${indent}<${tag} xsi:nil="true" />`;
      return `${indent}<${tag}>${escapeXml(String(value))}</${tag}>`;
    })
    .join('\n');
}

const timestamp = (createdAt: string) => createdAt.replace(/\D/g, '');

/** Sum of all components of one deposit. */
export function pensionDepositTotal(deposit: PensionDeposit): number {
  return cents(
    deposit.employees.flatMap(employee => employee.components.map(component => component.amount)),
  );
}

/**
 * The file name the circular's Appendix ו' requires:
 * `AAA` direction, 12-digit sender ID, `EMPONG`, `000`, version, timestamp, 4-digit sequence, `.DAT`/`.TST`.
 */
export function pensionDepositFileName(data: PensionDepositFileData): string {
  const recipientKind = data.recipient?.kind ?? 'producer';
  const direction =
    data.sender.kind === 'service-bureau'
      ? '006'
      : recipientKind === 'clearing-house'
        ? '003'
        : '205';
  return [
    direction,
    data.sender.id.padStart(12, '0'),
    'EMPONG',
    '000',
    PENSION_INTERFACE_VERSION,
    timestamp(data.createdAt),
    String(data.fileSequence).padStart(4, '0'),
    data.environment === 'production' ? '.DAT' : '.TST',
  ].join('');
}

/** Generates the monthly deposit report (ממשק מעסיקים, current report) as an XML string. */
export function generatePensionDepositFile(data: PensionDepositFileData): string {
  validatePensionDepositFile(data);
  const { sender, employer } = data;
  const firstDayOf = (month: YearMonth) => `${month}-01`;
  const recipient = data.recipient ?? {
    kind: 'producer' as const,
    idType: 'company' as const,
    id: data.deposits[0].fundCode.slice(0, 9),
  };
  const recipientCodes = {
    producer: 1,
    'clearing-house': 2,
    distributor: 3,
    'service-bureau': 6,
  } as const;
  const fileNumber = `${timestamp(data.createdAt)}${sender.id.padStart(9, '0')}${String(data.fileSequence).padStart(4, '0')}`;

  const header: XmlNode[] = [
    ['SUG-MIMSHAK', 12],
    ['MISPAR-GIRSAT-XML', PENSION_INTERFACE_VERSION],
    ['TAARICH-BITZUA', timestamp(data.createdAt)],
    ['KOD-SVIVAT-AVODA', data.environment === 'production' ? 2 : 1],
    ['MISPAR-HAKOVETZ', fileNumber],
    ['MISPAR-SIDURI', data.fileSequence],
    [
      'NetuneiGoremSholech',
      [
        ['KOD-SHOLECH', sender.kind === 'service-bureau' ? 6 : 5],
        ['SUG-MEZAHE-SHOLECH', PENSION_ID_TYPES[sender.idType]],
        ['MISPAR-ZIHUI-SHOLECH', sender.id],
        ['SHEM-GOREM-SHOLECH', sender.name],
        ['SHEM-PRATI-ISH-KESHER-SHOLECH', sender.contact.firstName],
        ['SHEM-MISHPACHA-ISH-KESHER-SHOLECH', sender.contact.lastName],
        ['MISPAR-TELEPHONE-KAVI-ISH-KESHER-SHOLECH', sender.contact.phone],
        ['E-MAIL-ISH-KESHER-SHOLECH', sender.contact.email],
        ['MISPAR-CELLULARI-ISH-KESHER-SHOLECH', sender.contact.mobile],
      ],
    ],
    [
      'NetuneiGoremNimaan',
      [
        ['KOD-NIMAAN', recipientCodes[recipient.kind]],
        ['SUG-MEZAHE-NIMAAN', PENSION_ID_TYPES[recipient.idType]],
        ['MISPAR-ZIHUI-NIMAAN', recipient.id],
        [
          'MISPAR-ZIHUI-ETZEL-YATZRAN-NIMAAN',
          'idAtProducer' in recipient ? recipient.idAtProducer : undefined,
        ],
      ],
    ],
  ];

  let recordCount = 0;
  let memberCount = 0;
  const transfers: XmlNode[] = data.deposits.map(deposit => {
    const total = pensionDepositTotal(deposit);
    const employees: XmlNode[] = deposit.employees.map(employee => {
      memberCount++;
      recordCount += employee.components.length;
      const month = employee.salaryMonth ?? data.salaryMonth;
      const monthTotal = cents(employee.components.map(component => component.amount));
      return [
        'PirteiOved',
        [
          ['SUG-MEZAHE-OVED', employee.idType === 'passport' ? 2 : 1],
          ['MISPAR-MEZAHE', employee.id],
          ['SHEM-PRATI', employee.firstName],
          ['SHEM-MISHPACHA', employee.lastName],
          ['TAARICH-LEIDA', employee.birthDate],
          ['MISPAR-OVED-ETZEL-MAASIK', employee.employeeNumber],
          ['SHEM-YISHUV', employee.address?.city],
          ['SHEM-RECHOV', employee.address?.street],
          ['MISPAR-BAIT', employee.address?.houseNumber],
          ['MISPAR-DIRA', employee.address?.apartment],
          ['MIKUD', employee.address?.zipCode],
          ['TA-DOAR', employee.address?.poBox],
          ['E-MAIL', employee.email],
          ['MISPAR-CELLULARI', employee.mobile],
          ['MIN', employee.gender === 'male' ? 1 : 2],
          ['MOED-TCHILAT-AHASAKAT-OVED', employee.employmentStartDate],
          ['SEIF-ARBA-ESRE-LAOVED', SECTION_14[employee.section14]],
          ['SEIF-ARBA-ESRE-TAHRIH-KNISA-LETOKEF', employee.section14Date],
          [
            'ChodeshMaskoretVestatusOved',
            [
              ['CHODESH-MASKORET', firstDayOf(month)],
              ['MAHAMAD-HAFKADA-BEKUPA', employee.depositStatus === 'self-employed' ? 2 : 1],
              ['SUG-TAKBUL', PAYMENT_TYPES[employee.paymentType ?? 'regular']],
              ['ROVED-SACHAR', SALARY_LAYERS[employee.salaryLayer ?? 'base']],
              ['SACHAR-MEDUVACH', decimal(employee.salary)],
              [
                'STATUS-OVED-BECHODESH-MASKORET',
                PENSION_EMPLOYEE_STATUS[employee.status ?? 'monthly'],
              ],
              ['TAARICH-TCHILAT-STATUS', employee.statusStartDate ?? firstDayOf(month)],
              [
                'CHELKIUT-MISRA',
                employee.jobPercent === undefined ? undefined : decimal(employee.jobPercent),
              ],
              ['YEMEI-AVODA-BECHODESH', employee.workDays],
              ['MISPAR-POLISA-O-HESHBON', employee.policyOrAccountNumber],
              ['HAFKADA-ACHRONA', employee.lastDeposit ? 1 : 2],
              ...employee.components.map((component): XmlNode => [
                'PizulHafrashotOvedBeKupa',
                [
                  ['SUG-HAFRASHA', PENSION_COMPONENT_CODES[component.kind]],
                  [
                    'SHIUR-HAFRASHA',
                    component.ratePercent === undefined
                      ? undefined
                      : decimal(component.ratePercent),
                  ],
                  ['SCHUM-HAFRASHA', decimal(component.amount)],
                  ['SACH-TASHLUMIM-PTURIM', decimal(component.exemptPayments ?? 0)],
                  ['MISPAR-MEZAHE-RESHUMA', component.recordId],
                  ['MISPAR-MEZAHE-RESHUMA-KODEM', component.previousRecordId],
                ],
              ]),
              [
                'SachHafrashaLeKupaBechodeshMaskoretOved',
                [['SACH-HAFRASHA-BECHODESH-MASKORET', decimal(monthTotal)]],
              ],
            ],
          ],
          ['SachHafrashaLeOvedBekupa', [['SACH-HAFRASHA-LEOVED-BEKUPA', decimal(monthTotal)]]],
        ],
      ];
    });
    const collecting = deposit.collectingAccount;
    return [
      'PirteiHaavaratKsafim',
      [
        ['KOD-MEZAHE-KUPA-H-P', deposit.fundCode],
        [
          'SUG-MAFKID',
          { employer: 1, 'self-employed': 2, 'small-employer': 3 }[
            employer.depositorType ?? 'employer'
          ],
        ],
        ['SUG-MEZAHE-MAASIK', PENSION_ID_TYPES[employer.idType]],
        ['MISPAR-ZIHUY-MAASIK', employer.id],
        ['MISPAR-TIK-NIKUIM-MAASIK', employer.deductionFileNumber],
        ['KOD-MEZAHE-MAASIK-ETZEL-YATZRAN', employer.idAtProducer],
        ['KOD-MASAV', employer.masavCode],
        ['SCHUM-HAFKADA-KOLEL', decimal(total)],
        ['SHEM-MAASIK', employer.name],
        ['SHEM-PRATI-ISH-KESHER-MAASIK', employer.contact.firstName],
        ['SHEM-MISHPACHA-ISH-KESHER-MAASIK', employer.contact.lastName],
        ['MISPAR-TELEPHONE-KAVI-ISH-KESHER-MAASIK', employer.contact.phone],
        ['E-MAIL-ISH-KESHER-MAASIK', employer.contact.email],
        ['MISPAR-CELLULARI-ISH-KESHER-MAASIK', employer.contact.mobile],
        ['SUG-PEULA', ACTIONS[deposit.action ?? 'regular']],
        ['KOD-EMTZAI-TASHLUM', PAYMENT_METHODS[deposit.paymentMethod]],
        ['SACH-HAFKADA-KUPA-H-P', decimal(total)],
        ['TAARICH-ERECH-HAFKADA-LEKUPA', deposit.valueDate],
        ['TAARICH-ERECH-HAFKADA-CHESHBON-NEHEMANUT', deposit.trustAccountValueDate],
        ['MISPAR-ASMACHTA-LEAHAVARAT-KSAFIM', deposit.transferReference],
        ['MISPAR-ZIHUI', deposit.recordId],
        ['MISPAR-BANK-MAASIK', employer.bank.bank],
        ['MISPAR-SNIF-MAASIK', employer.bank.branch.padStart(3, '0')],
        ['MISPAR-CHESHBON-MAASIK', employer.bank.account.padStart(20, '0')],
        ['SUG-CHESHBON', employer.bank.accountType],
        ['SUG-CHESHBON-MAASIK', employer.accountKind === 'trust' ? 2 : 1],
        ['SUG-CHESHBON-KOLET-TASHLUM', collecting?.kind === 'trust' ? 2 : 1],
        ['MISPAR-BANK-KOLET', collecting?.bank],
        ['MISPAR-SNIF-KOLET', collecting?.branch?.padStart(3, '0')],
        ['MISPAR-CHESHBON-KOLET', collecting?.account?.padStart(20, '0')],
        ['MISPAR-ZIHUI-KODEM', deposit.previousRecordId],
        ['MISPAR-MISLAKA', undefined],
        ['MISPAR-MISLAKA-KODEM', undefined],
        [
          'PirteiKupa',
          [
            ['SUG-KUPA', PRODUCT_TYPES[deposit.productType]],
            [
              'SUG-KEREN-PENSIA',
              deposit.productType === 'pension'
                ? deposit.pensionKind === 'general'
                  ? 2
                  : 1
                : undefined,
            ],
            ['SHEM-KUPA-ETZEL-MAASIK', deposit.fundNameAtEmployer],
            ['MISPAR-KUPA-ETZEL-MAASIK', deposit.fundNumberAtEmployer],
            ...employees,
            [
              'SachHafrashaLeKupaMaasik',
              [
                ['SACH-HAFRASHA-LEKUPA-BERAMAT-MAASIK', decimal(total)],
                ['SACH-HAFKADA-LEKUPA-BERAMAT-MAASIK', decimal(total)],
                [
                  'MISPAR-AMITIM-BERAMAT-MAASIK',
                  new Set(deposit.employees.map(employee => employee.id)).size,
                ],
              ],
            ],
          ],
        ],
      ],
    ];
  });

  const grandTotal = cents(data.deposits.map(pensionDepositTotal));
  const body: XmlNode[] = [
    ['KoteretKovetz', header],
    [
      'GufHamimshak',
      [
        [
          'YeshutGoremPoneLemislaka',
          [
            ['SUG-PONE', undefined],
            ['SUG-KOD-MEZAHE-PONE', undefined],
            ['MISPAR-MEZAHE-PONE', undefined],
            ['SHEM-GOREM-PONE', undefined],
            ['MISPAR-MEZAHE-METAFEL', undefined],
            ['SHEM-PRATI-PONE-LEMISLAKA', undefined],
            ['SHEM-MISHPACHA-PONE-LEMISLAKA', undefined],
            ['MISPAR-TELEPHONE-KAVI-PONE-LEMISLAKA', undefined],
            ['E-MAIL-PONE-LEMISLAKA', undefined],
            ['MISPAR-CELLULARI', undefined],
            ...transfers,
          ],
        ],
      ],
    ],
    [
      'ReshumatSgira',
      [
        ['MISPAR-KUPOT-YATZRANIM-BAKOVETZ', data.deposits.length],
        ['MISPAR-MAASIKIM', data.deposits.length],
        ['MISPAR-RESHUMOT', recordCount],
        ['MISPAR-AMITIM', memberCount],
        ['SACH-HAFRASHOT-BAKOVETZ', decimal(grandTotal)],
        ['SACH-HAFKADOT-BAKOVETZ', decimal(grandTotal)],
      ],
    ],
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<MimshakMaasikim xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    render(body, 1),
    '</MimshakMaasikim>',
    '',
  ].join('\n');
}
