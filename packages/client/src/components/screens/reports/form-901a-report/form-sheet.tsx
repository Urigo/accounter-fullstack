import type { ReactElement } from 'react';
import { Form901aSheetFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { cn } from '../../../../lib/utils.js';
import {
  Blank,
  CheckBox,
  FilledBlank,
  FORM_BORDER,
  formatFormDate,
  FormBoxedSection,
  FormHeadCell,
  FormHeaderCell,
  FormHeadRow,
  FormNumberCell,
  FormRow,
  FormSection,
  FormSheet,
  FormSignatureRow,
  FormTable,
  FormTextCell,
  FormTitleBlock,
} from '../tax-form-print-kit/index.js';
import { buildFormTable, headerBoxes, type BlankLine, type FormLine } from './helpers.js';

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
    <FormRow testId={`market-row-${line.id}`} compact={compact}>
      <td className="w-6 text-center align-middle text-xs">
        {line.number ?? <span title="שוק נוסף">+</span>}
      </td>
      <td className="w-6 text-center align-middle">
        {filled ? (
          line.box && <CheckBox checked={line.box.checked} />
        ) : (
          // a free line still has its box on the form (rows 2-5)
          <CheckBox checked={false} />
        )}
      </td>
      <FormTextCell>{filled ? line.label : null}</FormTextCell>
      <FormNumberCell value={filled ? line.revenue : null} />
      <FormNumberCell value={filled ? line.sharePercent : null} kind="percent" />
      {note}
    </FormRow>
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
    <FormSheet testId="form-901a-sheet" compact={compact} className="form-901a">
      {/* Form number and marking instruction */}
      <div className="mb-1 text-[10px] leading-tight text-gray-700">
        <div className="font-semibold">901א</div>
        <div>סמן/י √ בריבוע המתאים</div>
      </div>

      {/* Title */}
      <FormTitleBlock
        compact={compact}
        title="הודעה שנתית למפעל מועדף שהוא מפעל תעשייתי"
        subtitle={
          <>
            קיום הוראות סעיף 18א<sup>(1)</sup> לחוק בשנת המס{' '}
            <FilledBlank className="min-w-24">{year}</FilledBlank>
          </>
        }
      />

      <p className="mx-auto mb-3 w-fit rounded-full border border-gray-900 px-4 py-0.5 text-center text-[10px] font-bold">
        לכל מונח בטופס זה תהא המשמעות הנודעת לו בחוק לעידוד השקעות הון, התשי״ט - 1959
      </p>

      <p className="mb-2 text-xs font-bold">
        פירוט הכנסות החברה המועדפת מפעילות ייצורית של מפעלה המועדף:
      </p>

      {/* Company / enterprise details */}
      <FormSection title="פרטי החברה/המפעל" compact={compact}>
        <div className="grid grid-cols-12">
          <FormHeaderCell label="שם" className="col-span-5">
            {header.companyName}
          </FormHeaderCell>
          <FormHeaderCell label="מספר תיק" className="col-span-3">
            <span dir="ltr" className="tabular-nums">
              {header.taxFileNumber}
            </span>
          </FormHeaderCell>
          <FormHeaderCell label="תחום הפעילות" className="col-span-4">
            {header.activityDomain}
          </FormHeaderCell>

          <FormHeaderCell label="כתובת" className="col-span-8">
            {header.address}
          </FormHeaderCell>
          <FormHeaderCell label="משרד השומה בו מתנהל התיק" className="col-span-4">
            {header.assessingOffice}
          </FormHeaderCell>

          <div className={cn('col-span-6 px-2 py-1', FORM_BORDER)}>
            <div className="text-center text-[10px] text-gray-700">הוגש טופס 908</div>
            <div className="flex items-center justify-around gap-2 pt-1 text-xs">
              <span className="flex items-center gap-1">
                <CheckBox checked={boxes.form908.notRequired} /> לא חייב
              </span>
              <span className="flex items-center gap-1">
                <CheckBox checked={boxes.form908.filed} /> כן, מועד ההגשה{' '}
                <span
                  dir="ltr"
                  className="inline-block min-w-16 border-b border-gray-900 text-center font-semibold tabular-nums"
                >
                  {boxes.form908.filedOn ? formatFormDate(boxes.form908.filedOn) : <>&nbsp;</>}
                </span>
              </span>
            </div>
          </div>
          <div className={cn('col-span-6 px-2 py-1', FORM_BORDER)}>
            <div className="text-center text-[10px] text-gray-700">אזור פיתוח</div>
            <div className="flex items-center justify-around gap-2 pt-1 text-xs">
              <span className="flex items-center gap-1">
                <CheckBox checked={boxes.developmentArea.areaA} /> א
              </span>
              <span className="flex items-center gap-1">
                <CheckBox checked={boxes.developmentArea.other} /> אחר{' '}
                <Blank className="min-w-16" />
              </span>
            </div>
          </div>
        </div>
      </FormSection>

      {/* Markets table */}
      <FormSection compact={compact}>
        <div className={cn('mb-1 px-2 py-1 text-[10px] leading-snug', FORM_BORDER)}>
          (נא לסמן √ בשווקים המונים פחות מ: בשנת המס 2011 - 12 מיליון תושבים, בשנת המס 2012 - 14
          מיליון תושבים, החל משנת המס 2013 ואילך - 14 מיליון תושבים מעודכן בשיעור של 1.4% בשנה בהתאם
          להוראות סעיף 18א(ג)(1)(ג) בחוק בנוסחו לאחר תיקון מס׳ 70)
        </div>
        <FormTable
          columns={['w-8', 'w-8', 'w-[22%]', 'w-[22%]', 'w-[20%]', undefined]}
          head={
            <FormHeadRow>
              <th className="pt-1" colSpan={2} />
              <FormHeadCell>שוק</FormHeadCell>
              <FormHeadCell>סכום ההכנסות בש״ח</FormHeadCell>
              <FormHeadCell className="leading-tight">
                שיעור המכירות
                <div className="text-[10px] font-normal">מתוך כל מכירות המפעל</div>
              </FormHeadCell>
              <th />
            </FormHeadRow>
          }
        >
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
          <FormRow testId="market-row-total" compact={compact}>
            <td className="text-center align-middle text-xs">7</td>
            <td />
            <td className="px-2 align-middle text-xs font-bold">סה״כ</td>
            <FormNumberCell value={table.total.revenue} total />
            <FormNumberCell value={table.total.sharePercent} kind="percent" total />
            <td />
          </FormRow>
        </FormTable>
      </FormSection>

      {/* Declaration: left blank, signed by hand */}
      <FormBoxedSection title="הצהרה" compact={compact}>
        <p className="text-center text-xs">
          אני הח״מ, מצהיר/ה בזה שכל הנתונים בדו״ח זה, על נספחיו הם נכונים ומלאים.
        </p>
        <p className={cn('mb-6 text-center text-xs font-bold', compact && 'print:mb-3')}>
          ידוע לי כי מסירת נתונים שאינם נכונים מהווה עבירה על פי חוק.
        </p>
        <FormSignatureRow
          fields={[
            { label: 'תאריך' },
            { label: 'שם' },
            {
              label: 'תפקיד',
              above: (
                <div className="mb-1 flex items-center justify-center gap-2 whitespace-nowrap">
                  <span className="flex items-center gap-1">
                    <CheckBox checked={false} /> מנכ״ל
                  </span>
                  <span className="flex items-center gap-1">
                    <CheckBox checked={false} /> מנהל כספים
                  </span>
                </div>
              ),
            },
            { label: 'חתימה' },
            { label: 'חותמת' },
          ]}
        />
      </FormBoxedSection>

      {/* CPA approval: company and year filled in, the rest left blank */}
      <FormBoxedSection title="אישור רו״ח" className={cn('mb-2', compact && 'print:py-1')}>
        <p className="text-xs">
          בדקתי את הדוח של חברת{' '}
          <FilledBlank className="min-w-48 text-center font-semibold">
            {header.companyName}
          </FilledBlank>{' '}
          לשנת המס <FilledBlank className="min-w-16 text-center font-semibold">{year}</FilledBlank>.
        </p>
        <p className={cn('mb-6 text-xs', compact && 'print:mb-3')}>
          אני מאשר/ת כי, למיטב ידיעתי ולאור הבדיקות שביצעתי, הפרטים המופיעים בדוח זה הם מדוייקים
          ונכונים.
        </p>
        <FormSignatureRow
          fields={[{ label: 'תאריך' }, { label: 'שם' }, { label: 'חתימה' }, { label: 'חותמת' }]}
        />
      </FormBoxedSection>

      <p className="text-[10px] text-gray-700">(1) כנוסחו בחוק, לאחר תיקון מספר 68</p>
    </FormSheet>
  );
}
