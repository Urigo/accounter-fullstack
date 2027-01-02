import type {
  AuthorityBalanceLineInput,
  AuthorityEventInput,
  AuthorityFactInput,
  AuthorityFilingInput,
  AuthorityNoticeInput,
  AuthoritySnapshotRowsInput,
} from '../../gql/schema-types.js';
import type { TimelessDateString } from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';

/** The kinds of file a business has at the authorities, in the order the page shows them. */
export const ACCOUNT_KINDS = [
  'VAT',
  'INCOME_TAX',
  'WITHHOLDING',
  'NATIONAL_INSURANCE',
  'COMPANY_RECORD',
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const isAccountKind = (value: string | null | undefined): value is AccountKind =>
  ACCOUNT_KINDS.includes(value as AccountKind);

/** A label of a value the server names in capitals; the value itself when the page does not know it. */
export const labelOf = (
  labels: Record<string, string>,
  value: string | null | undefined,
): string => (value ? (labels[value] ?? value) : '');

export const KIND_LABELS: Record<string, string> = {
  VAT: t('VAT'),
  INCOME_TAX: t('Income tax'),
  WITHHOLDING: t('Withholding tax'),
  NATIONAL_INSURANCE: t('National Insurance'),
  COMPANY_RECORD: t('Company record'),
};

export const AUTHORITY_LABELS: Record<string, string> = {
  TAX_AUTHORITY: t('Tax Authority'),
  NATIONAL_INSURANCE_INSTITUTE: t('National Insurance Institute'),
  COMPANIES_REGISTRAR: t('Companies Registrar'),
};

/** The authority each kind of file is at, for a file the business has not recorded yet. */
export const AUTHORITY_OF_KIND: Record<AccountKind, string> = {
  VAT: 'TAX_AUTHORITY',
  INCOME_TAX: 'TAX_AUTHORITY',
  WITHHOLDING: 'TAX_AUTHORITY',
  NATIONAL_INSURANCE: 'NATIONAL_INSURANCE_INSTITUTE',
  COMPANY_RECORD: 'COMPANIES_REGISTRAR',
};

export const DIFFERENCE_STATUS_LABELS: Record<string, string> = {
  MATCH: t('Matches'),
  OPEN: t('Open'),
  EXPLAINED: t('Explained'),
  BOOKED: t('Booked'),
  RAISED_WITH_AUTHORITY: t('Raised with the authority'),
  NOT_COMPARED: t('Not compared'),
};

/** The colours of a status: green when the two agree, amber when somebody has to decide. */
export const DIFFERENCE_STATUS_CLASSES: Record<string, string> = {
  MATCH: 'border-green-200 bg-green-50 text-green-800',
  OPEN: 'border-amber-300 bg-amber-50 text-amber-900',
  EXPLAINED: 'border-blue-200 bg-blue-50 text-blue-800',
  BOOKED: 'border-blue-200 bg-blue-50 text-blue-800',
  RAISED_WITH_AUTHORITY: 'border-purple-200 bg-purple-50 text-purple-800',
  NOT_COMPARED: 'border-gray-200 bg-gray-50 text-gray-600',
};

export const RESOLUTION_KINDS = ['EXPLAINED', 'BOOKED', 'RAISED_WITH_AUTHORITY'] as const;
export type ResolutionKind = (typeof RESOLUTION_KINDS)[number];

/** What each decision says, under its name in the dialog. */
export const RESOLUTION_KIND_HINTS: Record<ResolutionKind, string> = {
  EXPLAINED: t('The two are both right, for a reason that will not change.'),
  BOOKED: t('The books were missing it, and a charge now holds it.'),
  RAISED_WITH_AUTHORITY: t('The authority is wrong or unclear, and somebody asked it.'),
};

export const SNAPSHOT_STATUS_LABELS: Record<string, string> = {
  DRAFT: t('Draft'),
  CONFIRMED: t('Confirmed'),
  REPLACED: t('Replaced'),
};

export const SNAPSHOT_STATUS_CLASSES: Record<string, string> = {
  DRAFT: 'border-amber-300 bg-amber-50 text-amber-900',
  CONFIRMED: 'border-green-200 bg-green-50 text-green-800',
  REPLACED: 'border-gray-200 bg-gray-50 text-gray-600',
};

export const CAPTURE_METHOD_LABELS: Record<string, string> = {
  TYPED: t('Typed'),
  DOCUMENT_READING: t('Read from a page'),
  FILE_IMPORT: t('Imported from a file'),
  API: t('Fetched by Accounter'),
};

export const EVENT_MEANING_LABELS: Record<string, string> = {
  CHARGE: t('Charge'),
  CREDIT: t('Credit'),
  PAYMENT: t('Payment'),
  REFUND: t('Refund'),
  OFFSET: t('Offset'),
  FINE: t('Fine'),
  INTEREST: t('Interest'),
  ADJUSTMENT: t('Adjustment'),
  OTHER: t('Other'),
};

export const MATCH_KIND_LABELS: Record<string, string> = {
  BANK: t('Found in the bank'),
  OFFSET: t('Offset against another file'),
  NOT_EXPECTED: t('No bank movement expected'),
  NONE: t('Not found in the bank'),
};

export const PERIOD_FLAG_LABELS: Record<string, string> = {
  NOT_ENDED: t('Not ended yet'),
  NOT_AT_AUTHORITY: t('No report at the authority'),
  NOT_FILED: t('Not filed'),
  FILED_LATE: t('Filed late'),
  AMENDED: t('Amended'),
  SET_BY_AUTHORITY: t('Set by the authority'),
};

export const FILING_VERSION_LABELS: Record<string, string> = {
  ORIGINAL: t('Original'),
  AMENDED: t('Amended'),
  SET_BY_AUTHORITY: t('Set by the authority'),
};

export const FREQUENCY_LABELS: Record<string, string> = {
  MONTHLY: t('Every month'),
  BI_MONTHLY: t('Every two months'),
};

export const EXPORT_REASON_LABELS: Record<string, string> = {
  NEVER_LOADED: t('Never loaded'),
  TOO_OLD: t('Out of date'),
};

export const FORM_LABELS: Record<string, string> = {
  VAT_PERIODIC: t('Periodic VAT report'),
  INCOME_TAX_ADVANCE: t('Income tax advance'),
  ANNUAL_REPORT_1214: t('Annual report (form 1214)'),
  ASSESSMENT: t('Assessment'),
  FINANCIAL_STATEMENTS_6111: t('Form 6111'),
  WITHHOLDING_102: t('Withholding report (form 102)'),
  WITHHOLDING_126: t('Annual wages report (form 126)'),
  WITHHOLDING_856: t('Annual payments report (form 856)'),
  NATIONAL_INSURANCE_102: t('National Insurance report (form 102)'),
};

export const FIGURE_LABELS: Record<string, string> = {
  outputTax: t('Tax on sales'),
  inputTaxEquipment: t('Input tax on equipment'),
  inputTaxOther: t('Other input tax'),
  tax: t('Tax'),
  taxableIncome: t('Taxable income'),
  paymentsOnAccount: t('Payments on account'),
  withholdingCredits: t('Tax withheld at source'),
  interestAndLinkage: t('Interest and linkage'),
  balance: t('Balance'),
  turnover: t('Turnover'),
  ratePercent: t('Rate (%)'),
  incomeTax: t('Income tax withheld'),
  nationalInsuranceEmployee: t("National Insurance, employees' part"),
  nationalInsuranceEmployer: t("National Insurance, employer's part"),
  healthInsurance: t('Health insurance'),
};

// ----- the tabs of a file -----

export const FILE_TABS = [
  'balance',
  'periods',
  'movements',
  'annual',
  'letters',
  'details',
  'snapshots',
] as const;
export type FileTab = (typeof FILE_TABS)[number];

export const FILE_TAB_LABELS: Record<FileTab, string> = {
  balance: t('Balance'),
  periods: t('Periodic reports'),
  movements: t('Movements'),
  annual: t('Annual reports'),
  letters: t('Letters'),
  details: t('Details on record'),
  snapshots: t('Snapshots'),
};

/** The tabs each kind of file has: only what its authority shows about it. */
export const TABS_OF_KIND: Record<AccountKind, readonly FileTab[]> = {
  VAT: ['balance', 'periods', 'movements', 'details', 'snapshots'],
  INCOME_TAX: ['balance', 'periods', 'movements', 'annual', 'letters', 'details', 'snapshots'],
  WITHHOLDING: ['balance', 'periods', 'movements', 'annual', 'letters', 'details', 'snapshots'],
  NATIONAL_INSURANCE: ['balance', 'periods', 'snapshots'],
  COMPANY_RECORD: ['details', 'snapshots'],
};

/** The tab an address asks for, or the first tab of the file when it asks for none it has. */
export function parseFileTab(value: string | null, kind: AccountKind): FileTab {
  const tabs = TABS_OF_KIND[kind];
  return tabs.includes(value as FileTab) ? (value as FileTab) : tabs[0];
}

// ----- the rows of a snapshot, as a person types them -----

export const ROW_TARGETS = ['BALANCE_LINES', 'EVENTS', 'FILINGS', 'NOTICES', 'FACTS'] as const;
export type RowTarget = (typeof ROW_TARGETS)[number];

/** The name each kind of rows has in a snapshot's rows and in the form. */
export const ROWS_FIELD = {
  BALANCE_LINES: 'balanceLines',
  EVENTS: 'events',
  FILINGS: 'filings',
  NOTICES: 'notices',
  FACTS: 'facts',
} as const satisfies Record<RowTarget, string>;
export type RowsField = (typeof ROWS_FIELD)[RowTarget];

export const ROW_TARGET_LABELS: Record<RowTarget, string> = {
  BALANCE_LINES: t('Balance lines'),
  EVENTS: t('Movements'),
  FILINGS: t('Reports'),
  NOTICES: t('Letters'),
  FACTS: t('Details on record'),
};

export type RowColumn = {
  name: string;
  label: string;
  kind: 'text' | 'number' | 'int' | 'date' | 'select' | 'bool' | 'figures';
  /** of a `select`: its values and labels; an empty value is always offered first */
  options?: { value: string; label: string }[];
  required?: boolean;
  /** Tailwind width of the column */
  width?: string;
};

const options = (labels: Record<string, string>): { value: string; label: string }[] =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The columns a person fills for each kind of rows. `forms` are the forms the view can hold. */
export function columnsOf(target: RowTarget, forms: readonly string[] = []): RowColumn[] {
  switch (target) {
    case 'BALANCE_LINES':
      return [
        { name: 'taxYear', label: t('Tax year'), kind: 'int', width: 'w-24' },
        { name: 'topicCode', label: t('Topic code'), kind: 'text', width: 'w-24' },
        { name: 'topicLabel', label: t('Topic'), kind: 'text', width: 'w-40' },
        { name: 'charge', label: t('Charge'), kind: 'number', width: 'w-28' },
        {
          name: 'interestAndLinkage',
          label: t('Interest and linkage'),
          kind: 'number',
          width: 'w-28',
        },
        { name: 'fines', label: t('Fines'), kind: 'number', width: 'w-28' },
        { name: 'reliefs', label: t('Reliefs'), kind: 'number', width: 'w-28' },
        { name: 'payments', label: t('Payments'), kind: 'number', width: 'w-28' },
        { name: 'balance', label: t('Balance'), kind: 'number', required: true, width: 'w-28' },
      ];
    case 'EVENTS':
      return [
        { name: 'valueDate', label: t('Value date'), kind: 'date', width: 'w-36' },
        { name: 'registrationDate', label: t('Registered on'), kind: 'date', width: 'w-36' },
        { name: 'eventCode', label: t('Code'), kind: 'text', width: 'w-20' },
        { name: 'eventLabel', label: t('Description'), kind: 'text', width: 'w-44' },
        {
          name: 'meaning',
          label: t('What it is'),
          kind: 'select',
          options: options(EVENT_MEANING_LABELS),
          width: 'w-32',
        },
        { name: 'period', label: t('Period'), kind: 'text', width: 'w-24' },
        { name: 'taxYear', label: t('Tax year'), kind: 'int', width: 'w-24' },
        { name: 'topicCode', label: t('Topic code'), kind: 'text', width: 'w-24' },
        { name: 'topicLabel', label: t('Topic'), kind: 'text', width: 'w-40' },
        { name: 'amount', label: t('Amount'), kind: 'number', required: true, width: 'w-28' },
        { name: 'reference', label: t('Reference'), kind: 'text', width: 'w-32' },
      ];
    case 'FILINGS':
      return [
        {
          name: 'form',
          label: t('Form'),
          kind: 'select',
          options: forms.map(form => ({ value: form, label: labelOf(FORM_LABELS, form) })),
          required: true,
          width: 'w-44',
        },
        { name: 'periodFrom', label: t('From'), kind: 'date', width: 'w-36' },
        { name: 'periodTo', label: t('To'), kind: 'date', width: 'w-36' },
        { name: 'taxYear', label: t('Tax year'), kind: 'int', width: 'w-24' },
        { name: 'required', label: t('Report expected'), kind: 'bool', width: 'w-28' },
        { name: 'filed', label: t('Filed'), kind: 'bool', width: 'w-24' },
        { name: 'transmittedAt', label: t('Transmitted on'), kind: 'date', width: 'w-36' },
        { name: 'filedAt', label: t('Filed on'), kind: 'date', width: 'w-36' },
        { name: 'daysLate', label: t('Days late'), kind: 'int', width: 'w-24' },
        { name: 'assessmentType', label: t('Kind of assessment'), kind: 'text', width: 'w-36' },
        {
          name: 'version',
          label: t('Version'),
          kind: 'select',
          options: options(FILING_VERSION_LABELS),
          width: 'w-32',
        },
        { name: 'amountDue', label: t('Amount due'), kind: 'number', width: 'w-28' },
        { name: 'figures', label: t('Figures'), kind: 'figures', width: 'w-64' },
        { name: 'reference', label: t('Reference'), kind: 'text', width: 'w-32' },
      ];
    case 'NOTICES':
      return [
        {
          name: 'noticeType',
          label: t('Kind of letter'),
          kind: 'text',
          required: true,
          width: 'w-44',
        },
        { name: 'issuedAt', label: t('Issued on'), kind: 'date', width: 'w-36' },
        { name: 'dueAt', label: t('Due on'), kind: 'date', width: 'w-36' },
        { name: 'period', label: t('Period'), kind: 'text', width: 'w-24' },
        { name: 'taxYear', label: t('Tax year'), kind: 'int', width: 'w-24' },
        { name: 'amount', label: t('Amount'), kind: 'number', width: 'w-28' },
        { name: 'state', label: t('State'), kind: 'text', width: 'w-32' },
        { name: 'reference', label: t('Reference'), kind: 'text', width: 'w-32' },
      ];
    default:
      return [
        { name: 'key', label: t('Detail'), kind: 'text', required: true, width: 'w-56' },
        { name: 'value', label: t('Value'), kind: 'text', required: true, width: 'w-72' },
        { name: 'validFrom', label: t('In force from'), kind: 'date', width: 'w-36' },
      ];
  }
}

/** A row as the form holds it: every cell is text, and an empty cell is a value left out. */
export type FormRow = Record<string, string>;

export type SnapshotFormValues = {
  asOfDate: string;
  periodFrom: string;
  periodTo: string;
  printedBalance: string;
  printedOpeningBalance: string;
  note: string;
} & Record<RowsField, FormRow[]>;

export const emptySnapshotValues = (asOfDate = ''): SnapshotFormValues => ({
  asOfDate,
  periodFrom: '',
  periodTo: '',
  printedBalance: '',
  printedOpeningBalance: '',
  note: '',
  balanceLines: [],
  events: [],
  filings: [],
  notices: [],
  facts: [],
});

/** A row with every column empty, for a person to fill. */
export const emptyRow = (columns: readonly RowColumn[]): FormRow =>
  Object.fromEntries(columns.map(column => [column.name, '']));

/** `outputTax=1700, inputTaxOther=700` as the figures of a report, and back. */
export function parseFigures(text: string): { name: string; value: number }[] | null {
  const figures: { name: string; value: number }[] = [];
  // A comma inside an amount (1,700) is not the end of a figure: one before a name is.
  for (const part of text.split(/[;\n]|,(?=\s*[A-Za-z])/)) {
    if (!part.trim()) continue;
    const match = /^\s*([A-Za-z][A-Za-z0-9]*)\s*[=:]\s*(-?[\d,]*\.?\d+)\s*$/.exec(part);
    if (!match) return null;
    const value = Number(match[2]!.replaceAll(',', ''));
    if (!Number.isFinite(value)) return null;
    figures.push({ name: match[1]!, value });
  }
  return figures;
}

export const formatFigures = (figures: readonly { name: string; value: number }[]): string =>
  figures.map(({ name, value }) => `${name}=${value}`).join(', ');

/** The number a cell holds: thousands separators are dropped; null when it is not a number. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replaceAll(',', '').replaceAll('₪', '').trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

type StoredRows = {
  readonly [Field in RowsField]: readonly Record<string, unknown>[];
};

const cellText = (value: unknown): string => {
  if (value == null) return '';
  if (Array.isArray(value)) return formatFigures(value as { name: string; value: number }[]);
  return String(value);
};

/** The rows of a stored snapshot as the form holds them. */
export function rowsToForm(
  rows: StoredRows,
  targets: readonly string[],
  forms: readonly string[],
): Record<RowsField, FormRow[]> {
  const values = emptySnapshotValues();
  for (const target of ROW_TARGETS) {
    if (!targets.includes(target)) continue;
    const columns = columnsOf(target, forms);
    values[ROWS_FIELD[target]] = rows[ROWS_FIELD[target]].map(row =>
      Object.fromEntries(columns.map(column => [column.name, cellText(row[column.name])])),
    );
  }
  const { balanceLines, events, filings, notices, facts } = values;
  return { balanceLines, events, filings, notices, facts };
}

export type RowProblem = { target: RowTarget; row: number; column: string; message: string };

/** One row of the form as the server takes it, or what is wrong with one of its cells. */
function rowToInput(
  target: RowTarget,
  row: FormRow,
  index: number,
  columns: readonly RowColumn[],
  problems: RowProblem[],
): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const column of columns) {
    const text = (row[column.name] ?? '').trim();
    const problem = (message: string): void => {
      problems.push({ target, row: index, column: column.label, message });
    };
    if (!text) {
      if (column.required) problem(t('This cell needs a value'));
      continue;
    }
    switch (column.kind) {
      case 'number':
      case 'int': {
        const value = parseAmount(text);
        if (value == null || (column.kind === 'int' && !Number.isInteger(value))) {
          problem(t('This is not a number'));
        } else {
          input[column.name] = value;
        }
        break;
      }
      case 'date':
        if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
          input[column.name] = text;
        } else {
          problem(t('This is not a date'));
        }
        break;
      case 'bool':
        input[column.name] = text === 'true';
        break;
      case 'figures': {
        const figures = parseFigures(text);
        if (figures) {
          input[column.name] = figures;
        } else {
          problem(t('Write the figures as name=amount, with commas between them'));
        }
        break;
      }
      default:
        input[column.name] = text;
    }
  }
  return input;
}

/** A row nobody typed anything into, which is left out. */
const isBlank = (row: FormRow): boolean => Object.values(row).every(cell => !cell?.trim());

/**
 * What the form holds, as the server takes it: only the kinds of rows the view has, empty rows left
 * out. `problems` lists the cells that cannot be sent as they are.
 */
export function formToRowsInput(
  values: SnapshotFormValues,
  targets: readonly string[],
  forms: readonly string[],
): { input: AuthoritySnapshotRowsInput; problems: RowProblem[] } {
  const problems: RowProblem[] = [];
  const rowsOf = <T>(target: RowTarget): T[] | undefined => {
    if (!targets.includes(target)) return undefined;
    const columns = columnsOf(target, forms);
    return values[ROWS_FIELD[target]]
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => !isBlank(row))
      .map(({ row, index }) => rowToInput(target, row, index, columns, problems) as T);
  };
  const amount = (text: string): number | undefined => parseAmount(text) ?? undefined;
  const date = (text: string): TimelessDateString | undefined =>
    text ? (text as TimelessDateString) : undefined;
  return {
    input: {
      asOfDate: values.asOfDate as TimelessDateString,
      periodFrom: date(values.periodFrom),
      periodTo: date(values.periodTo),
      printedBalance: amount(values.printedBalance),
      printedOpeningBalance: amount(values.printedOpeningBalance),
      note: values.note.trim() || undefined,
      balanceLines: rowsOf<AuthorityBalanceLineInput>('BALANCE_LINES'),
      events: rowsOf<AuthorityEventInput>('EVENTS'),
      filings: rowsOf<AuthorityFilingInput>('FILINGS'),
      notices: rowsOf<AuthorityNoticeInput>('NOTICES'),
      facts: rowsOf<AuthorityFactInput>('FACTS'),
    },
    problems,
  };
}

/** The list of exports that are due, as text to send to whoever has access to the systems. */
export function exportListText(
  requests: readonly {
    kind: string;
    title: string;
    location: string;
    wholeHistory: boolean;
  }[],
): string {
  const lines: string[] = [];
  for (const kind of ACCOUNT_KINDS) {
    const ofKind = requests.filter(request => request.kind === kind);
    if (!ofKind.length) continue;
    lines.push(`${labelOf(KIND_LABELS, kind)}:`);
    for (const request of ofKind) {
      const history = request.wholeHistory ? ` (${t('every year since the file was opened')})` : '';
      lines.push(`- ${request.title}: ${request.location}${history}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}
