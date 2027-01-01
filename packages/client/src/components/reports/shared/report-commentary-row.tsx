import { useState, type ReactElement, type ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { ReportCommentaryRow_commentary$key } from '../../../relay/__generated__/ReportCommentaryRow_commentary.graphql.js';
import { ToggleExpansionButton } from '../../common/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ReportSubCommentaryRow } from './report-sub-commentary-row.js';

const commentaryFragment = graphql`
  fragment ReportCommentaryRow_commentary on ReportCommentary {
    records {
      sortCode {
        id
        key
        name
      }
      amount {
        formatted
      }
      records {
        ...ReportSubCommentaryRow_records
      }
    }
  }
`;

type Props = {
  dataRow: (extendButton: ReactElement | null) => ReactElement;
  commentaryData: ReportCommentaryRow_commentary$key;
  /** What the row means, shown above its records; a row that has one opens without records too */
  explanation?: ReactNode;
};

export const ReportCommentaryRow = ({
  commentaryData,
  dataRow,
  explanation,
}: Props): ReactElement => {
  const [opened, setOpened] = useState(false);
  const { records } = useFragment(commentaryFragment, commentaryData);

  const button =
    records.length || explanation ? (
      <ToggleExpansionButton toggleExpansion={setOpened} isExpanded={opened} />
    ) : null;

  return (
    <>
      {dataRow(button)}
      {opened && (
        <TableRow>
          <TableCell colSpan={99}>
            {explanation}
            {records.length > 0 && (
              /* Mantine's `striped`, whose selector was `> tbody > tr:nth-of-type(odd)`. The
                child combinators matter: these tables nest, and a descendant selector would
                stripe the inner table's rows from the outer table's rule as well. */
              <Table className="ms-8 h-full w-full [&>tbody>tr:nth-child(odd)]:bg-gray-50">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Sort Code')}</TableHead>
                    <TableHead>{t('Amount')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records
                    .toSorted((a, b) => a.sortCode.key - b.sortCode.key)
                    .map(record => (
                      <ReportSubCommentaryRow
                        key={record.sortCode.key}
                        dataRow={button => (
                          <TableRow key={record.sortCode.key}>
                            <TableCell>
                              {record.sortCode.key} - {record.sortCode.name}
                            </TableCell>
                            <TableCell>
                              <bdi dir="ltr">{record.amount.formatted}</bdi>
                            </TableCell>
                            <TableCell>{button}</TableCell>
                          </TableRow>
                        )}
                        subCommentaryData={record.records}
                      />
                    ))}
                  <TableRow>
                    <TableCell colSpan={8} />
                  </TableRow>
                </TableBody>
              </Table>
            )}
          </TableCell>
        </TableRow>
      )}
    </>
  );
};
