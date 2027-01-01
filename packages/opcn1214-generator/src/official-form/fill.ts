/** Fills the official form 1214 from a transmission file: the form a person signs. */
import {
  fillForm,
  type FilledForm,
  type FormBox,
  type FormValue,
  type ListedValue,
  type SheetSection,
} from '@accounter/tax-form-pdf';
import {
  read1214Records,
  type FileRecord,
  type FileRecordCode,
  type FileRecordField,
} from '../api/read-records.js';
import { Opcn1214InternalError } from '../errors.js';
import { BANK_BRANCH_CODE, form1214Boxes, type FieldBox, type Form1214Boxes } from './boxes.js';
import { isKind } from './kinds.js';

export interface Signatory1214 {
  name: string;
  title: string;
}

export interface FillOfficial1214Input {
  /** The transmission file, as generated. Every value on the form is read from these bytes */
  file: Uint8Array;
  fileName: string;
  /** A short identifier of the file, printed on every page */
  fileId: string;
  /** The blank official form of the file's tax year */
  template: Uint8Array;
  signatories: readonly Signatory1214[];
  /** When the form is made; it becomes the PDF's date */
  creationDate: Date;
}

export const RELATION_TYPES: Readonly<Record<string, string>> = {
  '1': 'חברת אם',
  '2': 'חברת בת',
  '3': 'שותפות',
  '4': 'תאגיד הקשור לקיבוץ',
  '5': 'חברה בשליטה משותפת',
  '6': 'חברה נכדה',
  '7': 'חברה סבתא',
  '8': 'אחר',
};

const APPENDIX_TITLES: Readonly<Record<string, string>> = {
  '1030': 'פרטים על השקעות בחברות מו"פ (טופס 991)',
  '2000': 'נספח הכנסות חו"ל',
  '2200': 'נספח הכנסות חו"ל: פירוט לפי מדינות',
};

const DECLARATION =
  'הריני מצהיר/ה שאין לחברה הכנסות נוספות לרבות הכנסות פטורות, מלבד אלו הכלולות בדוח זה וכן כי הפרטים והידיעות שנמסרו בדוח זה ובנספחיו הם נכונים מלאים ושלמים. ידוע לי, שאם המסמכים הוגשו באופן מקוון, עלי לשמור את המסמכים שצורפו ואת הקבלות המקוריות של התרומות.';

/**
 * What the file says about itself and not about the company: which other records it has, and what
 * wrote it when. The records are shown, and the footer has the file's name and identifier, so these
 * are not listed again.
 */
const ABOUT_THE_FILE: ReadonlySet<string> = new Set([
  'hasForeignAppendix',
  'declarations.hasCapitalGainsAppendix',
  'meta.softwareName',
  'meta.saveDate',
  'serialNumber',
]);

/** Part א asks for an X in the box; part ד asks for a check mark, written as the letter V */
const TICK = 'X';
const CHECK = 'V';

/** The place of a value in the file: record type, index, then a field, `#code` or `@country` */
export const fieldRef = (record: FileRecord, key: string): string =>
  `${record.recordType}:${record.recordIndex}:${key}`;

/** A number exactly as the file holds it, with thousands separators: never rounded */
function numberText(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 20 });
}

function dateParts(date: string): [day: string, month: string, year: string] {
  const [year = '', month = '', day = ''] = date.split('-');
  return [day, month, year];
}

/** A field in words, for a place that has no boxes to tick */
function fieldText(field: FileRecordField): string {
  const { value, kind, key } = field;
  if (value === null) {
    return '';
  }
  if (isKind.number(kind)) {
    return numberText(Number(value));
  }
  if (key === 'relationType') {
    return RELATION_TYPES[value] ?? value;
  }
  switch (kind) {
    case 'date':
      return dateParts(value).join('/');
    case 'flag':
      return 'כן';
    case 'yesNo':
      return value === '1' ? 'כן' : 'לא';
    default:
      return value;
  }
}

/** Code 033 holds a rate with its decimal point left out: `115` is the form's 11.5% */
function codeText({ code, value }: FileRecordCode): string {
  return code === '033' && value === 115 ? '11.5' : String(value);
}

class Placement {
  readonly values: FormValue[] = [];
  readonly notOnForm: ListedValue[] = [];
  private readonly boxes: Form1214Boxes;

  constructor(boxes: Form1214Boxes) {
    this.boxes = boxes;
  }

  private write(ref: string, label: string, text: string, box: FieldBox): void {
    const { cells, ...place } = box;
    this.values.push({ ref, label, text, box: place, ...(cells ? { cells } : {}) });
  }

  /** A number in cells; one with more digits than the box has cells is written across it */
  private digits(ref: string, label: string, text: string, box: FieldBox): void {
    const fits = box.cells !== undefined && text.length <= box.cells && !text.includes('.');
    this.write(ref, label, text, fits ? box : { ...box, cells: undefined });
  }

  mainField(record: FileRecord, field: FileRecordField): void {
    const { key, value, nameHe } = field;
    if (value === null || key === 'taxYear' || ABOUT_THE_FILE.has(key)) {
      return; // the form prints the year itself; fillOfficial1214 picks the form by it
    }
    const ref = fieldRef(record, key);
    const box = this.boxes.fields[key];
    const ticks = this.boxes.ticks[key];
    const date = this.boxes.dates[key];
    if (key === 'company.withholdingFileNumber' && box && /^9\d{8}$/.test(value)) {
      this.write(ref, nameHe, value.slice(1), box);
    } else if (key === 'company.withholdingFileNumber') {
      this.notOnForm.push({ ref, label: nameHe, text: value });
    } else if (box) {
      this.digits(ref, nameHe, isKind.id(field.kind) ? value : fieldText(field), box);
    } else if (date) {
      const [day, month, year] = dateParts(value);
      this.write(`${ref}:day`, nameHe, day, date.day);
      this.write(`${ref}:month`, nameHe, month, date.month);
      this.write(`${ref}:year`, nameHe, year, date.year);
    } else {
      const ticked = ticks?.find(tick => tick.value === value);
      if (ticked) {
        this.values.push({ ref, label: nameHe, text: TICK, box: ticked.box, size: 8 });
        if (ticked.item) {
          this.values.push({
            ref: `${ref}:item`,
            label: nameHe,
            text: TICK,
            box: ticked.item,
            size: 8,
          });
        }
      } else {
        this.notOnForm.push({ ref, label: nameHe, text: fieldText(field) });
      }
    }
  }

  code(record: FileRecord, entry: FileRecordCode): void {
    const ref = fieldRef(record, `#${entry.code}`);
    const label = `שדה ${entry.code}`;
    const box = this.boxes.codes[entry.code];
    if (entry.code === BANK_BRANCH_CODE) {
      const digits = String(entry.value).padStart(5, '0');
      this.write(`${ref}:bank`, label, digits.slice(0, -3), this.boxes.bank);
      this.write(`${ref}:branch`, label, digits.slice(-3), this.boxes.branch);
    } else if (box) {
      const text = codeText(entry);
      const fits = box.cells === undefined || text.length <= box.cells;
      this.digits(ref, label, fits ? text : numberText(entry.value), box);
    } else {
      this.notOnForm.push({ ref, label, text: numberText(entry.value) });
    }
  }

  /** A row of part ג or ד */
  row(record: FileRecord, row: Readonly<Record<string, FieldBox>>): void {
    for (const field of record.fields) {
      if (field.value === null || ABOUT_THE_FILE.has(field.key)) {
        continue;
      }
      const box = row[field.key];
      if (!box) {
        throw new Opcn1214InternalError(`No box for ${field.key} of record ${record.recordType}`);
      }
      const ref = fieldRef(record, field.key);
      if (field.kind === 'flag' || field.kind === 'yesNo') {
        // the form asks for a mark next to those it is true of, and nothing next to the others
        if (field.value === '1') {
          this.write(ref, field.nameHe, CHECK, box);
        }
      } else {
        this.digits(ref, field.nameHe, isKind.id(field.kind) ? field.value : fieldText(field), box);
      }
    }
  }
}

/** Every value of a record that is not on the form itself */
function listRecord(record: FileRecord, title: string): SheetSection {
  return {
    title,
    values: [
      ...record.fields
        .filter(field => field.value !== null && !ABOUT_THE_FILE.has(field.key))
        .map(field => ({
          ref: fieldRef(record, field.key),
          label: field.nameHe,
          text: fieldText(field),
        })),
      ...record.codes.map(({ code, value }) => ({
        ref: fieldRef(record, `#${code}`),
        label: `שדה ${code}`,
        text: numberText(value),
      })),
      ...record.countries.map(({ country, nameHe, income }) => ({
        ref: fieldRef(record, `@${country}`),
        label: `${nameHe ?? 'מדינה'} (${country})`,
        text: numberText(income),
      })),
    ],
  };
}

function appendixTitle({ recordType, recordIndex }: FileRecord): string {
  const name = APPENDIX_TITLES[recordType] ?? 'נספח רווח הון';
  return `${name} - רשומה ${recordType}, מס' ${recordIndex + 1}`;
}

const signatoryText = ({ name, title }: Signatory1214): string =>
  [name, title].filter(Boolean).join(', ');

/**
 * The official form 1214 of the file's tax year, filled in from the file. Whatever the file holds
 * that the form has no place for follows on sheets of its own. Throws as read1214Records does, and
 * for a tax year without a form (ask `official1214Template` first).
 */
export async function fillOfficial1214(input: FillOfficial1214Input): Promise<FilledForm> {
  const records = read1214Records(input.file);
  const main = records.find(record => record.recordType === '1000');
  const field = (key: string) => main?.fields.find(candidate => candidate.key === key)?.value ?? '';
  const year = Number(field('taxYear'));
  const boxes = form1214Boxes(year);
  if (!main || !boxes) {
    throw new Opcn1214InternalError(`There is no official form 1214 for the tax year ${year}`);
  }

  const placement = new Placement(boxes);
  for (const entry of main.fields) {
    placement.mainField(main, entry);
  }
  for (const entry of main.codes) {
    placement.code(main, entry);
  }
  const fileNumber = field('company.fileNumber');
  placement.values.push(
    ...boxes.pageFileNumbers.map((box: FormBox) => ({
      ref: `page:${box.page}:fileNumber`,
      label: 'מספר תיק',
      text: fileNumber,
      box,
    })),
  );

  const appendices: SheetSection[] = [];
  for (const record of records) {
    switch (record.recordType) {
      case '1000':
      case '9999':
        break;
      case '1010':
      case '1020': {
        const rows =
          record.recordType === '1010' ? boxes.relatedCompanyRows : boxes.shareholderRows;
        const row = rows[record.recordIndex];
        if (row) {
          placement.row(record, row);
        } else {
          const part = record.recordType === '1010' ? 'חלק ג - חברה קשורה' : 'חלק ד - בעל/ת מניות';
          appendices.push(listRecord(record, `${part}, מס' ${record.recordIndex + 1}`));
        }
        break;
      }
      default:
        appendices.push(listRecord(record, appendixTitle(record)));
    }
  }

  const signatories = input.signatories.map(signatoryText).filter(Boolean);
  const [first, ...others] = signatories;
  if (first !== undefined) {
    placement.values.push({
      ref: 'signatory:0',
      label: 'חתימת מנהל/ת החברה',
      text: first,
      box: boxes.signatory,
    });
  }

  return fillForm({
    template: input.template,
    values: placement.values,
    continuation: {
      title: `טופס 1214 לשנת המס ${year}, תיק ${fileNumber} - דף המשך`,
      tooLongTitle: 'המשך מהטופס (מסומן שם "המשך" או בכוכבית)',
      sections: [
        { title: 'נתונים בקובץ שאין להם מקום בטופס', values: placement.notOnForm },
        ...appendices,
      ],
      signatures: {
        title: 'ה. הצהרת מנהלי החברה - המשך',
        declaration: DECLARATION,
        blocks: others.map((name, index) => ({ ref: `signatory:${index + 1}`, name })),
      },
    },
    footer: ['מולא מתוך הקובץ לשידור', input.fileName, '·', 'מזהה הקובץ', input.fileId, '·'],
    title: `1214 ${year} ${fileNumber}`,
    creationDate: input.creationDate,
  });
}
