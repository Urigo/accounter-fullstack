import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { textDirection } from '../../../../helpers/text-direction.js';
import { cn } from '../../../../lib/utils.js';
import type { StatementTable_rows$key } from '../../../../relay/__generated__/StatementTable_rows.graphql.js';
import {
  columnHeadings,
  figureText,
  referencedFootnotes,
  rowBreakClasses,
  rowClasses,
  WHOLE_TABLE_ROWS,
  type TableLayout,
} from './document-format.js';

const rowsFragment = graphql`
  fragment StatementTable_rows on FinancialStatementsRow @relay(plural: true) {
    key
    kind
    label
    noteNumber
    current {
      text
    }
    prior {
      text
    }
    footnote
  }
`;

type Props = {
  rows: StatementTable_rows$key;
  /** Which headings the year columns get; only the two statements have a note column */
  layout: TableLayout;
  year: number;
  /** Whether the prior year prints beside the current one */
  hasComparatives: boolean;
  /** The caption of the note column */
  noteCaption: string;
  /** The currency of the amounts, under each year's heading */
  currency: string;
  /** The document's footnotes: the ones these rows refer to print under the table */
  footnotes: readonly { readonly marker: string; readonly text: string }[];
  testId: string;
};

/** The box around an amount: left to right, so brackets and digits keep their order */
function Figure({
  text,
  column,
  className,
}: {
  text: string;
  column: 'current' | 'prior';
  className: string;
}): ReactElement {
  return (
    <td className="ps-4 align-bottom" data-column={column}>
      <div dir="ltr" className={cn('min-h-5 text-end tabular-nums', className)}>
        {text}
      </div>
    </td>
  );
}

/**
 * A table of amounts of the financial statements: a statement, the retained earnings movement or
 * the breakdown of an item in its note. One row per line, with the current year and, when it
 * prints, the prior one. A row is never split between two printed pages, and the headings repeat
 * on each page. A short table stays whole; a long one breaks between rows, never right after its
 * first row or before its last, nor between a caption and its first row or a sum and the row
 * above it.
 */
export function StatementTable({
  rows: rowsKey,
  layout,
  year,
  hasComparatives,
  noteCaption,
  currency,
  footnotes,
  testId,
}: Props): ReactElement {
  const rows = useFragment(rowsFragment, rowsKey);
  const { over, columns } = columnHeadings(layout, year, hasComparatives);
  const withNotes = layout !== 'plain';
  const referenced = referencedFootnotes(rows, footnotes);

  return (
    <div
      data-testid={testId}
      className={cn(rows.length <= WHOLE_TABLE_ROWS && 'break-inside-avoid')}
    >
      <table className="w-full border-collapse text-sm">
        <colgroup>
          <col />
          {withNotes && <col className="w-[16mm]" />}
          {columns.map(column => (
            <col key={column} className="w-[34mm]" />
          ))}
        </colgroup>
        <thead className="table-header-group break-inside-avoid break-after-avoid text-xs">
          {over && (
            <tr>
              <th />
              {withNotes && <th />}
              <th colSpan={columns.length} className="ps-4 pb-1 text-center font-bold">
                {over}
              </th>
            </tr>
          )}
          <tr>
            <th />
            {withNotes && (
              <th className="pb-1 text-center font-bold" data-testid="note-heading">
                {noteCaption}
              </th>
            )}
            {columns.map(column => (
              <th key={column} className="ps-4 pb-1 text-center font-bold" data-heading="year">
                <div className="border-b border-gray-900">{column}</div>
              </th>
            ))}
          </tr>
          <tr>
            <th />
            {withNotes && <th />}
            {columns.map(column => (
              <th
                key={column}
                className="ps-4 pb-2 text-center font-normal"
                data-heading="currency"
              >
                {currency}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const classes = rowClasses(row.kind);
            return (
              <tr
                key={row.key}
                data-line-key={row.key}
                data-kind={row.kind}
                className={cn(rowBreakClasses(index, rows.length, row.kind), classes.row)}
              >
                <td className={cn('py-0.5 align-bottom', classes.label)}>
                  <bdi dir={textDirection(row.label, 'rtl')}>{row.label}</bdi>
                  {row.footnote && <sup className="ms-0.5">{row.footnote}</sup>}
                </td>
                {withNotes && (
                  <td className="text-center align-bottom font-normal" data-column="note">
                    {row.noteNumber}
                  </td>
                )}
                <Figure
                  column="current"
                  text={figureText(row.current)}
                  className={classes.figure}
                />
                {hasComparatives && (
                  <Figure column="prior" text={figureText(row.prior)} className={classes.figure} />
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {referenced.length > 0 && (
        <ul className="mt-3 text-xs" data-testid="footnotes">
          {referenced.map(footnote => (
            <li key={footnote.marker} className="break-inside-avoid">
              <sup className="me-1">{footnote.marker}</sup>
              <bdi dir={textDirection(footnote.text, 'rtl')}>{footnote.text}</bdi>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
