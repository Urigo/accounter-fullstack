import type { ReactElement, ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type {
  Form1325Sheets_form$data,
  Form1325Sheets_form$key,
} from '../../../../relay/__generated__/Form1325Sheets_form.graphql.js';
import type { Form1325Sheets_report$key } from '../../../../relay/__generated__/Form1325Sheets_report.graphql.js';
import {
  FORM_BORDER,
  formatFormAmount,
  formatFormDate,
  FormSheet,
} from '../tax-form-print-kit/index.js';
import { EditableCell } from '../typed-form/cell-editor.js';
import type { CellKind } from '../typed-form/cell-text.js';
import { Box, FormHeading, SignLine, YesNo } from '../typed-form/form-parts.js';
import { formatQuantity, formatRatio, LINES_PER_SHEET, sheetsOf } from './helpers.js';
import { SaleCell } from './sale-cell.js';

const reportFragment = graphql`
  fragment Form1325Sheets_report on Report1322 {
    year
    status
    companyName
    taxFileNumber
    taxRate
  }
`;

const formFragment = graphql`
  fragment Form1325Sheets_form on Report1322Form {
    key
    foreignAsset
    period
    totalRealGain
    totalLoss
    salesTotal
    rows {
      id
      rowId
      saleId
      security
      boughtBeforeListing
      quantity
      purchaseDate
      originalPrice
      indexRatio
      adjustedPrice
      saleDate
      consideration
      realGain
      loss
      overridden
      saleOverridden
    }
  }
`;

type Line = Form1325Sheets_form$data['rows'][number];

const cell = cn('px-0.5 align-middle', FORM_BORDER);

const COLUMN_WIDTHS = [3, 19, 5, 8, 8, 9, 7, 9, 8, 8, 8, 8];

function LineCells({ line, form }: { line: Line; form: Form1325Sheets_form$data }): ReactElement {
  const editable = (
    field: string,
    kind: CellKind,
    label: string,
    value: string | number | boolean | null | undefined,
    children: ReactNode,
  ) => (
    <td className={cell}>
      <EditableCell
        cellId={`row:${line.rowId}:${field}`}
        kind={kind}
        label={label}
        value={value}
        typed={line.overridden.includes(field)}
      >
        <span dir="ltr">{children}</span>
      </EditableCell>
    </td>
  );
  const amount = (field: string, label: string, value: number | null | undefined) =>
    editable(field, 'AMOUNT', label, value, value != null && formatFormAmount(value));

  return (
    <>
      <td className={cell}>
        <SaleCell
          saleId={line.saleId}
          security={line.security}
          withheld={form.period === 'WITHHELD'}
          foreignAsset={form.foreignAsset}
          typed={line.saleOverridden}
        />
      </td>
      {editable(
        'boughtBeforeListing',
        'BOOLEAN',
        t('Bought before it was listed for trading'),
        line.boughtBeforeListing,
        line.boughtBeforeListing && '√',
      )}
      <td className={cell}>
        <span dir="ltr">{formatQuantity(line.quantity)}</span>
      </td>
      {editable(
        'purchaseDate',
        'DATE',
        t('Day of purchase'),
        line.purchaseDate,
        line.purchaseDate && formatFormDate(line.purchaseDate),
      )}
      {amount('originalPrice', t('Original price (column א)'), line.originalPrice)}
      {editable(
        'indexRatio',
        'RATIO',
        t('1 + the rise of the index (column ב)'),
        line.indexRatio,
        line.indexRatio != null && formatRatio(line.indexRatio),
      )}
      <td className={cell}>
        <span dir="ltr">{line.adjustedPrice != null && formatFormAmount(line.adjustedPrice)}</span>
      </td>
      <td className={cell}>
        <span dir="ltr">{formatFormDate(line.saleDate)}</span>
      </td>
      {amount('consideration', t('Consideration (column ד)'), line.consideration)}
      {amount('realGain', t('Real capital gain'), line.realGain)}
      {amount('loss', t('Capital loss'), line.loss)}
    </>
  );
}

/** A column's heading, with the letter or formula the form prints at its foot */
function Heading({ foot, children }: { foot?: string; children: ReactNode }): ReactElement {
  return (
    <th className={cn(cell, 'align-top font-normal')}>
      <div>{children}</div>
      {foot && (
        <div className="font-bold" dir="rtl">
          {foot}
        </div>
      )}
    </th>
  );
}

/**
 * Tax Authority form 1325 (נספח ג(1)): the lines of one form 1322, ten to a landscape A4 page.
 * The totals stand on the last page, for the whole form; an earlier page says that it continues.
 *
 * The printed width is spelled out (A4 less the margins of `@page form1325`): the browser lays all
 * pages of a document out at the width of its first one, which is a portrait form 1322.
 */
export function Form1325Sheets({
  report: reportKey,
  form: formKey,
}: {
  report: Form1325Sheets_report$key;
  form: Form1325Sheets_form$key;
}): ReactElement {
  const report = useFragment(reportFragment, reportKey);
  const form = useFragment(formFragment, formKey);
  const sheets = sheetsOf(form.rows);

  return (
    <>
      {sheets.map((lines, sheet) => {
        const last = sheet === sheets.length - 1;
        return (
          <FormSheet
            key={sheet}
            testId={`form-1325-${form.key}-${sheet + 1}`}
            breakBefore
            className="max-w-[297mm] text-[9pt] leading-tight print:w-[281mm] print:[page:form1325]"
          >
            <FormHeading
              formNumber={1325}
              year={report.year}
              title="נספח ג(1) לטופס הדוח השנתי"
              draft={report.status === 'DRAFT'}
            />
            <div className="mx-auto mb-2 grid w-3/4 grid-cols-4 gap-1">
              <Box caption="שם הנישום" className="col-span-2">
                <bdi>{report.companyName}</bdi>
              </Box>
              <Box caption="מספר תיק">
                <span dir="ltr">{report.taxFileNumber}</span>
              </Box>
              <Box caption="נכס בחו״ל">
                <YesNo value={form.foreignAsset} />
              </Box>
            </div>
            <table className="w-full table-fixed border-collapse text-center">
              <colgroup>
                {COLUMN_WIDTHS.map((width, index) => (
                  <col key={index} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className={cell} />
                  <Heading>
                    <b>זיהוי מלא של נייר הערך שנמכר לפי הסדר הכרונולוגי של המכירות</b>
                  </Heading>
                  <Heading foot="√">נרכש טרם הרישום למסחר</Heading>
                  <Heading>ערך נקוב במכירה</Heading>
                  <Heading>תאריך הרכישה</Heading>
                  <Heading foot="א">מחיר מקורי</Heading>
                  <Heading foot="ב">1 + שיעור עליית המדד</Heading>
                  <Heading foot="(א × ב) = ג">מחיר מתואם</Heading>
                  <Heading>תאריך המכירה</Heading>
                  <Heading foot="ד">תמורה</Heading>
                  <Heading foot="(ד - ג)">
                    רווח הון ריאלי בשיעור מס של{' '}
                    <span dir="ltr">{report.taxRate == null ? '____' : report.taxRate}%</span>
                  </Heading>
                  <Heading foot="(ד - א)">הפסד הון</Heading>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: LINES_PER_SHEET }, (_, index) => {
                  const line = lines[index];
                  return (
                    <tr
                      key={line?.id ?? index}
                      className="h-[8.5mm]"
                      data-testid={line ? 'form-1325-line' : undefined}
                    >
                      <td className={cn(cell, 'font-bold')}>
                        {sheet * LINES_PER_SHEET + index + 1}
                      </td>
                      {line ? (
                        <LineCells line={line} form={form} />
                      ) : (
                        COLUMN_WIDTHS.slice(1).map((_width, column) => (
                          <td key={column} className={cell} />
                        ))
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-1 flex items-start justify-between">
              <p>הערה: בעל מניות מהותי, התובע רווחים ראויים לחלוקה, ימלא טופס 1399(י) או 1399(ח)</p>
              {last ? (
                <div className="w-[38%]" data-testid="form-1325-totals">
                  <div className={cn('grid grid-cols-[2fr_1fr_1fr] bg-gray-100', FORM_BORDER)}>
                    <span className="p-1 font-bold">סה״כ רווח הון/הפסד הון</span>
                    <span
                      className="border-s border-gray-900 p-1 text-center font-semibold"
                      dir="ltr"
                    >
                      {formatFormAmount(form.totalRealGain)}
                    </span>
                    <span
                      className="border-s border-gray-900 p-1 text-center font-semibold"
                      dir="ltr"
                    >
                      {formatFormAmount(form.totalLoss)}
                    </span>
                  </div>
                  <div className={cn('mt-1 grid grid-cols-2 bg-gray-100', FORM_BORDER)}>
                    <span className="p-1 font-bold">סכום מכירות</span>
                    <span
                      className="border-s border-gray-900 p-1 text-center font-semibold"
                      dir="ltr"
                    >
                      {formatFormAmount(form.salesTotal)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="font-bold" data-testid="form-1325-continues">
                  המשך בדף הבא
                </p>
              )}
            </div>
            <div className="mt-8 flex justify-end gap-10">
              {sheets.length > 1 && (
                <span className="me-auto">
                  דף {sheet + 1} מתוך {sheets.length}
                </span>
              )}
              <SignLine caption="חתימה" />
              <SignLine caption="חותמת המייצג לשם זיהוי" />
            </div>
          </FormSheet>
        );
      })}
    </>
  );
}
