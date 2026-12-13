import type { ReactElement, ReactNode } from 'react';
import { Form901aSheetFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { cn } from '../../../../lib/utils.js';
import {
  buildFormTable,
  checkbox,
  formatFormAmount,
  formatFormDate,
  formatFormPercent,
  headerBoxes,
  type BlankLine,
  type FormLine,
} from './helpers.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form901aSheet on Report901a {
    id
    year
    header {
      id
      companyName
      taxFileNumber
      address
      activityDomain
      assessingOffice
      form908Status
      form908FiledOn
      developmentArea
    }
    rows {
      id
      kind
      marketCode
      marketName
      revenue {
        raw
      }
      sharePercent
      markOnForm
    }
    total {
      raw
    }
  }
`;

/** The note printed beside rows 2-6 of the markets table */
const MARKETS_NOTE_LINES = [
  'בטבלה זו יש לציין את היקף המכירות של המפעל המועדף בשווקים השונים לגביהם היקף המכירות עולה על 5% מכלל המכירות של המפעל המועדף.',
  'מכירות בהיקף נמוך מ - 5% מכלל המכירות של המפעל, יוצגו במקובץ תחת הסעיף ״שווקים אחרים״.',
];

const BORDER = 'border border-gray-900';

/** The print row height of a table with markets beyond the form's four lines */
const ROW_COMPACT = 'print:h-[6mm]';

/** A cell of the header box: its small label over the value (empty when the form is left blank) */
function HeaderCell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={cn('min-h-[11mm] px-2 py-1', BORDER, className)}>
      <div className="text-center text-[10px] text-gray-700">{label}</div>
      <div className="min-h-4 text-center text-xs font-semibold">{children}</div>
    </div>
  );
}

/**
 * A tick box. `null` (the server could not tell) prints as an empty box, like `false`, and shows an
 * amber marker on screen: it is ticked by hand once the accountant confirms.
 */
function Box({ checked }: { checked: boolean | null }): ReactElement {
  return (
    <span className="inline-flex items-center">
      <span
        aria-label={checked ? 'מסומן' : 'לא מסומן'}
        role="img"
        className="text-base leading-none"
      >
        {checkbox(checked)}
      </span>
      {checked === null && (
        <span
          data-testid="undecided-mark"
          title="Tick by hand after the accountant confirms"
          className="ms-0.5 cursor-help text-xs font-bold text-amber-600 print:hidden"
        >
          ?
        </span>
      )}
    </span>
  );
}

function Blank({ className }: { className?: string }): ReactElement {
  return <span className={cn('inline-block border-b border-gray-900', className)}>&nbsp;</span>;
}

function isFilled(line: FormLine | BlankLine): line is FormLine {
  return line.label !== null;
}

/** One line of the markets table; a blank slot keeps its row number and empty cells */
function MarketRow({
  line,
  note,
  compact,
}: {
  line: FormLine | BlankLine;
  /** Shorter rows in print, to keep a table with many markets on one page */
  compact: boolean;
  /** The explanatory note, spanning the rows below (only on the first of them) */
  note?: ReactElement;
}): ReactElement {
  const filled = isFilled(line);
  return (
    <tr data-testid={`market-row-${line.id}`} className={cn('h-[8.5mm]', compact && ROW_COMPACT)}>
      <td className="w-6 text-center align-middle text-xs">
        {line.number ?? <span title="שוק נוסף">+</span>}
      </td>
      <td className="w-6 text-center align-middle">
        {filled ? (
          line.box && <Box checked={line.box.checked} />
        ) : (
          // a free line still has its box on the form (rows 2-5)
          <Box checked={false} />
        )}
      </td>
      <td className="px-2 align-middle text-xs">
        <div className={cn('min-h-5 border-b border-gray-900 text-center font-semibold')}>
          {filled ? line.label : null}
        </div>
      </td>
      <td className="px-2 align-middle text-xs">
        <div
          dir="ltr"
          className="min-h-5 border-b border-gray-900 text-center font-semibold tabular-nums"
        >
          {filled ? formatFormAmount(line.revenue) : null}
        </div>
      </td>
      <td className="px-2 align-middle text-xs">
        <div
          dir="ltr"
          className="min-h-5 border-b border-gray-900 text-center font-semibold tabular-nums"
        >
          {filled ? formatFormPercent(line.sharePercent) : null}
        </div>
      </td>
      {note}
    </tr>
  );
}

type Props = {
  data: FragmentType<typeof Form901aSheetFragmentDoc>;
};

/**
 * Form 901א (annual notice of an industrial preferred enterprise, s.18A(1) of the Law for the
 * Encouragement of Capital Investments) as the Tax Authority's paper form: one A4 page, in Hebrew,
 * right to left. The company and its figures are filled in; the declaration and the accountant's
 * approval are left blank to be signed by hand.
 */
export function Form901aSheet({ data }: Props): ReactElement {
  const report = getFragmentData(Form901aSheetFragmentDoc, data);
  const { header } = report;
  const table = buildFormTable(report.rows, report.total.raw);
  const boxes = headerBoxes(header);
  const year = String(report.year);
  const marketsAndOther = table.markets.length + 1;
  // more markets than the form has lines: tighten the page so it still prints on one sheet
  const compact = table.extraMarkets > 0;

  return (
    <article
      dir="rtl"
      lang="he"
      data-testid="form-901a-sheet"
      data-compact={compact}
      className="form-901a mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white p-8 text-gray-900 shadow-sm [print-color-adjust:exact] print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none"
    >
      {/* Form number and marking instruction */}
      <div className="mb-1 text-[10px] leading-tight text-gray-700">
        <div className="font-semibold">901א</div>
        <div>סמן/י √ בריבוע המתאים</div>
      </div>

      {/* Title */}
      <header className={cn('mb-3 text-center', compact && 'print:mb-1.5')}>
        <h2 className="text-lg font-bold">הודעה שנתית למפעל מועדף שהוא מפעל תעשייתי</h2>
        <p className="mt-1 text-base font-bold">
          קיום הוראות סעיף 18א<sup>(1)</sup> לחוק בשנת המס{' '}
          <span className="inline-block min-w-24 border-b border-gray-900 px-2">{year}</span>
        </p>
      </header>

      <p className="mx-auto mb-3 w-fit rounded-full border border-gray-900 px-4 py-0.5 text-center text-[10px] font-bold">
        לכל מונח בטופס זה תהא המשמעות הנודעת לו בחוק לעידוד השקעות הון, התשי״ט - 1959
      </p>

      <p className="mb-2 text-xs font-bold">
        פירוט הכנסות החברה המועדפת מפעילות ייצורית של מפעלה המועדף:
      </p>

      {/* Company / enterprise details */}
      <section className={cn('mb-3 break-inside-avoid', compact && 'print:mb-1.5')}>
        <h3 className="mb-0.5 text-xs font-bold">פרטי החברה/המפעל</h3>
        <div className="grid grid-cols-12">
          <HeaderCell label="שם" className="col-span-5">
            {header.companyName}
          </HeaderCell>
          <HeaderCell label="מספר תיק" className="col-span-3">
            <span dir="ltr" className="tabular-nums">
              {header.taxFileNumber}
            </span>
          </HeaderCell>
          <HeaderCell label="תחום הפעילות" className="col-span-4">
            {header.activityDomain}
          </HeaderCell>

          <HeaderCell label="כתובת" className="col-span-8">
            {header.address}
          </HeaderCell>
          <HeaderCell label="משרד השומה בו מתנהל התיק" className="col-span-4">
            {header.assessingOffice}
          </HeaderCell>

          <div className={cn('col-span-6 px-2 py-1', BORDER)}>
            <div className="text-center text-[10px] text-gray-700">הוגש טופס 908</div>
            <div className="flex items-center justify-around gap-2 pt-1 text-xs">
              <span className="flex items-center gap-1">
                <Box checked={boxes.form908.notRequired} /> לא חייב
              </span>
              <span className="flex items-center gap-1">
                <Box checked={boxes.form908.filed} /> כן, מועד ההגשה{' '}
                <span
                  dir="ltr"
                  className="inline-block min-w-16 border-b border-gray-900 text-center font-semibold tabular-nums"
                >
                  {boxes.form908.filedOn ? formatFormDate(boxes.form908.filedOn) : <>&nbsp;</>}
                </span>
              </span>
            </div>
          </div>
          <div className={cn('col-span-6 px-2 py-1', BORDER)}>
            <div className="text-center text-[10px] text-gray-700">אזור פיתוח</div>
            <div className="flex items-center justify-around gap-2 pt-1 text-xs">
              <span className="flex items-center gap-1">
                <Box checked={boxes.developmentArea.areaA} /> א
              </span>
              <span className="flex items-center gap-1">
                <Box checked={boxes.developmentArea.other} /> אחר <Blank className="min-w-16" />
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Markets table */}
      <section className={cn('mb-3 break-inside-avoid', compact && 'print:mb-1.5')}>
        <div className={cn('mb-1 px-2 py-1 text-[10px] leading-snug', BORDER)}>
          (נא לסמן √ בשווקים המונים פחות מ: בשנת המס 2011 - 12 מיליון תושבים, בשנת המס 2012 - 14
          מיליון תושבים, החל משנת המס 2013 ואילך - 14 מיליון תושבים מעודכן בשיעור של 1.4% בשנה בהתאם
          להוראות סעיף 18א(ג)(1)(ג) בחוק בנוסחו לאחר תיקון מס׳ 70)
        </div>
        <table className={cn('w-full table-fixed border-collapse', BORDER)}>
          <colgroup>
            <col className="w-8" />
            <col className="w-8" />
            <col className="w-[22%]" />
            <col className="w-[22%]" />
            <col className="w-[20%]" />
            <col />
          </colgroup>
          <thead>
            <tr className="text-xs">
              <th className="pt-1" colSpan={2} />
              <th className="px-2 pt-1 text-center font-bold">שוק</th>
              <th className="px-2 pt-1 text-center font-bold">סכום ההכנסות בש״ח</th>
              <th className="px-2 pt-1 text-center font-bold leading-tight">
                שיעור המכירות
                <div className="text-[10px] font-normal">מתוך כל מכירות המפעל</div>
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            <MarketRow line={table.israel} note={<td />} compact={compact} />
            {table.markets.map((line, index) => (
              <MarketRow
                key={line.id}
                line={line}
                compact={compact}
                note={
                  index === 0 ? (
                    <td
                      rowSpan={marketsAndOther}
                      className="px-2 align-middle text-[10px] font-bold leading-snug"
                    >
                      {MARKETS_NOTE_LINES.map(text => (
                        <p key={text} className="mb-1">
                          {text}
                        </p>
                      ))}
                    </td>
                  ) : undefined
                }
              />
            ))}
            <MarketRow line={table.otherMarkets} compact={compact} />
            <tr data-testid="market-row-total" className={cn('h-[8.5mm]', compact && ROW_COMPACT)}>
              <td className="text-center align-middle text-xs">7</td>
              <td />
              <td className="px-2 align-middle text-xs font-bold">סה״כ</td>
              <td className="px-2 align-middle text-xs">
                <div
                  dir="ltr"
                  className="min-h-5 border-b-4 border-double border-gray-900 text-center font-bold tabular-nums"
                >
                  {formatFormAmount(table.total.revenue)}
                </div>
              </td>
              <td className="px-2 align-middle text-xs">
                <div
                  dir="ltr"
                  className="min-h-5 border-b-4 border-double border-gray-900 text-center font-bold tabular-nums"
                >
                  {table.total.sharePercent === null ? (
                    <>&nbsp;</>
                  ) : (
                    formatFormPercent(table.total.sharePercent)
                  )}
                </div>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </section>

      {/* Declaration: left blank, signed by hand */}
      <section
        className={cn(
          'mb-3 break-inside-avoid px-4 py-2',
          BORDER,
          compact && 'print:mb-1.5 print:py-1',
        )}
      >
        <h3 className="mb-2 text-center text-xs font-bold tracking-[0.4em]">הצהרה</h3>
        <p className="text-center text-xs">
          אני הח״מ, מצהיר/ה בזה שכל הנתונים בדו״ח זה, על נספחיו הם נכונים ומלאים.
        </p>
        <p className={cn('mb-6 text-center text-xs font-bold', compact && 'print:mb-3')}>
          ידוע לי כי מסירת נתונים שאינם נכונים מהווה עבירה על פי חוק.
        </p>
        <div className="grid grid-cols-5 items-end gap-3 text-center text-xs">
          <div>
            <Blank className="w-full" />
            <div>תאריך</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>שם</div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-center gap-2 whitespace-nowrap">
              <span className="flex items-center gap-1">
                <Box checked={false} /> מנכ״ל
              </span>
              <span className="flex items-center gap-1">
                <Box checked={false} /> מנהל כספים
              </span>
            </div>
            <Blank className="w-full" />
            <div>תפקיד</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>חתימה</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>חותמת</div>
          </div>
        </div>
      </section>

      {/* CPA approval: company and year filled in, the rest left blank */}
      <section className={cn('mb-2 break-inside-avoid px-4 py-2', BORDER, compact && 'print:py-1')}>
        <h3 className="mb-2 text-center text-xs font-bold tracking-[0.4em]">אישור רו״ח</h3>
        <p className="text-xs">
          בדקתי את הדוח של חברת{' '}
          <span className="inline-block min-w-48 border-b border-gray-900 px-2 text-center font-semibold">
            {header.companyName}
          </span>{' '}
          לשנת המס{' '}
          <span className="inline-block min-w-16 border-b border-gray-900 px-2 text-center font-semibold">
            {year}
          </span>
          .
        </p>
        <p className={cn('mb-6 text-xs', compact && 'print:mb-3')}>
          אני מאשר/ת כי, למיטב ידיעתי ולאור הבדיקות שביצעתי, הפרטים המופיעים בדוח זה הם מדוייקים
          ונכונים.
        </p>
        <div className="grid grid-cols-4 items-end gap-3 text-center text-xs">
          <div>
            <Blank className="w-full" />
            <div>תאריך</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>שם</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>חתימה</div>
          </div>
          <div>
            <Blank className="w-full" />
            <div>חותמת</div>
          </div>
        </div>
      </section>

      <p className="text-[10px] text-gray-700">(1) כנוסחו בחוק, לאחר תיקון מספר 68</p>
    </article>
  );
}
