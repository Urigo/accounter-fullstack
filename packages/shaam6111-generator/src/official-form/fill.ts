/** Fills the official form 6111 from a transmission file: the form a person signs. */
import {
  fillForm,
  type FilledForm,
  type FormBox,
  type FormValue,
  type ListedValue,
} from '@accounter/tax-form-pdf';
import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '../code-names.js';
import { readReportFile, type ReportFileField } from '../parsers/read-report-file.js';
import type { HeaderRecord, ReportEntry } from '../types/index.js';
import {
  form6111Boxes,
  type CompanyDetail,
  type FieldBox,
  type Form6111Boxes,
  type NoYes,
  type PreparerDetail,
} from './boxes.js';

export interface FillOfficial6111Input {
  /** The transmission file, as generated. Every figure on the form is read from these bytes */
  file: Uint8Array;
  fileName: string;
  /** A short identifier of the file, printed on every page */
  fileId: string;
  /** The blank official form of the file's tax year */
  template: Uint8Array;
  /** What the form asks for and the file does not have. An empty one is left for a pen */
  company: Readonly<Partial<Record<CompanyDetail, string>>>;
  preparer: Readonly<Partial<Record<PreparerDetail, string>>>;
  /** When the form is made; it becomes the PDF's date */
  creationDate: Date;
}

const TICK = 'X';

/** What the file says about itself: the form prints its year, and the lines are there to count */
const ABOUT_THE_FILE: ReadonlySet<keyof HeaderRecord> = new Set<keyof HeaderRecord>([
  'taxYear',
  'profitLossEntryCount',
  'taxAdjustmentEntryCount',
  'balanceSheetEntryCount',
]);

/** Fields that belong to a question of no or yes, and how the file says there is none */
const NONE: Readonly<Partial<Record<keyof HeaderRecord, string>>> = {
  softwareRegistrationNumber: '99999999',
  partnershipCount: '999',
  ifrsImplementationYear: '9999',
  ifrsReportingOption: '9',
};

const COMPANY_LABELS: Readonly<Record<CompanyDetail, string>> = {
  registeredName: 'השם הרשום',
  businessAddress: 'הכתובת העיקרית של העסק',
  booksAddress: 'כתובת בה מוחזקת מערכת החשבונות',
};

const PREPARER_LABELS: Readonly<Record<PreparerDetail, string>> = {
  name: 'שם המסייע',
  profession: 'מקצוע המסייע',
  licensedDealerNumber: 'מספר עוסק מורשה של המסייע',
};

/** The sections: their names, and the codes the form asks for in each */
const SECTIONS = {
  profitAndLoss: { name: 'רווח והפסד', codes: PROFIT_LOSS_CODE_NAMES },
  taxAdjustment: { name: 'התאמה למס', codes: TAX_ADJUSTMENT_CODE_NAMES },
  balanceSheet: { name: 'מאזן', codes: BALANCE_SHEET_CODE_NAMES },
} as const;

class Placement {
  readonly values: FormValue[] = [];
  readonly notOnForm: ListedValue[] = [];
  private readonly boxes: Form6111Boxes;
  private readonly header: ReadonlyMap<keyof HeaderRecord, ReportFileField>;

  constructor(boxes: Form6111Boxes, header: readonly ReportFileField[]) {
    this.boxes = boxes;
    this.header = new Map(header.map(field => [field.key, field]));
  }

  /** A header field's value; undefined when the file has none */
  valueOf(key: keyof HeaderRecord): string | undefined {
    const value = this.header.get(key)?.value ?? undefined;
    return value === NONE[key] ? undefined : value;
  }

  /** A text in its box, in cells when it fits them */
  write(ref: string, label: string, text: string, { cells, ...place }: FieldBox): void {
    const inCells = cells !== undefined && text.length <= cells;
    this.values.push({ ref, label, text, box: place, ...(inCells ? { cells } : {}) });
  }

  private tick(ref: string, label: string, place: FormBox): void {
    this.values.push({ ref, label, text: TICK, box: place, size: 8 });
  }

  private noYes(name: string, label: string, { no, yes }: NoYes, isYes: boolean): void {
    this.tick(`question:${name}`, label, isYes ? yes : no);
  }

  /** The questions the form asks with a no and a yes, which the file answers by its details */
  questions(): void {
    const { softwareRegistration, partnership, ifrs, shareAtLine600 } = this.boxes;
    this.noYes(
      'softwareRegistration',
      'חייב ברישום תוכנה',
      softwareRegistration,
      this.valueOf('softwareRegistrationNumber') !== undefined,
    );
    const isPartnership = this.valueOf('isPartnership');
    // a file that leaves the question open leaves it open on the form too
    if (isPartnership !== undefined) {
      this.noYes('partnership', 'דו"ח זה בגין שותפות', partnership, isPartnership === '1');
    }
    this.noYes(
      'ifrs',
      'יישום תקני חשבונאות (IFRS)',
      ifrs,
      this.valueOf('ifrsImplementationYear') !== undefined ||
        this.valueOf('ifrsReportingOption') !== undefined,
    );
    const share = this.valueOf('partnershipProfitShare');
    if (share !== undefined) {
      this.write('line600:partnershipProfitShare', 'חלקי בשותפות', share, shareAtLine600);
    }
  }

  headerField({ key, label }: ReportFileField): void {
    const value = this.valueOf(key);
    if (value === undefined || key === 'isPartnership' || ABOUT_THE_FILE.has(key)) {
      return;
    }
    const ref = `header:${key}`;
    const field = this.boxes.fields[key];
    const ticks = this.boxes.ticks[key];
    if (key === 'withholdingTaxFileNumber' && field && /^9\d{8}$/.test(value)) {
      this.write(ref, label, value.slice(1), field);
    } else if (key !== 'withholdingTaxFileNumber' && field) {
      this.write(ref, label, value, field);
    } else if (ticks?.[value]) {
      // the form asks for the currency only of who reports by the dollar regulations
      const isAsked =
        key !== 'currencyType' || value !== '1' || this.valueOf('reportingMethod') === '9';
      if (isAsked) {
        this.tick(ref, label, ticks[value]);
      }
    } else if (!(ticks && Object.keys(ticks).length === 1 && value === '2')) {
      // an attachment that is not there, or amounts that are not in thousands, tick nothing
      this.notOnForm.push({ ref, label, text: value });
    }
  }

  /** A line of the file, with its amount and sign as the file has them */
  line(section: keyof typeof SECTIONS, { code, amount }: ReportEntry): void {
    const ref = `${section}:${code}`;
    const { name, codes } = SECTIONS[section];
    const label = `${name}, שדה ${code}`;
    // a code of another section has a box, but not for this amount
    const place = Object.hasOwn(codes, code) ? this.boxes.codes.get(code) : undefined;
    if (place && !this.values.some(value => value.ref === ref)) {
      this.write(ref, label, String(amount), place);
    } else {
      this.notOnForm.push({ ref: place ? `${ref}:again` : ref, label, text: String(amount) });
    }
  }
}

/**
 * The official form 6111 of the file's tax year, filled in from the file. A value the form has no
 * place for follows on a sheet of its own, and `continued` names it. Throws a ValidationError for
 * bytes that are not exactly one report, and a plain Error for a tax year without a form (ask
 * `official6111Template` first).
 */
export async function fillOfficial6111(input: FillOfficial6111Input): Promise<FilledForm> {
  const content = readReportFile(input.file);
  const year = Number(content.header.find(({ key }) => key === 'taxYear')?.value);
  const boxes = form6111Boxes(year);
  if (!boxes) {
    throw new Error(`There is no official form 6111 for the tax year ${year}`);
  }

  const placement = new Placement(boxes, content.header);
  for (const field of content.header) {
    placement.headerField(field);
  }
  placement.questions();
  for (const section of ['profitAndLoss', 'taxAdjustment', 'balanceSheet'] as const) {
    for (const entry of content[section]) {
      placement.line(section, entry);
    }
  }

  const fileNumber = placement.valueOf('taxFileNumber') ?? '';
  for (const place of boxes.pageFileNumbers) {
    placement.write(`page:${place.page}:fileNumber`, 'מספר תיק', fileNumber, place);
  }
  for (const key of Object.keys(COMPANY_LABELS) as CompanyDetail[]) {
    const text = input.company[key] ?? '';
    placement.write(`company:${key}`, COMPANY_LABELS[key], text, boxes.company[key]);
  }
  for (const key of Object.keys(PREPARER_LABELS) as PreparerDetail[]) {
    const text = input.preparer[key] ?? '';
    placement.write(`preparer:${key}`, PREPARER_LABELS[key], text, boxes.preparer[key]);
  }
  for (const place of boxes.taxpayerNames) {
    const ref = `page:${place.page}:taxpayer`;
    placement.write(ref, 'שם הנישום', input.company.registeredName ?? '', place);
  }
  for (const place of boxes.preparerNames) {
    const ref = `page:${place.page}:preparer`;
    placement.write(ref, PREPARER_LABELS.name, input.preparer.name ?? '', place);
  }

  return fillForm({
    template: input.template,
    values: placement.values,
    continuation: {
      title: `טופס 6111 לשנת המס ${year}, תיק ${fileNumber} - דף המשך`,
      tooLongTitle: 'המשך מהטופס (מסומן שם "המשך" או בכוכבית)',
      sections: [{ title: 'נתונים בקובץ שאין להם מקום בטופס', values: placement.notOnForm }],
    },
    footer: ['מולא מתוך הקובץ לשידור', input.fileName, '·', 'מזהה הקובץ', input.fileId, '·'],
    title: `6111 ${year} ${fileNumber}`,
    creationDate: input.creationDate,
  });
}
