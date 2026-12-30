import { useState, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type {
  ReportSubCommentaryRow_records$data,
  ReportSubCommentaryRow_records$key,
} from '../../../relay/__generated__/ReportSubCommentaryRow_records.graphql.js';
import { asUrqlFragment } from '../../../relay/shared-fragment-data.js';
import { ToggleExpansionButton } from '../../common/index.js';
import { LedgerTable } from '../../ledger-table/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

const recordsFragment = graphql`
  fragment ReportSubCommentaryRow_records on ReportCommentarySubRecord @relay(plural: true) {
    financialEntity {
      id
      name
    }
    amount {
      formatted
    }
    ledgerRecords {
      ...sharedFragments_LedgerRecordsTableFields @relay(mask: false)
    }
  }
`;

type EntityRowProps = {
  record: ReportSubCommentaryRow_records$data[number];
};

const SubCommentaryEntityRow = ({ record }: EntityRowProps): ReactElement => {
  const [opened, setOpened] = useState(false);

  return (
    <>
      <TableRow>
        <TableCell>{record.financialEntity.name}</TableCell>
        <TableCell>
          <bdi dir="ltr">{record.amount.formatted}</bdi>
        </TableCell>
        <TableCell>
          {record.ledgerRecords?.length > 0 && (
            <ToggleExpansionButton toggleExpansion={setOpened} isExpanded={opened} />
          )}
        </TableCell>
      </TableRow>
      {opened && record.ledgerRecords && (
        <TableRow>
          <TableCell colSpan={99}>
            <div className="ms-8">
              <LedgerTable ledgerRecordsData={asUrqlFragment(record.ledgerRecords)} />
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};

type Props = {
  dataRow: (extendButton: ReactElement) => ReactElement;
  subCommentaryData: ReportSubCommentaryRow_records$key;
};

export const ReportSubCommentaryRow = ({ subCommentaryData, dataRow }: Props): ReactElement => {
  const [opened, setOpened] = useState(false);
  const records = useFragment(recordsFragment, subCommentaryData);

  const button = <ToggleExpansionButton toggleExpansion={setOpened} isExpanded={opened} />;

  return (
    <>
      {dataRow(button)}
      {opened && (
        <TableRow>
          <TableCell colSpan={99}>
            {/* Mantine's `striped`, whose selector was `> tbody > tr:nth-of-type(odd)`. The
                child combinators matter: these tables nest, and a descendant selector would
                stripe the inner table's rows from the outer table's rule as well. */}
            <Table className="ms-8 h-full w-full [&>tbody>tr:nth-child(odd)]:bg-gray-50">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Entity')}</TableHead>
                  <TableHead>{t('Amount')}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {records
                  .toSorted((a, b) => a.financialEntity.name.localeCompare(b.financialEntity.name))
                  .map(record => (
                    <SubCommentaryEntityRow key={record.financialEntity.id} record={record} />
                  ))}
                <TableRow>
                  <TableCell colSpan={8} />
                </TableRow>
              </TableBody>
            </Table>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};
