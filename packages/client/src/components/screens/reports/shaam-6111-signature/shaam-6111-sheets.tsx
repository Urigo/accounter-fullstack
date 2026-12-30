import type { ReactElement, ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { cn } from '../../../../lib/utils.js';
import type {
  Shaam6111Sheets_report$data,
  Shaam6111Sheets_report$key,
} from '../../../../relay/__generated__/Shaam6111Sheets_report.graphql.js';
import {
  BALANCE_SHEET_LAYOUT,
  isFormHeading,
  isFormTotal,
  layoutLines,
  PROFIT_AND_LOSS_LAYOUT,
  TAX_ADJUSTMENT_LAYOUT,
  type FormBlock,
  type FormLine,
} from '../shaam-6111-report/form-layout.js';
import {
  checkbox,
  FileIdentityLine,
  FORM_BORDER,
  formatFileNumber,
  FormSheet,
  SignatureLine,
} from '../tax-form-print-kit/index.js';
import { FORM_6111_PAGES, type FilePart, type FormPage } from './form-pages.js';

const reportFragment = graphql`
  fragment Shaam6111Sheets_report on Shaam6111Report {
    id
    year
    companyName
    signatories {
      name
      title
    }
    file {
      id
      fileName
      contentHash
      generatedAt
      content {
        header {
          key
          label
          value
        }
        profitAndLoss {
          code
          amount
        }
        taxAdjustment {
          code
          amount
        }
        balanceSheet {
          code
          amount
        }
      }
    }
  }
`;

type FileContent = NonNullable<Shaam6111Sheets_report$data['file']>['content'];
type Signatory = Shaam6111Sheets_report$data['signatories'][number];

const PARTS: readonly { part: FilePart; title: string; codes: ReadonlySet<number> }[] = [
  { part: 'profitAndLoss', title: 'חלק א', layout: PROFIT_AND_LOSS_LAYOUT },
  { part: 'taxAdjustment', title: 'חלק ב', layout: TAX_ADJUSTMENT_LAYOUT },
  { part: 'balanceSheet', title: 'חלק ג', layout: BALANCE_SHEET_LAYOUT },
].map(({ layout, ...part }) => ({
  ...part,
  part: part.part as FilePart,
  codes: new Set(layoutLines(layout).map(line => line.code)),
}));

/** How the file says that a field does not apply; the form then has its "no" box */
const NONE: Record<string, string> = {
  ifrsImplementationYear: '9999',
  ifrsReportingOption: '9',
  softwareRegistrationNumber: '99999999',
  partnershipCount: '999',
  partnershipProfitShare: '999999',
};

/** The file writes the share in percent with two decimals and no decimal point */
const SHARE_DECIMALS = 100;

const YES = '1';
const DOLLAR_REGULATIONS = '9';

const valueOf = (content: FileContent, key: string): string | null =>
  content.header.find(field => field.key === key)?.value ?? null;

/** A field's value, or null where the file says that there is none */
function givenValue(content: FileContent, key: string): string | null {
  const value = valueOf(content, key);
  return value === NONE[key] ? null : value;
}

/**
 * Form 6111 for signature: the ten pages of the official form, filled in from what the transmission
 * file holds. What the file carries with no place on the paper form is listed on a sheet of its
 * own. Renders nothing while the report has no file.
 */
export function Shaam6111Sheets({
  data,
}: {
  data: Shaam6111Sheets_report$key;
}): ReactElement | null {
  const { companyName, signatories, file } = useFragment(reportFragment, data);
  if (!file) {
    return null;
  }
  const { content } = file;
  return (
    <div data-testid="shaam-6111-sheets" data-print-page="taxform">
      {FORM_6111_PAGES.map((page, index) => {
        const number = index + 1;
        const lines = <Lines page={page} content={content} />;
        return (
          <FormSheet
            key={number}
            testId={`shaam-6111-page-${number}`}
            breakBefore={index > 0}
            className="p-6 text-[9px] leading-[1.2]"
          >
            {index === 0 ? (
              <>
                <PageOneHeader content={content} />
                <Identification content={content} companyName={companyName} />
                <div className="mt-1.5 grid grid-cols-[1fr_48mm] items-start gap-2">
                  <div>
                    <PreparerDetails />
                    {lines}
                  </div>
                  <AuditorOpinion content={content} />
                </div>
              </>
            ) : (
              <div className="grid grid-cols-[1fr_34mm] items-start gap-3">
                {lines}
                <PageBox number={number} content={content} />
              </div>
            )}
            <Signatures kind={page.signature} companyName={companyName} signatories={signatories} />
            <FileIdentityLine file={file} />
          </FormSheet>
        );
      })}
      <FormSheet
        testId="shaam-6111-not-on-form"
        breakBefore
        className="p-6 text-[9px] leading-[1.2]"
      >
        <NotOnForm content={content} />
        <FileIdentityLine file={file} />
      </FormSheet>
    </div>
  );
}

/** A header value of the file, marked with which field it is */
function HeaderValue({
  content,
  name,
  children,
}: {
  content: FileContent;
  name: string;
  /** The value as the form writes it, when that is not how the file does */
  children?: ReactNode;
}): ReactElement {
  return <bdi data-file={`header:${name}`}>{children ?? givenValue(content, name) ?? ''}</bdi>;
}

function PageOneHeader({ content }: { content: FileContent }): ReactElement {
  return (
    <header className="mb-1 flex items-start justify-between">
      <div className="w-28 text-[10px] font-bold">טופס 6111</div>
      <div className="text-center">
        <h2 className="text-[13px] font-bold">
          נספח לטופס הדוח השנתי ליחיד<sup>(1)</sup> ולחבר בני אדם<sup>(2)</sup>
        </h2>
        <p className="text-[12px] font-bold">
          לשנת המס <HeaderValue content={content} name="taxYear" />
        </p>
        <p className="text-[10px] font-bold">
          נתוני הדוחות הכספיים, מאזן, רווח והפסד ודוח ההתאמה למס
        </p>
      </div>
      <div className="w-28 text-end text-[8px]">
        דוח שנתי {valueOf(content, 'taxYear')}
        <br />
        דף 1 מתוך 10 · 6111
      </div>
    </header>
  );
}

function Cell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={cn('min-h-[8mm] px-1 py-0.5', FORM_BORDER, className)}>
      <div className="text-[7.5px] text-gray-700">{label}</div>
      <div className="min-h-3 text-center font-semibold break-words">{children}</div>
    </div>
  );
}

/** A tick box that follows from another field: the file has no value of its own for it */
function Tick({ checked, children }: { checked: boolean; children: ReactNode }): ReactElement {
  return (
    <span className="ms-2 whitespace-nowrap">
      <span className="text-[12px] leading-none">{checkbox(checked)}</span> {children}
    </span>
  );
}

/** One of the answers to a question of the form: `value` is its number in the file */
function Option({
  content,
  name,
  value,
  checked = valueOf(content, name) === value,
  children,
}: {
  content: FileContent;
  name: string;
  value: string;
  checked?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <span className="ms-2 whitespace-nowrap">
      <span
        role="img"
        aria-label={checked ? 'מסומן' : 'לא מסומן'}
        className="text-[12px] leading-none"
        data-file-option={`header:${name}`}
        data-option={value}
      >
        {checkbox(checked)}
      </span>{' '}
      {children}
    </span>
  );
}

function Question({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-y-0.5 px-1 py-px">
      <b>{label}:</b>
      {children}
    </div>
  );
}

function Filled({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="ms-1 inline-block min-w-12 border-b border-gray-900 px-1 text-center font-semibold">
      {children}
    </span>
  );
}

function Identification({
  content,
  companyName,
}: {
  content: FileContent;
  companyName: string;
}): ReactElement {
  const share = givenValue(content, 'partnershipProfitShare');
  const ifrsOption = givenValue(content, 'ifrsReportingOption');
  const appliesIfrs = !!givenValue(content, 'ifrsImplementationYear') || !!ifrsOption;
  const inDollars = valueOf(content, 'reportingMethod') === DOLLAR_REGULATIONS;
  const software = givenValue(content, 'softwareRegistrationNumber');
  return (
    <section data-testid="identification">
      <h3 className="mb-0.5 text-[10px] font-bold">פרטים מזהים</h3>
      <div className="grid grid-cols-4">
        <Cell label="השם הרשום" className="col-span-2">
          <bdi>{companyName}</bdi>
        </Cell>
        <Cell label="תיאור העיסוק המדווח" className="col-span-2">
          <HeaderValue content={content} name="businessDescription" />
        </Cell>
        <Cell label="מספר תיק">
          <HeaderValue content={content} name="taxFileNumber" />
        </Cell>
        <Cell label="מספר זהות בעל העסק">
          <HeaderValue content={content} name="idNumber" />
        </Cell>
        <Cell label='תיק מדווח למע"מ'>
          <HeaderValue content={content} name="vatFileNumber" />
        </Cell>
        <Cell label="מספר תיק ניכויים">
          <HeaderValue content={content} name="withholdingTaxFileNumber" />
        </Cell>
        <Cell label="הכתובת העיקרית של העסק" className="col-span-2" />
        <Cell label="כתובת בה מוחזקת מערכת החשבונות" className="col-span-2" />
      </div>
      <div className={cn('border-t-0 py-0.5', FORM_BORDER)}>
        <Question label="סוג העסק המדווח">
          <Option content={content} name="businessType" value="1">
            1 - תעשייתי
          </Option>
          <Option content={content} name="businessType" value="2">
            2 - מסחרי
          </Option>
          <Option content={content} name="businessType" value="3">
            3 - נותני שירותים
          </Option>
          {/* the paper form numbers this answer 99, and the file 4 */}
          <Option content={content} name="businessType" value="4">
            99 - הדיווח כולל יותר מעסק אחד
          </Option>
        </Question>
        <Question label="שיטת דיווח">
          <Option content={content} name="reportingMethod" value="1">
            1 - מזומן
          </Option>
          <Option content={content} name="reportingMethod" value="2">
            2 - מצטבר
          </Option>
          <Option content={content} name="reportingMethod" value={DOLLAR_REGULATIONS}>
            9 - לפי תקנות דולריות:
          </Option>
          <Option
            content={content}
            name="currencyType"
            value="1"
            checked={inDollars && valueOf(content, 'currencyType') === '1'}
          >
            הסכומים בשקלים
          </Option>
          <Option
            content={content}
            name="currencyType"
            value="2"
            checked={inDollars && valueOf(content, 'currencyType') === '2'}
          >
            הסכומים בדולרים
          </Option>
          <Option content={content} name="amountsInThousands" value={YES}>
            הסכום באלפי שקלים / דולרים
          </Option>
        </Question>
        <div className="grid grid-cols-2">
          <Question label="שיטת חשבונאות">
            <Option content={content} name="accountingMethod" value="1">
              1 - חד-צידית
            </Option>
            <Option content={content} name="accountingMethod" value="2">
              2 - כפולה
            </Option>
          </Question>
          <Question label="הנהלת חשבונות של העסק המדווח">
            <Option content={content} name="accountingSystem" value="1">
              1 - ידני
            </Option>
            <Option content={content} name="accountingSystem" value="2">
              2 - ממוחשב
            </Option>
          </Question>
        </div>
        <Question label="חייב ברישום תוכנה">
          <Option
            content={content}
            name="softwareRegistrationNumber"
            value={NONE['softwareRegistrationNumber']!}
          >
            לא
          </Option>
          <Tick checked={!!software}>כן, מספר תעודת רישום</Tick>
          <Filled>
            <HeaderValue content={content} name="softwareRegistrationNumber" />
          </Filled>
        </Question>
        <Question label='דו"ח זה בגין שותפות'>
          <Option content={content} name="isPartnership" value="2">
            לא
          </Option>
          <Option content={content} name="isPartnership" value={YES}>
            כן, מספר השותפים
          </Option>
          <Filled>
            <HeaderValue content={content} name="partnershipCount" />
          </Filled>
          <span className="ms-2">חלקי ברווחי השותפות</span>
          <Filled>
            <HeaderValue content={content} name="partnershipProfitShare">
              {share && formatFileNumber(Number(share) / SHARE_DECIMALS)}
            </HeaderValue>
          </Filled>
          %
        </Question>
        <Question label="יישום תקני חשבונאות (IFRS)">
          <Tick checked={!appliesIfrs}>לא</Tick>
          <Tick checked={appliesIfrs}>כן, החל משנת המס</Tick>
          <Filled>
            <HeaderValue content={content} name="ifrsImplementationYear" />
          </Filled>
          <span className="ms-2">דווח בחלופה</span>
          <Filled>
            <HeaderValue content={content} name="ifrsReportingOption" />
          </Filled>
          <span className="ms-1">(1, 2 או 3 מה"ב 7/2010)</span>
        </Question>
        <div className="flex items-center justify-between">
          <Question label="מצורפים בזאת">
            <Option content={content} name="includesProfitLoss" value={YES}>
              דו"ח רווח והפסד
            </Option>
            <Option content={content} name="includesTaxAdjustment" value={YES}>
              דו"ח התאמה למס
            </Option>
            <Option content={content} name="includesBalanceSheet" value={YES}>
              מאזן
            </Option>
          </Question>
          <span className="px-1">
            <b>מספר ענף כלכלי של העסק המדווח</b>
            <Filled>
              <HeaderValue content={content} name="industryCode" />
            </Filled>
          </span>
        </div>
      </div>
    </section>
  );
}

/** The file has nothing about the preparer, so the form's boxes are left to fill in by hand */
function PreparerDetails(): ReactElement {
  return (
    <section className="mb-1.5" data-testid="preparer">
      <h3 className="mb-0.5 text-[9px] font-bold">פרטי המסייע בהכנת הדו"ח</h3>
      <div className="grid grid-cols-3">
        <Cell label="שם" />
        <Cell label="מקצוע" />
        <Cell label="מספר עוסק מורשה" />
      </div>
    </section>
  );
}

const OPINIONS: readonly (readonly [value: string, label: string])[] = [
  ['1', 'נוסח אחיד (בלתי מסוייג)'],
  ['2', 'בנוסח אחיד עם הפניית תשומת לב להערת עסק חי'],
  ['3', 'בנוסח אחיד עם הפניית תשומת לב אחרת'],
  ['4', 'הסתייגות'],
  ['5', 'שלילית'],
  ['6', 'המנעות'],
  ['9', 'אין חוות דעת'],
];

function AuditorOpinion({ content }: { content: FileContent }): ReactElement {
  return (
    <section data-testid="auditor-opinion">
      <h3 className="mb-0.5 text-[9px] font-bold">חוות דעת המבקר</h3>
      <div className={cn('flex flex-col gap-0.5 p-1', FORM_BORDER)}>
        {OPINIONS.map(([value, label]) => (
          <div key={value} className="[&>span]:ms-0 [&>span]:whitespace-normal">
            <Option content={content} name="auditOpinionType" value={value}>
              {label}
            </Option>
          </div>
        ))}
      </div>
    </section>
  );
}

function PageBox({ number, content }: { number: number; content: FileContent }): ReactElement {
  return (
    <aside className={cn('text-center', FORM_BORDER)}>
      <div className="border-b border-gray-900 p-1">דף {number} מתוך 10 – 6111</div>
      <div className="border-b border-gray-900 p-1">
        מספר תיק
        <div className="font-semibold">
          <bdi>{valueOf(content, 'taxFileNumber')}</bdi>
        </div>
      </div>
      <div className="p-1 font-bold">שנת המס {valueOf(content, 'taxYear')}</div>
    </aside>
  );
}

/** Pages with more lines than this take lower rows, to fit an A4 page with the signatures */
const ROOMY_LINES = 32;

function Lines({ page, content }: { page: FormPage; content: FileContent }): ReactElement {
  const isDense = layoutLines(page.blocks).length > ROOMY_LINES;
  const amounts = new Map(content[page.part].map(({ code, amount }) => [code, amount]));
  return (
    <section>
      {page.title && (
        <h3 className="mb-1 text-center text-[12px] font-bold">
          חלק {page.title.letter}: {page.title.text}
        </h3>
      )}
      <table
        className={cn(
          'w-full table-fixed border-collapse',
          isDense ? '[&_tr]:h-[4.8mm]' : '[&_tr]:h-[5.6mm]',
          FORM_BORDER,
        )}
      >
        <colgroup>
          <col />
          <col className="w-[12mm]" />
          <col className="w-[38mm]" />
        </colgroup>
        <tbody>
          {page.blocks.flatMap((block, index) => blockRows(block, index, page.part, amounts))}
        </tbody>
      </table>
    </section>
  );
}

function blockRows(
  block: FormBlock,
  index: number,
  part: FilePart,
  amounts: ReadonlyMap<number, number>,
): ReactElement[] {
  const title = (text: string, className: string) => (
    <tr key={`title-${index}`}>
      <td colSpan={3} className={cn('px-1 font-bold', className, FORM_BORDER)}>
        {text}
      </td>
    </tr>
  );
  const row = (line: FormLine, isTotal: boolean) => (
    <LineRow
      key={line.code}
      line={line}
      part={part}
      amount={amounts.get(line.code)}
      isTotal={isTotal}
    />
  );
  if (isFormHeading(block)) {
    return [title(block.heading, 'text-center text-[10px]')];
  }
  if (isFormTotal(block)) {
    return [row(block.total, true)];
  }
  return [
    title(block.title, 'bg-gray-200'),
    ...block.lines.map(line => row(line, false)),
    ...(block.sum ? [row(block.sum, true)] : []),
  ];
}

function LineRow({
  line,
  part,
  amount,
  isTotal,
}: {
  line: FormLine;
  part: FilePart;
  /** Undefined when the file does not carry the line: the form's box stays empty */
  amount: number | undefined;
  isTotal: boolean;
}): ReactElement {
  return (
    <tr className={cn(isTotal && 'font-bold')}>
      <td className={cn('px-1 leading-[1.05]', FORM_BORDER)}>
        {line.label}
        {line.note && <span className="text-[7.5px] font-normal"> {line.note}</span>}
      </td>
      <td className={cn('text-center font-bold', FORM_BORDER)}>{line.code}</td>
      <td className={cn('px-1 text-[10px] font-semibold', FORM_BORDER)}>
        <Amount part={part} code={line.code} amount={amount} />
      </td>
    </tr>
  );
}

function Amount({
  part,
  code,
  amount,
}: {
  part: FilePart;
  code: number;
  amount: number | undefined;
}): ReactElement {
  return (
    <bdi dir="ltr" className="tabular-nums" data-file={`${part}:${code}`}>
      {amount === undefined ? '' : formatFileNumber(amount)}
    </bdi>
  );
}

/**
 * Where to sign. The form has one line for the signature on most pages; on the last page of each
 * part it names the taxpayer (the company) and the preparer too. Whoever signs for the company is
 * named under their line.
 */
function Signatures({
  kind,
  companyName,
  signatories,
}: {
  kind: FormPage['signature'];
  companyName: string;
  signatories: readonly Signatory[];
}): ReactElement {
  if (kind === 'single') {
    return (
      <div className="mt-6 flex justify-end text-center" data-testid="signatures">
        <div className="w-[45mm]">
          <SignatureLine label="חתימה" />
        </div>
      </div>
    );
  }
  const signing = signatories.length > 0 ? signatories : [{ name: '', title: '' }];
  return (
    <div className="mt-5 flex flex-col gap-4 text-center" data-testid="signatures">
      {signing.map(({ name, title }, index) => (
        <div
          key={index}
          className="grid grid-cols-3 items-start gap-6"
          data-testid="taxpayer-signature"
        >
          <SignatureLine label="תאריך" />
          <SignatureLine label="שם הנישום">{companyName}</SignatureLine>
          <SignatureLine
            label={`חתימה${name || title ? ` (${[name, title].filter(Boolean).join(', ')})` : ''}`}
          />
        </div>
      ))}
      <div className="grid grid-cols-3 items-start gap-6" data-testid="preparer-signature">
        <span />
        <SignatureLine label="שם המסייע" />
        <SignatureLine label="חתימה" />
      </div>
    </div>
  );
}

/** Header fields every value of which has its place on the form */
const ALWAYS_ON_FORM = new Set([
  'taxFileNumber',
  'taxYear',
  'idNumber',
  'vatFileNumber',
  'withholdingTaxFileNumber',
  'industryCode',
  'businessDescription',
  'softwareRegistrationNumber',
  'partnershipCount',
  'partnershipProfitShare',
  'ifrsImplementationYear',
]);

/** The values of the form's boxes, for the fields that are answered by ticking one */
const BOXES: Record<string, readonly string[]> = {
  businessType: ['1', '2', '3', '4'],
  reportingMethod: ['1', '2', '9'],
  accountingMethod: ['1', '2'],
  accountingSystem: ['1', '2'],
  isPartnership: ['1', '2'],
  // a report that does not include a part, or whose amounts are not in thousands, has no tick
  includesProfitLoss: ['1', '2'],
  includesTaxAdjustment: ['1', '2'],
  includesBalanceSheet: ['1', '2'],
  amountsInThousands: ['1', '2'],
  ifrsReportingOption: ['1', '2', '3', '9'],
  auditOpinionType: ['1', '2', '3', '4', '5', '6', '9'],
};

/** Whether the form shows a header value; the rest are listed on the sheet after it */
function isOnForm(content: FileContent, key: string, value: string): boolean {
  if (key === 'currencyType') {
    // the form asks for the currency only of a report under the dollar regulations
    return valueOf(content, 'reportingMethod') === DOLLAR_REGULATIONS;
  }
  return ALWAYS_ON_FORM.has(key) || !!BOXES[key]?.includes(value);
}

function NotOnForm({ content }: { content: FileContent }): ReactElement {
  const fields = content.header.filter(
    ({ key, value }) => value != null && !isOnForm(content, key, value),
  );
  const lines = PARTS.flatMap(({ part, title, codes }) =>
    content[part].filter(({ code }) => !codes.has(code)).map(entry => ({ ...entry, part, title })),
  );
  return (
    <section data-testid="not-on-form">
      <h3 className="mb-1 text-[11px] font-bold">
        טופס 6111 – שדות נוספים המשודרים בקובץ ואינם מופיעים בטופס
      </h3>
      <p className="mb-1">
        מספר תיק <bdi>{valueOf(content, 'taxFileNumber')}</bdi> · שנת המס{' '}
        {valueOf(content, 'taxYear')}
      </p>
      <table className={cn('w-full border-collapse', FORM_BORDER)}>
        <tbody>
          {fields.map(({ key, label }) => (
            <tr key={key} className="h-[5.6mm]">
              <td className={cn('px-1', FORM_BORDER)}>{label}</td>
              <td className={cn('w-[50mm] px-1 font-semibold', FORM_BORDER)}>
                <bdi data-file={`header:${key}`}>{valueOf(content, key)}</bdi>
              </td>
            </tr>
          ))}
          {lines.map(({ part, title, code, amount }) => (
            <tr key={`${part}-${code}`} className="h-[5.6mm]">
              <td className={cn('px-1', FORM_BORDER)}>
                {title}, שדה {code}
              </td>
              <td className={cn('w-[50mm] px-1 font-semibold', FORM_BORDER)}>
                <Amount part={part} code={code} amount={amount} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
