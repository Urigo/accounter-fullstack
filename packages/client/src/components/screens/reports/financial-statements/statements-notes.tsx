import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { textDirection } from '../../../../helpers/text-direction.js';
import { cn } from '../../../../lib/utils.js';
import type { StatementsNotes_statements$key } from '../../../../relay/__generated__/StatementsNotes_statements.graphql.js';
import {
  boldRuns,
  isFigureCell,
  keepAbbreviationStops,
  leadsIntoNext,
  noteHeading,
  rowBreakClasses,
  rowClasses,
  WHOLE_TABLE_ROWS,
} from './document-format.js';
import { StatementTable } from './statement-table.js';

const notesFragment = graphql`
  fragment StatementsNotes_statements on FinancialStatements {
    year
    hasComparatives
    titles {
      note
      currency
    }
    footnotes {
      marker
      text
    }
    notes {
      key
      number
      title
      blocks {
        __typename
        ... on FinancialStatementsTextBlock {
          paragraphs
        }
        ... on FinancialStatementsTableBlock {
          columns
          tableRows
          totalRow
          headerGroups {
            label
            span
          }
        }
        ... on FinancialStatementsBreakdownBlock {
          rows {
            ...StatementTable_rows
          }
          total {
            ...StatementTable_rows
          }
        }
      }
    }
  }
`;

const isTable = (blockType: string | undefined): boolean =>
  blockType === 'FinancialStatementsTableBlock' ||
  blockType === 'FinancialStatementsBreakdownBlock';

/**
 * A paragraph of a note's text. It is plain text: only `**…**` is read, as bold, and built as
 * elements, so nothing a person typed is ever taken for markup. A paragraph with any Hebrew is
 * right to left whatever it starts with, as the document is, so one that opens with a Latin word
 * or a number still reads from the right, and the full stop of a Latin abbreviation stays after
 * it. A paragraph all in English is left to right. A sub-heading, a line that ends with a colon
 * and the paragraph over a table (`overTable`) are not left at the foot of a printed page without
 * what is under them.
 */
function NoteParagraph({ text, overTable }: { text: string; overTable: boolean }): ReactElement {
  return (
    <p
      dir={textDirection(text, 'rtl')}
      className={cn(
        'whitespace-pre-line text-justify',
        (overTable || leadsIntoNext(text)) && 'break-after-avoid',
      )}
    >
      {boldRuns(keepAbbreviationStops(text)).map((run, at) =>
        // A run has no identity but its place
        // oxlint-disable-next-line react/no-array-index-key
        run.bold ? <strong key={at}>{run.text}</strong> : run.text,
      )}
    </p>
  );
}

/**
 * The notes of the financial statements, numbered as the server numbered them: each with its
 * texts, the tables a person typed and the breakdowns of the items it details.
 */
export function StatementsNotes({ data }: { data: StatementsNotes_statements$key }): ReactElement {
  const { year, hasComparatives, titles, footnotes, notes } = useFragment(notesFragment, data);

  return (
    // Blocks, not flex boxes: a long note flows over as many printed pages as it needs, and its
    // heading stays with the start of what is under it.
    <div className="space-y-6">
      {notes.map(note => (
        <section key={note.key} data-testid={`note-${note.key}`} className="space-y-2">
          <h3 className="break-after-avoid font-bold underline underline-offset-2">
            {noteHeading(titles.note, note.number)}
            <bdi dir={textDirection(note.title, 'rtl')}>{note.title}</bdi>
          </h3>
          {note.blocks.map((block, index) => {
            switch (block.__typename) {
              case 'FinancialStatementsTextBlock':
                return (
                  <div key={index} data-block="text" className="space-y-2">
                    {block.paragraphs.map((paragraph, at) => (
                      <NoteParagraph
                        key={at}
                        text={paragraph}
                        overTable={
                          at === block.paragraphs.length - 1 &&
                          isTable(note.blocks[index + 1]?.__typename)
                        }
                      />
                    ))}
                  </div>
                );
              case 'FinancialStatementsTableBlock':
                return (
                  <table
                    key={index}
                    data-block="table"
                    className={cn(
                      'w-full border-collapse border border-gray-900 text-sm',
                      block.tableRows.length <= WHOLE_TABLE_ROWS && 'break-inside-avoid',
                    )}
                  >
                    <thead className="table-header-group break-inside-avoid break-after-avoid">
                      {block.headerGroups.length > 0 && (
                        <tr data-header-level="groups">
                          {block.headerGroups.map((group, at) => (
                            <th
                              key={at}
                              colSpan={group.span}
                              className="border border-gray-900 px-2 py-1 text-center"
                            >
                              <bdi dir={textDirection(group.label, 'rtl')}>{group.label}</bdi>
                            </th>
                          ))}
                        </tr>
                      )}
                      <tr>
                        {block.columns.map((column, at) => (
                          <th key={at} className="border border-gray-900 px-2 py-1 text-start">
                            <bdi dir={textDirection(column, 'rtl')}>{column}</bdi>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.tableRows.map((cells, rowAt) => {
                        // The last row of a table that has a total: bold under a rule, as the
                        // totals of the statements
                        const total = block.totalRow && rowAt === block.tableRows.length - 1;
                        return (
                          <tr
                            key={rowAt}
                            data-total-row={total || undefined}
                            className={cn(
                              rowBreakClasses(
                                rowAt,
                                block.tableRows.length,
                                total ? 'TOTAL' : undefined,
                              ),
                              total && rowClasses('TOTAL').row,
                            )}
                          >
                            {cells.map((cell, at) => (
                              <td
                                key={at}
                                className={cn(
                                  'border border-gray-900 px-2 py-1',
                                  total && 'border-t-2 border-b-4 [border-bottom-style:double]',
                                )}
                              >
                                {isFigureCell(cell) ? (
                                  // Left to right inside the cell, which keeps its side
                                  <bdi dir="ltr" data-figure>
                                    {cell}
                                  </bdi>
                                ) : (
                                  <bdi dir={textDirection(cell, 'rtl')}>{cell}</bdi>
                                )}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              case 'FinancialStatementsBreakdownBlock':
                return (
                  <div key={index} data-block="breakdown">
                    <StatementTable
                      testId={`breakdown-${note.key}-${index}`}
                      rows={[...block.rows, block.total]}
                      layout="plain"
                      year={year}
                      hasComparatives={hasComparatives}
                      noteCaption={titles.note}
                      currency={titles.currency}
                      footnotes={footnotes}
                    />
                  </div>
                );
              default:
                return null;
            }
          })}
        </section>
      ))}
    </div>
  );
}
