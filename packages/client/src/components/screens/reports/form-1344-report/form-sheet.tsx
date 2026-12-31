import type { ReactElement, ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { Report1344Column, Report1344Row } from '../../../../gql/schema-types.js';
import { textDirection } from '../../../../helpers/text-direction.js';
import { cn } from '../../../../lib/utils.js';
import type { FormSheet_report1344$key } from '../../../../relay/__generated__/FormSheet_report1344.graphql.js';
import {
  FORM_BORDER,
  formatFormAmount,
  FormHeaderCell,
  FormSheet,
  FormSignatureRow,
  FormTable,
} from '../tax-form-print-kit/index.js';
import {
  AmountCellMarker,
  DetailsMarker,
  type EditableCell,
  type Form1344Editing,
} from './cell-editor.js';
import {
  FORM_1344_COLUMN_LABELS,
  FORM_1344_INVALID_MARK,
  FORM_1344_ROW_LABELS,
} from './helpers.js';

const reportFragment = graphql`
  fragment FormSheet_report1344 on Report1344 {
    id
    year
    companyName
    fileNumber
    otherLossDetails
    columns {
      id
      column
      field1214
      opening {
        id
        amount
        computedAmount
        suggestedAmount
        suggestedFrom
        source
      }
      currentYear {
        id
        amount
        computedAmount
        source
      }
      total
      utilized {
        id
        amount
        computedAmount
        source
      }
      carriedForward
    }
  }
`;

const SHADED = 'bg-gray-200';

function Footnote({ number }: { number: number }): ReactElement {
  return <sup>({number})</sup>;
}

/** One row of the table: its number, its text and a cell per column */
function LossRow({
  number,
  label,
  shaded = false,
  children,
}: {
  number: number;
  label: ReactNode;
  shaded?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <tr data-testid={`loss-row-${number}`} className={cn('h-[20mm]', shaded && SHADED)}>
      <td className={cn('px-1 text-xs', FORM_BORDER)}>
        <div className="flex items-center gap-1.5">
          <span>{number}</span>
          <span>{label}</span>
        </div>
      </td>
      {children}
    </tr>
  );
}

function AmountCell({
  column,
  amount,
  children,
}: {
  column: string;
  amount?: number | null;
  /** On-screen marks over the cell */
  children?: ReactNode;
}): ReactElement {
  return (
    <td
      data-testid={`cell-${column}`}
      className={cn(
        'relative px-0.5 text-center text-xs font-semibold tabular-nums print:text-[11px]',
        FORM_BORDER,
      )}
    >
      <span dir="ltr">{amount == null ? null : formatFormAmount(amount)}</span>
      {children}
    </td>
  );
}

type Props = {
  data: FormSheet_report1344$key;
  /** Lets a person type on the form; without it the sheet is read-only */
  editing?: Form1344Editing;
  /** The form has errors: the paper says it is not to be filed */
  invalid?: boolean;
};

/**
 * Form 1344 (losses carried forward) as the Tax Authority's paper form: one A4 page, in Hebrew,
 * right to left. Date, signature and stamp are left blank to be filled in by hand.
 */
export function Form1344Sheet({ data, editing, invalid = false }: Props): ReactElement {
  const report = useFragment(reportFragment, data);
  const { columns, year } = report;
  const details = report.otherLossDetails ?? null;

  const inputRow = (row: Report1344Row, key: 'opening' | 'currentYear' | 'utilized') =>
    columns.map(item => {
      const column = item.column as Report1344Column;
      const cell: EditableCell = item[key];
      return (
        <AmountCell key={item.id} column={column} amount={cell.amount}>
          <AmountCellMarker
            id={`form-1344-${column}-${row}`}
            label={`${FORM_1344_COLUMN_LABELS[column].label}: ${FORM_1344_ROW_LABELS[key]}`}
            cell={cell}
            target={{ column, row }}
            editing={editing}
          />
        </AmountCell>
      );
    });

  return (
    // a hair of side padding in print: at the very edge of the page the right border is cut off
    <FormSheet testId="form-1344-sheet" className="form-1344 print:px-px">
      <div className="mb-2 text-end text-[10px] leading-tight text-gray-700">
        <div>דוח שנתי {year}</div>
        <div className="font-semibold">1344</div>
      </div>
      {invalid && (
        <p
          data-testid="invalid-mark"
          className="mb-2 border-2 border-gray-900 py-1 text-center text-sm font-bold"
        >
          {FORM_1344_INVALID_MARK}
        </p>
      )}
      <header className="mb-6 text-center">
        <p className="text-sm font-bold">נספח לדוח השנתי (לטפסים 1214, 1301)</p>
        <h2 className="mt-4 text-lg font-bold">הפסדים מועברים</h2>
      </header>

      <div className="mb-4 grid grid-cols-12">
        <FormHeaderCell label="שם הנישום" className="col-span-7">
          <span dir={textDirection(report.companyName, undefined)}>{report.companyName}</span>
        </FormHeaderCell>
        <FormHeaderCell label="מספר תיק" className="col-span-3">
          <span dir="ltr" className="tabular-nums">
            {report.fileNumber}
          </span>
        </FormHeaderCell>
        <FormHeaderCell label="שנת המס" className="col-span-2">
          {year}
        </FormHeaderCell>
      </div>

      <h3 className="mb-1 text-xs font-bold">הפסדים מועברים</h3>
      <FormTable
        columns={['w-[13%]', ...columns.map(() => undefined)]}
        head={
          <tr className="h-[20mm] align-top text-[10px] leading-snug">
            <th className={FORM_BORDER} />
            {columns.map(item => {
              const column = item.column as Report1344Column;
              const { label, note } = FORM_1344_COLUMN_LABELS[column];
              const isOther = column === 'OTHER';
              return (
                <th
                  key={item.id}
                  data-testid={`heading-${column}`}
                  className={cn('relative px-1 pt-1 text-center font-normal', FORM_BORDER)}
                >
                  {label}
                  {note && <Footnote number={note} />}
                  {isOther && (
                    <div className="break-words">
                      פרט{' '}
                      {details ? (
                        <span className="font-semibold underline">
                          <bdi>{details}</bdi>
                        </span>
                      ) : (
                        <span aria-hidden>________</span>
                      )}
                    </div>
                  )}
                  {isOther && editing && <DetailsMarker details={details} editing={editing} />}
                </th>
              );
            })}
          </tr>
        }
      >
        <LossRow number={1} label={FORM_1344_ROW_LABELS.opening}>
          {inputRow('OPENING' as Report1344Row, 'opening')}
        </LossRow>
        <LossRow number={2} label={FORM_1344_ROW_LABELS.currentYear}>
          {inputRow('CURRENT_YEAR' as Report1344Row, 'currentYear')}
        </LossRow>
        <LossRow
          number={3}
          label={
            <>
              {FORM_1344_ROW_LABELS.total}
              <Footnote number={3} />
            </>
          }
        >
          {columns.map(item => (
            <AmountCell key={item.id} column={item.column} amount={item.total} />
          ))}
        </LossRow>
        <LossRow number={4} label={FORM_1344_ROW_LABELS.utilized}>
          {inputRow('UTILIZED' as Report1344Row, 'utilized')}
        </LossRow>
        <LossRow number={5} label={`הפסדים מועברים לשנת ${year + 1}`} shaded>
          {columns.map(item => (
            <AmountCell key={item.id} column={item.column} amount={item.carriedForward} />
          ))}
        </LossRow>
        <tr className={cn('align-top text-[9px] leading-snug', SHADED)}>
          <td className={FORM_BORDER} />
          {columns.map(item => {
            const { field1301 } = FORM_1344_COLUMN_LABELS[item.column as Report1344Column];
            return (
              <td key={item.id} className={cn('px-0.5 py-1 text-center', FORM_BORDER)}>
                <div>להעברה</div>
                {field1301 && <div>לטופס 1301 שדה {field1301}</div>}
                <div>לטופס 1214 שדה {item.field1214}</div>
              </td>
            );
          })}
        </tr>
      </FormTable>

      <div className="mb-8 mt-24">
        <FormSignatureRow
          fields={[{ label: 'תאריך' }, { label: 'חתימה' }, { label: 'חותמת המייצג לשם זיהוי' }]}
        />
      </div>

      <ol className="space-y-1 text-[10px] leading-snug">
        <li>
          (1) ״הפסד ריאלי מניירות ערך״ כהגדרתו בסעיף 6 לחוק מס הכנסה (תיאומים בשל אינפלציה), התשמ״ה
          - 1985, ושניתן להעבירו לשנים הבאות יראוהו כהפסד שהיה לפני שנת המס 2006, וניתן לקזזו לפי
          הוראות הפקודה רק כנגד הכנסה ממכירת נייר ערך הנסחר בבורסה.
        </li>
        <li>
          (2) יש לפרט את ההפסד המוגבל בקיזוז כגון, הפסד בגין פחת מואץ בהתאם לסעיף 53(ג) לחוק עידוד
          השקעות הון, הפסד ממיזוג או הפסד מפיצול - לרבות החלטת מיסוי, הפסד מחברה משפחתית ועוד.
        </li>
        <li>
          (3) הפסדים הניתנים לקיזוז לפי סעיפים 28, 29 ו - 92 לפקודה. לעניין מפעל טכנולוגי, לפי סעיף
          51כט לחוק עידוד השקעות הון, התשי״ט - 1959
        </li>
      </ol>
    </FormSheet>
  );
}
