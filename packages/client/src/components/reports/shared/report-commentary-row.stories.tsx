import type { ReactElement } from 'react';
import { RelayEnvironmentProvider } from 'react-relay';
import {
  createOperationDescriptor,
  Environment,
  Network,
  RecordSource,
  Store,
} from 'relay-runtime';
import type { Meta, StoryObj } from '@storybook/react-vite';
import profitAndLossReportQuery, {
  type ProfitAndLossReportQuery$data,
} from '../../../relay/__generated__/ProfitAndLossReportQuery.graphql.js';
import type { ReportCommentaryRow_commentary$key } from '../../../relay/__generated__/ReportCommentaryRow_commentary.graphql.js';
import { getDataID } from '../../../relay/environment.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { ReportCommentaryRow } from './report-commentary-row.js';

const COMMENTARY = {
  records: [
    {
      sortCode: { id: 'sc-800', key: 800, name: 'Software subscriptions' },
      amount: { formatted: '₪42,500.00' },
      records: [
        {
          financialEntity: { __typename: 'LtdFinancialEntity', id: 'fe-1', name: 'Vercel' },
          amount: { formatted: '₪18,200.00' },
          ledgerRecords: [],
        },
        {
          financialEntity: {
            __typename: 'LtdFinancialEntity',
            id: 'fe-2',
            name: 'Amazon Web Services',
          },
          amount: { formatted: '₪24,300.00' },
          ledgerRecords: [],
        },
      ],
    },
    {
      sortCode: { id: 'sc-910', key: 910, name: 'Travel' },
      amount: { formatted: '₪9,140.00' },
      records: [
        {
          financialEntity: {
            __typename: 'LtdFinancialEntity',
            id: 'fe-3',
            name: 'United Airlines',
          },
          amount: { formatted: '₪9,140.00' },
          ledgerRecords: [],
        },
      ],
    },
  ],
};

const environment = new Environment({
  getDataID,
  network: Network.create(() => {
    throw new Error('A story does not fetch');
  }),
  store: new Store(new RecordSource()),
});

/** Puts the commentary in the store as the report's query would, and gives the key to read it by. */
function storedCommentary(): ReportCommentaryRow_commentary$key {
  const operation = createOperationDescriptor(profitAndLossReportQuery, {
    reportYear: 2025,
    referenceYears: [],
  });
  environment.commitPayload(operation, {
    profitAndLossReport: {
      id: 'report',
      report: { id: 'year', year: 2025, revenue: { ...COMMENTARY, amount: { formatted: '' } } },
      reference: [],
    },
  });
  environment.retain(operation);
  const { profitAndLossReport } = environment.lookup(operation.fragment)
    .data as unknown as ProfitAndLossReportQuery$data;
  return profitAndLossReport.report.revenue;
}

const commentary = storedCommentary();

/**
 * The commentary drill-down shared by the profit-and-loss and tax reports, moved off
 * Mantine's `Table`. It is the only nested table in `reports/` and the only `striped` one, so
 * it is where the zebra rows and the inner table's own header are worth looking at.
 *
 * Expand the outer row, then a sort-code row, to reach the sub-commentary table.
 */
function Harness(): ReactElement {
  return (
    <RelayEnvironmentProvider environment={environment}>
      <div className="p-4">
        <Table className="text-base">
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            <ReportCommentaryRow
              commentaryData={commentary}
              dataRow={button => (
                <TableRow>
                  <TableCell>Research & Development</TableCell>
                  <TableCell>₪51,640.00</TableCell>
                  <TableCell>{button}</TableCell>
                </TableRow>
              )}
            />
          </TableBody>
        </Table>
      </div>
    </RelayEnvironmentProvider>
  );
}

const meta = {
  title: 'Reports/ReportCommentaryRow',
  component: Harness,
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
