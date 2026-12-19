import { PanelRightOpen } from 'lucide-react';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import type { RecordsTable_records$data } from '../../../../relay/__generated__/RecordsTable_records.graphql.js';
import {
  ChargeNavigateButton,
  FinancialEntityLink,
  ToggleMergeSelected,
} from '../../../common/index.js';
import { Button } from '../../../ui/button.js';
import { AccountantApproval } from '../cells/accountant-approval.js';
import { getRecordTypeName } from '../utils.js';

/** One record of the table, as `RecordsTable_records` reads it. */
export type VatReportRecordRow = RecordsTable_records$data[number];

/** Which list of the report a table shows: output VAT (income) or input VAT (expenses). */
export type VatReportSide = 'income' | 'expenses';

export type RecordsTableRowType = {
  data: VatReportRecordRow;
  toggleMergeCharge: (chargeId: string) => void;
  mergeSelectedCharges: Set<string>;
  /** Expenses only: the rounded VAT of this row and the rows above it. */
  cumulativeVat: number;
  /** Opens the row's charge in the side panel. */
  openCharge: (chargeId: string) => void;
  cumulativeAmount: number;
};

const columnHelper = createColumnHelper<TableFeaturesConfig, RecordsTableRowType>();

const allColumns = columnHelper.columns([
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.recordType;
    },
    {
      id: 'recordType',
      header: 'Record Type',
      cell: info => {
        const recordType = info.getValue();
        return <p>{`${getRecordTypeName(recordType)} (${recordType})`}</p>;
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.business?.name ?? '';
    },
    {
      id: 'business',
      header: 'Business',
      cell: info => {
        const record = info.row.original.data;
        return (
          <div className="flex flex-col gap-1">
            {record.business?.id ? (
              <FinancialEntityLink entity={record.business as NamedFinancialEntityRef} />
            ) : (
              <span>{record.business?.name}</span>
            )}
            {record.vatNumber && (
              <span className="text-[10px] text-gray-500">{record.vatNumber}</span>
            )}
          </div>
        );
      },
    },
  ),
  columnHelper.display({
    id: 'invoice',
    header: 'Invoice',
    cell: info => {
      const record = info.row.original.data;
      return record.image ? (
        <a href={record.image} target="_blank" rel="noreferrer">
          <img alt="missing img" src={record.image} height={48} width={48} />
        </a>
      ) : null;
    },
  }),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.documentSerial ?? '';
    },
    {
      id: 'documentSerial',
      header: 'Invoice Serial#',
      cell: info => {
        const record = info.row.original.data;
        return (
          <div className="flex flex-col">
            <span>{info.getValue()}</span>
            {record.allocationNumber && (
              <span className="text-xs">({record.allocationNumber})</span>
            )}
          </div>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.documentDate ?? '';
    },
    {
      id: 'documentDate',
      header: 'Invoice Date',
      cell: info => <span className="whitespace-nowrap">{info.getValue()}</span>,
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.chargeDate ?? '';
    },
    {
      id: 'chargeDate',
      header: 'Transaction Date',
      cell: info => <span className="whitespace-nowrap">{info.getValue()}</span>,
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.amount.raw ?? 0;
    },
    {
      id: 'amount',
      header: 'Amount',
      cell: info => {
        const record = info.row.original.data;
        return <span className="whitespace-nowrap">{record.amount.formatted}</span>;
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.taxReducedForeignAmount?.raw ?? 0;
    },
    {
      id: 'taxReducedForeignAmount',
      header: 'Amount',
      cell: info => {
        const record = info.row.original.data;
        return (
          <span className="whitespace-nowrap">{record.taxReducedForeignAmount?.formatted}</span>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.localAmount?.raw ?? 0;
    },
    {
      id: 'localAmount',
      header: 'Amount ₪',
      cell: info => {
        const record = info.row.original.data;
        return <span className="whitespace-nowrap">{record.localAmount?.formatted}</span>;
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.localVat?.raw ?? 0;
    },
    {
      id: 'localVat',
      header: 'VAT',
      cell: info => {
        const record = info.row.original.data;
        return <span className="whitespace-nowrap">{record.localVat?.formatted}</span>;
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.localVatAfterDeduction?.raw ?? 0;
    },
    {
      id: 'localVatAfterDeduction',
      header: 'VAT ₪',
      cell: info => {
        const record = info.row.original.data;
        return (
          <span className="whitespace-nowrap">{record.localVatAfterDeduction?.formatted}</span>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.foreignVatAfterDeduction?.raw ?? 0;
    },
    {
      id: 'foreignVatAfterDeduction',
      header: 'Actual VAT',
      cell: info => {
        const record = info.row.original.data;
        return (
          <span className="whitespace-nowrap">{record.foreignVatAfterDeduction?.formatted}</span>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.roundedLocalVatAfterDeduction?.raw ?? 0;
    },
    {
      id: 'roundedLocalVatAfterDeduction',
      header: 'Rounded VAT',
      cell: info => {
        const record = info.row.original.data;
        return (
          <span className="whitespace-nowrap">
            {record.roundedLocalVatAfterDeduction?.formatted}
          </span>
        );
      },
    },
  ),
  columnHelper.accessor(row => row.cumulativeVat, {
    id: 'cumulativeVat',
    header: 'Cumulative VAT',
    cell: info => (
      <span className="whitespace-nowrap">₪ {formatStringifyAmount(info.getValue(), 0)}</span>
    ),
  }),
  columnHelper.accessor(
    row => {
      const record = row.data;
      return record.taxReducedLocalAmount?.raw ?? 0;
    },
    {
      id: 'taxReducedLocalAmount',
      header: 'Amount without VAT ₪',
      cell: info => {
        const record = info.row.original.data;
        return <span className="whitespace-nowrap">{record.taxReducedLocalAmount?.formatted}</span>;
      },
    },
  ),
  columnHelper.accessor(row => row.cumulativeAmount, {
    id: 'cumulativeAmount',
    header: 'Cumulative Amount without VAT ₪',
    cell: info => (
      <span className="whitespace-nowrap">₪ {formatStringifyAmount(info.getValue(), 0)}</span>
    ),
  }),
  columnHelper.accessor(row => row.data.taxReducedLocalAmount?.raw ?? 0, {
    id: 'incomeLocalAmount',
    header: 'Amount ₪',
    cell: info => (
      <span className="whitespace-nowrap">
        {info.row.original.data.taxReducedLocalAmount?.formatted}
      </span>
    ),
  }),
  columnHelper.accessor(row => row.cumulativeAmount, {
    id: 'incomeCumulativeAmount',
    header: 'Cumulative Amount ₪',
    cell: info => (
      <span className="whitespace-nowrap">₪ {formatStringifyAmount(info.getValue(), 0)}</span>
    ),
  }),
  columnHelper.display({
    id: 'accountantApproval',
    header: 'Accountant Approval',
    cell: info => {
      const record = info.row.original.data;
      return <AccountantApproval data={record} />;
    },
  }),
  columnHelper.display({
    id: 'actions',
    header: 'Edit',
    cell: info => {
      const record = info.row.original.data;

      return (
        <div className="flex flex-col gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-7.5"
            title="Open the charge beside the report"
            aria-label="Open the charge beside the report"
            onClick={(): void => info.row.original.openCharge(record.charge.id)}
          >
            <PanelRightOpen className="size-5" />
          </Button>
          <ToggleMergeSelected
            toggleMergeSelected={(): void => info.row.original.toggleMergeCharge(record.charge.id)}
            mergeSelected={info.row.original.mergeSelectedCharges.has(record.charge.id)}
          />
          <ChargeNavigateButton chargeId={record.charge.id} />
        </div>
      );
    },
  }),
]);

const COLUMN_IDS: Record<VatReportSide, string[]> = {
  income: [
    'recordType',
    'business',
    'invoice',
    'documentSerial',
    'documentDate',
    'chargeDate',
    'taxReducedForeignAmount',
    'incomeLocalAmount',
    'incomeCumulativeAmount',
    'accountantApproval',
    'actions',
  ],
  expenses: [
    'recordType',
    'business',
    'invoice',
    'documentSerial',
    'documentDate',
    'chargeDate',
    'amount',
    'localAmount',
    'localVat',
    'localVatAfterDeduction',
    'foreignVatAfterDeduction',
    'roundedLocalVatAfterDeduction',
    'cumulativeVat',
    'taxReducedLocalAmount',
    'cumulativeAmount',
    'accountantApproval',
    'actions',
  ],
};

/** The columns of one side of the report, in their order. */
// The columns keep their own value types in allColumns; a side's list only needs the common type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RecordColumn = ColumnDef<TableFeaturesConfig, RecordsTableRowType, any>;

export const recordColumns: Record<VatReportSide, RecordColumn[]> = {
  income: COLUMN_IDS.income.map(id => (allColumns as RecordColumn[]).find(c => c.id === id)!),
  expenses: COLUMN_IDS.expenses.map(id => (allColumns as RecordColumn[]).find(c => c.id === id)!),
};
