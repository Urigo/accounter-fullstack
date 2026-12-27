import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import type { StatementsNotes_statements$key } from '../../../../relay/__generated__/StatementsNotes_statements.graphql.js';
import { noteHeading } from './document-format.js';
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

/**
 * The notes of the financial statements, numbered as the server numbered them: each with its
 * texts, the tables a person typed and the breakdowns of the items it details.
 */
export function StatementsNotes({ data }: { data: StatementsNotes_statements$key }): ReactElement {
  const { year, hasComparatives, titles, footnotes, notes } = useFragment(notesFragment, data);

  return (
    <div className="flex flex-col gap-6">
      {notes.map(note => (
        <section key={note.key} data-testid={`note-${note.key}`} className="flex flex-col gap-2">
          <h3 className="break-after-avoid font-bold underline underline-offset-2">
            {noteHeading(titles.note, note.number, note.title)}
          </h3>
          {note.blocks.map((block, index) => {
            switch (block.__typename) {
              case 'FinancialStatementsTextBlock':
                return (
                  <div key={index} data-block="text" className="flex flex-col gap-2">
                    {block.paragraphs.map((paragraph, at) => (
                      <p key={at} className="whitespace-pre-line text-justify">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                );
              case 'FinancialStatementsTableBlock':
                return (
                  <table
                    key={index}
                    data-block="table"
                    className="w-full border-collapse border border-gray-900 text-sm"
                  >
                    <thead>
                      <tr>
                        {block.columns.map((column, at) => (
                          <th key={at} className="border border-gray-900 px-2 py-1 text-start">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.tableRows.map((cells, rowAt) => (
                        <tr key={rowAt} className="break-inside-avoid">
                          {cells.map((cell, at) => (
                            <td key={at} className="border border-gray-900 px-2 py-1">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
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
