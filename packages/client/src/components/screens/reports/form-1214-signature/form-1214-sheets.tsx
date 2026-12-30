import type { ReactElement, ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { cn } from '../../../../lib/utils.js';
import type { Form1214Sheets_report$key } from '../../../../relay/__generated__/Form1214Sheets_report.graphql.js';
import {
  FORM_1214_AMOUNT_PARTS,
  FORM_1214_FOOTNOTES,
  form1214ChoiceText,
  form1214PartLines,
  form1214Text,
  isForm1214LineInYear,
  type Form1214Line,
  type Form1214Part,
} from '../form-1214-report/form-layout.js';
import {
  Blank,
  checkbox,
  FileIdentityLine,
  FORM_BORDER,
  formatFileNumber,
  FormSheet,
  type TransmissionFile,
} from '../tax-form-print-kit/index.js';
import {
  bankAndBranch,
  codeRef,
  codeValue,
  countryRef,
  fieldRef,
  fieldText,
  fieldValue,
  findField,
  FORM_RECORD,
  type FileRecord,
} from './file-values.js';
import {
  BANK_ACCOUNT_CODE,
  BANK_BRANCH_CODE,
  form1214PartA,
  valuesNotOnForm,
  type FormItem,
  type ItemLine,
} from './form-items.js';

const reportFragment = graphql`
  fragment Form1214Sheets_report on Report1214 {
    id
    year
    form6111TurnoverThreshold
    signatories {
      name
      title
    }
    file {
      id
      fileName
      contentHash
      generatedAt
      records {
        recordType
        recordIndex
        fields {
          key
          position
          kind
          label
          value
        }
        codes {
          code
          value
        }
        countries {
          country
          name
          income
        }
      }
    }
  }
`;

type Signatory = { readonly name: string; readonly title: string };
type FileIdentity = Pick<TransmissionFile, 'fileName' | 'contentHash' | 'generatedAt'>;

/** Rows the paper form has; more of them continue on a sheet of their own */
const RELATED_COMPANY_ROWS = 3;
const SHAREHOLDER_ROWS = 4;
const SIGNATORY_ROWS = 2;

const RELATION_TYPES: Record<string, string> = {
  '1': 'חברת אם',
  '2': 'חברת בת',
  '3': 'שותפות',
  '4': 'תאגיד הקשור לקיבוץ',
  '5': 'חברה בשליטה משותפת',
  '6': 'חברה נכדה',
  '7': 'חברה סבתא',
  '8': 'אחר',
};

/**
 * Form 1214 for signature: the three pages of the official form, filled in from the records of the
 * transmission file, then a sheet for what the file carries beyond them (more shareholders than the
 * form has rows for, the foreign income and capital gains appendices). Renders nothing while the
 * report has no file.
 */
export function Form1214Sheets({ data }: { data: Form1214Sheets_report$key }): ReactElement | null {
  const { year, form6111TurnoverThreshold, signatories, file } = useFragment(reportFragment, data);
  const main = file?.records.find(record => record.recordType === FORM_RECORD);
  if (!file || !main) {
    return null;
  }
  const ofType = (type: string) => file.records.filter(record => record.recordType === type);
  const relatedCompanies = ofType('1010');
  const shareholders = ofType('1020');
  const control = ofType('9999');
  const ownPlace = new Set([FORM_RECORD, '1010', '1020', '9999']);
  const appendices = file.records.filter(record => !ownPlace.has(record.recordType));

  const moreCompanies = relatedCompanies.slice(RELATED_COMPANY_ROWS);
  const moreShareholders = shareholders.slice(SHAREHOLDER_ROWS);
  const moreSignatories = signatories.slice(SIGNATORY_ROWS);
  const continues =
    moreCompanies.length > 0 || moreShareholders.length > 0 || moreSignatories.length > 0;

  return (
    <div data-testid="form-1214-sheets" data-print-page="taxform">
      <Page testId="form-1214-page-1" file={file}>
        <PageOneHeader year={year} main={main} />
        <PartA year={year} main={main} threshold={form6111TurnoverThreshold ?? null} />
        <CompanyDetails main={main} />
        <RelatedCompanies records={relatedCompanies.slice(0, RELATED_COMPANY_ROWS)} padded />
        <Shareholders records={shareholders.slice(0, SHAREHOLDER_ROWS)} padded />
        <div className={cn('grid grid-cols-2', FORM_BORDER, 'mt-1')}>
          <DirectorsDeclaration
            signatories={
              signatories.length > 0
                ? signatories.slice(0, SIGNATORY_ROWS)
                : [{ name: '', title: '' }]
            }
          />
          <Preparer main={main} />
        </div>
      </Page>

      <Page testId="form-1214-page-2" file={file} breakBefore>
        <RunningHeader main={main} page={2} />
        <AmountColumns year={year} main={main} />
      </Page>

      <Page testId="form-1214-page-3" file={file} breakBefore>
        <RunningHeader main={main} page={3} />
        <Footnotes />
        <NotOnForm main={main} control={control} year={year} />
        <TransmitterBox year={year} main={main} />
      </Page>

      {continues && (
        <Page testId="form-1214-continuation" file={file} breakBefore>
          <RunningHeader main={main} title="דף המשך" />
          {moreCompanies.length > 0 && <RelatedCompanies records={moreCompanies} />}
          {moreShareholders.length > 0 && <Shareholders records={moreShareholders} />}
          {moreSignatories.length > 0 && (
            <div className={cn('mt-3', FORM_BORDER)}>
              <DirectorsDeclaration signatories={moreSignatories} />
            </div>
          )}
        </Page>
      )}

      {appendices.length > 0 && (
        <Page testId="form-1214-appendices" file={file} breakBefore>
          <RunningHeader main={main} title="נספחים המשודרים בקובץ" />
          <p className="mb-1 text-[9px]">מוצגים השדות שמולאו בקובץ, בסדר שבו הם משודרים.</p>
          {appendices.map(record => (
            <AppendixRecord key={fieldRef(record, '')} record={record} />
          ))}
        </Page>
      )}
    </div>
  );
}

function Page({
  testId,
  file,
  breakBefore,
  children,
}: {
  testId: string;
  file: FileIdentity;
  breakBefore?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <FormSheet testId={testId} breakBefore={breakBefore} className="p-6 text-[9px] leading-[1.2]">
      {children}
      <FileIdentityLine file={file} />
    </FormSheet>
  );
}

/** A value of the file, marked with where in the file it is */
function FieldText({ record, name }: { record: FileRecord; name: string }): ReactElement {
  return <bdi data-file={fieldRef(record, name)}>{fieldText(findField(record, name))}</bdi>;
}

function CodeAmount({ record, code }: { record: FileRecord; code: string }): ReactElement {
  const value = codeValue(record, code);
  return (
    <bdi dir="ltr" className="tabular-nums" data-file={codeRef(record, code)}>
      {value === null ? '' : formatFileNumber(value)}
    </bdi>
  );
}

/** A tick box for one of the values the field may hold */
function OptionBox({
  record,
  name,
  option,
}: {
  record: FileRecord;
  name: string;
  option: string;
}): ReactElement {
  const checked = fieldValue(record, name) === option;
  return (
    <span
      role="img"
      aria-label={checked ? 'מסומן' : 'לא מסומן'}
      className="text-[12px] leading-none"
      data-file-option={fieldRef(record, name)}
      data-option={option}
    >
      {checkbox(checked)}
    </span>
  );
}

function Position({ record, name }: { record: FileRecord; name: string }): ReactElement {
  return (
    <bdi dir="ltr" className="text-[7px] text-gray-600">
      ({findField(record, name)?.position})
    </bdi>
  );
}

/** A box of the form: its caption over the value */
function Cell({
  label,
  className,
  children,
}: {
  label: ReactNode;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={cn('min-h-[7.6mm] px-1 py-0.5', FORM_BORDER, className)}>
      <div className="text-[7.5px] text-gray-700">{label}</div>
      <div className="min-h-3 text-center font-semibold break-words">{children}</div>
    </div>
  );
}

function PartTitle({ letter, children }: { letter?: string; children: ReactNode }): ReactElement {
  return (
    <h3 className="mt-1 mb-0.5 text-[10px] leading-tight font-bold">
      {letter && `${letter}. `}
      {children}
    </h3>
  );
}

function PageOneHeader({ year, main }: { year: number; main: FileRecord }): ReactElement {
  return (
    <header className="mb-1 flex items-start justify-between">
      <div className="w-32 text-[10px] font-bold">
        דוח לחברה
        <br />
        טופס 1214
      </div>
      <div className="text-center">
        <h2 className="text-[14px] font-bold">דין וחשבון על הכנסת החברה בארץ ובחו"ל</h2>
        <p className="text-[12px] font-bold">
          בשנת המס <FieldText record={main} name="taxYear" />
        </p>
        <p>(לרבות "חבר בני אדם" אחר*)</p>
      </div>
      <div className="w-32 text-end text-[8px]">
        דוח שנתי {year}
        <br />
        דף 1 מתוך 3
        <div className={cn('mt-0.5 px-1 py-1 text-center text-gray-600', FORM_BORDER)}>
          חותמת המשרד / תאריך הגשת הדוח
        </div>
      </div>
    </header>
  );
}

function RunningHeader({
  main,
  page,
  title,
}: {
  main: FileRecord;
  page?: number;
  title?: string;
}): ReactElement {
  return (
    <header className="mb-1 flex justify-between border-b border-gray-900 pb-0.5 text-[10px]">
      <span>
        מס' תיק <b dir="ltr">{fieldText(findField(main, 'company.fileNumber'))}</b>
        {' · '}
        <bdi>{fieldText(findField(main, 'company.registeredName'))}</bdi>
      </span>
      <span>
        {page ? `דף ${page} מתוך 3` : title} · 1214 · שנת המס {fieldValue(main, 'taxYear')}
      </span>
    </header>
  );
}

function PartA({
  year,
  main,
  threshold,
}: {
  year: number;
  main: FileRecord;
  threshold: number | null;
}): ReactElement {
  return (
    <section data-testid="part-a">
      <PartTitle letter="א">פרטים על החברה ונספחים שיש לצרף לדוח</PartTitle>
      <div
        className={cn('grid grid-cols-2 divide-x divide-x-reverse divide-gray-900', FORM_BORDER)}
      >
        {form1214PartA(year, threshold).map((items, column) => (
          <div key={column} className="px-1 py-0.5">
            {items.map((item, index) => (
              <Item key={index} item={item} main={main} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Item({ item, main }: { item: FormItem; main: FileRecord }): ReactElement {
  return (
    <div className="flex gap-1 py-px text-[8.5px] leading-[1.15]">
      <span className="w-3.5 shrink-0 font-bold">{item.number && `${item.number}.`}</span>
      <div className="min-w-0 flex-1">
        {item.lines.map((entry, index) => (
          <ItemRow key={index} entry={entry} main={main} />
        ))}
      </div>
    </div>
  );
}

function ItemRow({ entry, main }: { entry: ItemLine; main: FileRecord }): ReactElement {
  const position = <Position record={main} name={entry.key} />;
  switch (entry.type) {
    case 'mark':
      return (
        <div>
          <OptionBox record={main} name={entry.key} option={entry.value ?? '1'} /> {entry.label}{' '}
          {position}
        </div>
      );
    case 'choice':
      return (
        <div>
          {entry.label} {position}{' '}
          {entry.options.map(option => (
            <span key={option.value} className="ms-1.5 whitespace-nowrap">
              <OptionBox record={main} name={entry.key} option={option.value} /> {option.label}
            </span>
          ))}
        </div>
      );
    default:
      return (
        <div>
          {entry.label} {position}{' '}
          <span className="inline-block min-w-16 border-b border-gray-900 px-1 text-center font-semibold">
            <FieldText record={main} name={entry.key} />
          </span>
        </div>
      );
  }
}

function CompanyDetails({ main }: { main: FileRecord }): ReactElement {
  const { bank, branch } = bankAndBranch(codeValue(main, BANK_BRANCH_CODE));
  const phone = (name: 'phone' | 'fax') => (
    <bdi dir="ltr">
      <FieldText record={main} name={`company.${name}.prefix`} />
      {fieldValue(main, `company.${name}.number`) && '-'}
      <FieldText record={main} name={`company.${name}.number`} />
    </bdi>
  );
  return (
    <section data-testid="part-b">
      <PartTitle letter="ב">פרטים על החברה</PartTitle>
      <div className="grid grid-cols-6">
        <Cell label="מספר תיק">
          <FieldText record={main} name="company.fileNumber" />
        </Cell>
        <Cell label="השם הרשום" className="col-span-2">
          <FieldText record={main} name="company.registeredName" />
        </Cell>
        <Cell label="כתובת למשלוח דואר (כולל מיקוד)" className="col-span-3">
          <FieldText record={main} name="company.mailingAddress" />
        </Cell>
        <Cell label="מספר תיק ניכויים">
          <FieldText record={main} name="company.withholdingFileNumber" />
        </Cell>
        <Cell label='מספר עוסק במע"מ' className="col-span-2">
          <FieldText record={main} name="company.vatFileNumber" />
        </Cell>
        <Cell label="כתובת העסק" className="col-span-3">
          <FieldText record={main} name="company.businessAddress" />
        </Cell>
        <Cell label="תיאור העיסוק של החברה" className="col-span-3">
          <FieldText record={main} name="company.occupationDescription" />
        </Cell>
        <Cell label="כתובת בה מוחזקת מערכת החשבונות" className="col-span-3">
          <FieldText record={main} name="company.booksAddress" />
        </Cell>
        <Cell label="כתובת דואר אלקטרוני של מורשה חתימה" className="col-span-3">
          <FieldText record={main} name="company.email" />
        </Cell>
        <Cell label="מספר טלפון נייד של מורשה חתימה" className="col-span-2">
          {phone('phone')}
        </Cell>
        <Cell label="מספר טלפון/פקס">{phone('fax')}</Cell>
        <Cell label="חשבון הבנק של החברה: מספר חשבון (277)" className="col-span-3">
          <bdi dir="ltr" data-file={codeRef(main, BANK_ACCOUNT_CODE)}>
            {codeValue(main, BANK_ACCOUNT_CODE) ?? ''}
          </bdi>
        </Cell>
        <Cell label="סמל סניף (278)" className="col-span-2">
          <bdi dir="ltr" data-testid="bank-branch">
            {branch}
          </bdi>
        </Cell>
        <Cell label="סמל בנק (278)">
          <bdi dir="ltr" data-testid="bank">
            {bank}
          </bdi>
        </Cell>
      </div>
    </section>
  );
}

const TABLE = cn('w-full table-fixed border-collapse text-center', FORM_BORDER);
const TH = cn('px-0.5 py-px text-[7.5px] leading-tight font-normal', FORM_BORDER);
const TD = cn('h-[5.2mm] px-0.5 font-semibold break-words', FORM_BORDER);

/** The rows of a table of the form: the file's records, then empty rows up to the form's count */
function RecordRows({
  records,
  rows,
  columns,
  testId,
}: {
  records: readonly FileRecord[];
  rows: number;
  columns: readonly ((record: FileRecord) => ReactNode)[];
  testId: string;
}): ReactElement {
  const empty = Math.max(0, rows - records.length);
  return (
    <tbody>
      {records.map(record => (
        <tr key={record.recordIndex} data-testid={testId} className="break-inside-avoid">
          {columns.map((cell, index) => (
            <td key={index} className={TD}>
              {cell(record)}
            </td>
          ))}
        </tr>
      ))}
      {Array.from({ length: empty }, (_, row) => (
        <tr key={`empty-${row}`}>
          {columns.map((_cell, index) => (
            <td key={index} className={TD} />
          ))}
        </tr>
      ))}
    </tbody>
  );
}

const field = (name: string) =>
  function RecordField(record: FileRecord): ReactElement {
    return <FieldText record={record} name={name} />;
  };

function RelatedCompanies({
  records,
  padded = false,
}: {
  records: readonly FileRecord[];
  /** Fills up with empty rows to the form's three */
  padded?: boolean;
}): ReactElement {
  return (
    <section data-testid="part-c">
      <PartTitle letter="ג">
        פרטים על חברות קשורות בארץ ובחו"ל{' '}
        <span className="text-[8px] font-normal">
          (חברות קשורות כגון: חברות אם, חברות בת, שותפויות ותאגידים הקשורים לקיבוץ, חברות שיש בהן
          שליטה משותפת, יש לציין סוג הקשר)
        </span>
      </PartTitle>
      <table className={TABLE}>
        <thead>
          <tr>
            <th className={cn(TH, 'w-[8mm]')}>מס'</th>
            <th className={TH}>שם החברה</th>
            <th className={cn(TH, 'w-[34mm]')}>מספר תיק החברה</th>
            <th className={cn(TH, 'w-[34mm]')}>סוג הקשר</th>
            <th className={cn(TH, 'w-[30mm]')}>משרד השומה בו מתנהל תיק החברה</th>
          </tr>
        </thead>
        <RecordRows
          records={records}
          rows={padded ? RELATED_COMPANY_ROWS : 0}
          testId="related-company"
          columns={[
            field('serialNumber'),
            field('companyName'),
            field('companyFileNumber'),
            record => {
              const type = fieldValue(record, 'relationType');
              return (
                <>
                  <FieldText record={record} name="relationType" />
                  {type && RELATION_TYPES[type] && ` - ${RELATION_TYPES[type]}`}
                </>
              );
            },
            field('assessingOfficeCode'),
          ]}
        />
      </table>
    </section>
  );
}

function Shareholders({
  records,
  padded = false,
}: {
  records: readonly FileRecord[];
  /** Fills up with empty rows to the form's four */
  padded?: boolean;
}): ReactElement {
  return (
    <section data-testid="part-d">
      <PartTitle letter="ד">
        פרטים על בעלי מניות וסכומים שהחברה שילמה או זקפה לזכות בעלי המניות{' '}
        <span className="text-[8px] font-normal">
          (לפי סדר יורד של אחוזי ההחזקה במניות המקנות זכות לדיבידנד לתום שנת המס)
          <sup>(1)</sup>
        </span>
      </PartTitle>
      <table className={TABLE}>
        <thead>
          <tr>
            <th rowSpan={2} className={cn(TH, 'w-[7mm]')}>
              מס'
            </th>
            <th rowSpan={2} className={cn(TH, 'w-[21mm]')}>
              מספר זהות/תיק
            </th>
            <th rowSpan={2} className={TH}>
              שם מלא
            </th>
            <th rowSpan={2} className={cn(TH, 'w-[13mm]')}>
              נישום בעל שליטה בחברה (2)
            </th>
            <th colSpan={3} className={cn(TH, 'w-[39mm]')}>
              זכויות באחוזים בהון מניות המקנות
            </th>
            <th rowSpan={2} className={cn(TH, 'w-[12mm]')}>
              נישום בעל מניות מהותי (4)
            </th>
            <th colSpan={3} className={cn(TH, 'w-[57mm]')}>
              סכומים ששולמו לבעלי מניות
            </th>
          </tr>
          <tr>
            <th className={TH}>זכות לדיבידנד (3)</th>
            <th className={TH}>זכות הצבעה</th>
            <th className={TH}>זכויות אחרות</th>
            <th className={TH}>משכורת לחודשים ינואר-ספטמבר</th>
            <th className={TH}>משכורת לחודשים אוקטובר-דצמבר</th>
            <th className={TH}>תשלומים אחרים (5)</th>
          </tr>
        </thead>
        <RecordRows
          records={records}
          rows={padded ? SHAREHOLDER_ROWS : 0}
          testId="shareholder"
          columns={[
            field('serialNumber'),
            field('idNumber'),
            field('fullName'),
            field('isControllingShareholder'),
            field('dividendRightsPercent'),
            field('votingRightsPercent'),
            field('otherRightsPercent'),
            field('isMaterialShareholder'),
            field('salaryMonths1To9'),
            field('salaryMonths10To12'),
            field('otherPayments'),
          ]}
        />
      </table>
      <p className="mt-0.5 columns-2 gap-4 text-[7.5px] leading-tight">
        (1) נא לרשום קודם את בעלי המניות שהם בעלי שליטה.
        <br />
        (2) יש לסמן ✓ לכל בעל מניות שהוא בעל שליטה כמשמעותו בסעיף 32(9) לפקודה
        <br />
        (3) אם החברה ציבורית, נא לרשום גם את אחוז ההחזקה של הציבור
        <br />
        (4) יש לסמן ✓ לכל בעל מניות מהותי כמשמעותו בסעיף 88 לפקודה
        <br />
        (5) תשלומים אחרים: כל תשלום אחר שנדרש כהוצאה בשנת המס וכן הכנסות זקופות
      </p>
    </section>
  );
}

function DirectorsDeclaration({
  signatories,
}: {
  signatories: readonly Signatory[];
}): ReactElement {
  return (
    <section className="px-1.5 pb-1" data-testid="directors-declaration">
      <PartTitle letter="ה">הצהרת מנהלי החברה</PartTitle>
      <p>
        הריני מצהיר/ה שאין לחברה הכנסות נוספות לרבות הכנסות פטורות, מלבד אלו הכלולות בדוח זה וכן כי
        הפרטים והידיעות שנמסרו בדוח זה ובנספחיו הם נכונים מלאים ושלמים. ידוע לי, שאם המסמכים הוגשו
        באופן מקוון, עלי לשמור את המסמכים שצורפו ואת הקבלות המקוריות של התרומות.
      </p>
      {signatories.map(({ name, title }, index) => (
        <div
          key={index}
          className="mt-5 grid break-inside-avoid grid-cols-[1fr_1.6fr_1.4fr] items-end gap-2 text-center"
          data-testid="signatory"
        >
          <SignatureLine label="תאריך" />
          <SignatureLine label={title ? `שם מלא (${title})` : 'שם מלא'}>{name}</SignatureLine>
          <SignatureLine label="חתימה" />
        </div>
      ))}
    </section>
  );
}

/** A line to write on, or one already filled in, with its caption under it */
function SignatureLine({ label, children }: { label: string; children?: ReactNode }): ReactElement {
  return (
    <div>
      {children ? (
        <span className="block border-b border-gray-900 font-semibold">
          <bdi>{children}</bdi>
        </span>
      ) : (
        <Blank className="w-full" />
      )}
      <div className="text-[7.5px]">{label}</div>
    </div>
  );
}

function Preparer({ main }: { main: FileRecord }): ReactElement {
  return (
    <section className="border-s border-gray-900 px-1.5 pb-1" data-testid="preparer">
      <PartTitle>פרטי המסייע/ת במילוי הדוח</PartTitle>
      <div className="grid grid-cols-6">
        <Cell label="שם המשרד המסייע" className="col-span-3">
          <FieldText record={main} name="preparer.officeName" />
        </Cell>
        <Cell label="שם איש קשר במשרד" className="col-span-3">
          <FieldText record={main} name="preparer.contactName" />
        </Cell>
        <Cell label="שם המסייע/ת" className="col-span-2">
          <FieldText record={main} name="preparer.name" />
        </Cell>
        <Cell label="מקצוע" className="col-span-2">
          <FieldText record={main} name="preparer.profession" />
        </Cell>
        <Cell label="מספר עוסק מורשה" className="col-span-2">
          <FieldText record={main} name="preparer.licensedDealerNumber" />
        </Cell>
        <Cell label="כתובת (כולל מיקוד)" className="col-span-4">
          <FieldText record={main} name="preparer.address" />
        </Cell>
        <Cell label="מספר טלפון" className="col-span-2">
          <bdi dir="ltr">
            <FieldText record={main} name="preparer.phone.prefix" />
            {fieldValue(main, 'preparer.phone.number') && '-'}
            <FieldText record={main} name="preparer.phone.number" />
          </bdi>
        </Cell>
      </div>
      <p className="mt-0.5">
        עפ"י סעיף 143 לפקודת מס הכנסה, אני שפרטי מצויינים למעלה, מצהיר/ה בזה כי סייעתי, תמורת תשלום,
        למגיש/ת הדוח בעריכת הדין וחשבון וההצהרה. הנני מודע/ת לאחריות המוטלת עלי בהקשר זה עפ"י סעיף
        224 לפקודת מס הכנסה.
      </p>
      <div className="mt-5 grid grid-cols-2 items-end gap-6 text-center">
        <SignatureLine label="תאריך" />
        <SignatureLine label="חתימה" />
      </div>
    </section>
  );
}

const TRANSMITTER_PART = 'part-transmitter';
/** The parts of the second page's right column; the rest are in its left one, as on the form */
const RIGHT_COLUMN_PARTS = new Set(['ו', 'ז', 'ח', 'ט', 'י', 'יא', 'יב']);

function AmountColumns({ year, main }: { year: number; main: FileRecord }): ReactElement {
  const parts = FORM_1214_AMOUNT_PARTS.filter(part => part.id !== TRANSMITTER_PART);
  const columns = [
    parts.filter(part => RIGHT_COLUMN_PARTS.has(part.letter ?? '')),
    parts.filter(part => !RIGHT_COLUMN_PARTS.has(part.letter ?? '')),
  ];
  return (
    <div className="grid grid-cols-2 items-start gap-2">
      {columns.map((column, index) => (
        <div key={index}>
          {column.map(part => (
            <AmountPart key={part.id} part={part} year={year} main={main} />
          ))}
        </div>
      ))}
    </div>
  );
}

function AmountPart({
  part,
  year,
  main,
}: {
  part: Form1214Part;
  year: number;
  main: FileRecord;
}): ReactElement {
  return (
    <section data-testid={part.id}>
      <h3 className="mt-0.5 text-[9px] leading-tight font-bold">
        {part.letter}. {part.title}
        {part.subtitle && <span className="font-normal"> {part.subtitle}</span>}
      </h3>
      <table className={cn('w-full table-fixed border-collapse', FORM_BORDER)}>
        <colgroup>
          <col />
          <col className="w-[8mm]" />
          <col className="w-[27mm]" />
        </colgroup>
        <tbody>
          {part.groups.map((group, index) => {
            const lines = group.lines.filter(entry => isForm1214LineInYear(entry, year));
            return [
              group.title && lines.length > 0 && (
                <tr key={`title-${index}`}>
                  <td
                    colSpan={3}
                    className={cn(
                      'bg-gray-100 px-1 text-[7.5px] leading-[3mm] font-bold',
                      FORM_BORDER,
                    )}
                  >
                    {form1214Text(group.title, year)}
                  </td>
                </tr>
              ),
              ...lines.map(entry => (
                <AmountRow key={entry.code} entry={entry} year={year} main={main} />
              )),
            ];
          })}
          {part.extra === 'otherTaxableIncome' && (
            <tr>
              <td colSpan={3} className={cn('px-1 text-[7.5px] leading-tight', FORM_BORDER)}>
                הכנסה חייבת אחרת בארץ ובחו"ל שאינה כלולה בסעיף אחר בדוח (לרבות הכנסה אחרת ממפעל
                מאושר/מוטב/מועדף ודיבידנד בשיעור של 4%):
                <div className="flex gap-2 text-[8.5px]">
                  {[
                    ['מקור', 'otherTaxableIncome.source'],
                    ['סכום', 'otherTaxableIncome.amount'],
                    ['שיעור %', 'otherTaxableIncome.ratePercent'],
                  ].map(([label, name]) => (
                    <span key={name} className="flex flex-1 gap-1">
                      {label}
                      <span className="flex-1 border-b border-gray-900 text-center font-semibold">
                        <FieldText record={main} name={name!} />
                      </span>
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

function AmountRow({
  entry,
  year,
  main,
}: {
  entry: Form1214Line;
  year: number;
  main: FileRecord;
}): ReactElement {
  return (
    <tr className="h-[5.2mm]">
      <td className={cn('px-1 text-[8px] leading-[1.05]', FORM_BORDER)}>
        {form1214Text(entry.label, year)}
        {entry.note && ` ${form1214Text(entry.note, year)}`}
        {entry.attachmentsCount && (
          <>
            {' '}
            (מצורפים{' '}
            <b className="inline-block min-w-4 border-b border-gray-900 text-center">
              <FieldText record={main} name={`attachments.${entry.attachmentsCount}`} />
            </b>{' '}
            אישורים)
          </>
        )}
        {entry.footnotes && (
          <sup className="text-[6px]" dir="ltr">
            ({entry.footnotes.join('+')})
          </sup>
        )}
      </td>
      <td className={cn('text-center font-bold', FORM_BORDER)}>{entry.code}</td>
      <td className={cn('px-1 text-start text-[10px] font-semibold', FORM_BORDER)}>
        <LineValue entry={entry} main={main} />
      </td>
    </tr>
  );
}

/** What the file holds for a line: an amount, or one of the values the form lists, as it words it */
function LineValue({ entry, main }: { entry: Form1214Line; main: FileRecord }): ReactElement {
  const value = codeValue(main, entry.code);
  if (entry.kind !== 'choice' || value === null) {
    return <CodeAmount record={main} code={entry.code} />;
  }
  // the form lists the choices; the value itself is what the file has, with its wording beside it
  const wording = form1214ChoiceText(entry, String(value));
  return (
    <>
      <CodeAmount record={main} code={entry.code} />
      {wording !== String(value) && (
        <span className="ms-1 text-[7.5px] font-normal">
          ({wording.replace(`${value} - `, '')})
        </span>
      )}
    </>
  );
}

function Footnotes(): ReactElement {
  return (
    <section className="mb-2">
      <h3 className="text-[10px] font-bold">הערות:</h3>
      <ol className="text-[9px] leading-snug">
        {FORM_1214_FOOTNOTES.map(({ number, text }) => (
          <li key={number} className="flex gap-1">
            <span className="w-4 shrink-0">{number}.</span>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The transmitted values the paper form has no place for, and the counts of the closing record */
function NotOnForm({
  main,
  control,
  year,
}: {
  main: FileRecord;
  control: readonly FileRecord[];
  year: number;
}): ReactElement {
  const { fields, codes } = valuesNotOnForm(main, year);
  return (
    <section className="mb-2 break-inside-avoid" data-testid="not-on-form">
      <h3 className="text-[10px] font-bold">שדות נוספים המשודרים בקובץ ואינם מופיעים בדוח</h3>
      <div className={cn('grid grid-cols-3 gap-x-3 px-1 py-0.5', FORM_BORDER)}>
        {fields.map(({ key, label, position }) => (
          <LabelledValue key={key} label={label} code={position}>
            <FieldText record={main} name={key} />
          </LabelledValue>
        ))}
        {codes.map(code => (
          <LabelledValue key={code} label="שדה" code={code}>
            <CodeAmount record={main} code={code} />
          </LabelledValue>
        ))}
        {control.flatMap(record =>
          record.fields.map(({ key, label, position }) => (
            <LabelledValue key={`9999-${key}`} label={label} code={`9999:${position}`}>
              <FieldText record={record} name={key} />
            </LabelledValue>
          )),
        )}
      </div>
    </section>
  );
}

function LabelledValue({
  label,
  code,
  children,
}: {
  label: string;
  code: string | number;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex break-inside-avoid items-end justify-between gap-1 border-b border-dotted border-gray-400 py-px text-[8px]">
      <span>
        {label}{' '}
        <bdi dir="ltr" className="text-gray-600">
          ({code})
        </bdi>
      </span>
      <b className="min-w-0 text-end break-words">{children}</b>
    </div>
  );
}

function TransmitterBox({ year, main }: { year: number; main: FileRecord }): ReactElement | null {
  const part = FORM_1214_AMOUNT_PARTS.find(({ id }) => id === TRANSMITTER_PART);
  if (!part) {
    return null;
  }
  return (
    <section className="break-inside-avoid" data-testid={TRANSMITTER_PART}>
      <h3 className="text-center text-[11px] font-bold">{part.title}</h3>
      <div className={cn('grid grid-cols-3', FORM_BORDER)}>
        {form1214PartLines(part, year).map(entry => (
          <div key={entry.code} className={cn('px-1 py-0.5', FORM_BORDER)}>
            <div className="flex items-baseline justify-between gap-1">
              <span>
                <b>{entry.code}</b> {form1214Text(entry.label, year)}
              </span>
              <span
                className="min-w-10 border-b border-gray-900 px-1 text-center font-bold"
                data-testid={`transmitter-${entry.code}`}
              >
                <CodeAmount record={main} code={entry.code} />
              </span>
            </div>
            {entry.choices?.some(choice => choice.label !== choice.value) && (
              <div className="text-[7px] leading-tight text-gray-700">
                {entry.choices.map(choice => (
                  <div key={choice.value}>{form1214ChoiceText(entry, choice.value)}</div>
                ))}
              </div>
            )}
            {entry.code === '273' && (
              <div className="mt-0.5 flex gap-1">
                מס' עמדה
                {[0, 1, 2, 3, 4].map(index => (
                  <span
                    key={index}
                    className="min-w-5 border-b border-gray-900 text-center font-bold"
                  >
                    <FieldText record={main} name={`declarations.reportablePositions[${index}]`} />
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function appendixTitle(recordType: string): string {
  switch (recordType) {
    case '1030':
      return 'פרטים על השקעות בחברות מו"פ (טופס 991)';
    case '2000':
      return 'נספח הכנסות חו"ל';
    case '2200':
      return 'נספח הכנסות חו"ל: פירוט לפי מדינות';
    default:
      return 'נספח רווח הון';
  }
}

/** A record of an appendix: its filled fields, codes and countries, with the file's own labels */
function AppendixRecord({ record }: { record: FileRecord }): ReactElement {
  return (
    <section
      className="mb-2"
      data-testid="appendix-record"
      data-record={`${record.recordType}:${record.recordIndex}`}
    >
      <h3 className="break-after-avoid text-[10px] font-bold">
        {appendixTitle(record.recordType)}{' '}
        <span className="font-normal">
          (רשומה {record.recordType}, מס' {record.recordIndex + 1})
        </span>
      </h3>
      <div className={cn('grid grid-cols-3 gap-x-3 px-1 py-0.5', FORM_BORDER)}>
        {record.fields
          .filter(({ value }) => value != null)
          .map(({ key, label, position }) => (
            <LabelledValue key={key} label={label} code={position}>
              <FieldText record={record} name={key} />
            </LabelledValue>
          ))}
        {record.codes.map(({ code }) => (
          <LabelledValue key={code} label="שדה" code={code}>
            <CodeAmount record={record} code={code} />
          </LabelledValue>
        ))}
        {record.countries.map(({ country, name, income }) => (
          <LabelledValue key={country} label={name ?? 'מדינה'} code={country}>
            <bdi dir="ltr" data-file={countryRef(record, country)}>
              {formatFileNumber(income)}
            </bdi>
          </LabelledValue>
        ))}
      </div>
    </section>
  );
}
