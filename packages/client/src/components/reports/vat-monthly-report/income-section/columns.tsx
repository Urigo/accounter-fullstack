import { createColumnHelper } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import type { IncomeTable_report$data } from '../../../../relay/__generated__/IncomeTable_report.graphql.js';
import {
  ChargeNavigateButton,
  FinancialEntityLink,
  ToggleExpansionButton,
  ToggleMergeSelected,
} from '../../../common/index.js';
import { AccountantApproval } from '../cells/accountant-approval.js';
import { getRecordTypeName } from '../utils.js';

/** One record of the table, as `IncomeTable_report` reads it. */
export type IncomeRecord = IncomeTable_report$data['income'][number];

export type IncomeTableRowType = {
  data: IncomeRecord;
  toggleMergeCharge: (chargeId: string) => void;
  mergeSelectedCharges: Set<string>;
  cumulativeAmount: number;
};

const columnHelper = createColumnHelper<TableFeaturesConfig, IncomeTableRowType>();

export const columns = columnHelper.columns([
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.recordType;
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
      const income = row.data;
      return income.business?.name ?? '';
    },
    {
      id: 'business',
      header: 'Business',
      cell: info => {
        const income = info.row.original.data;
        return (
          <div className="flex flex-col gap-1">
            {income.business?.id ? (
              <FinancialEntityLink entity={income.business as NamedFinancialEntityRef} />
            ) : (
              <span>{income.business?.name}</span>
            )}
            {income.vatNumber && (
              <span className="text-[10px] text-gray-500">{income.vatNumber}</span>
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
      const income = info.row.original.data;
      return income.image ? (
        <a href={income.image} target="_blank" rel="noreferrer">
          <img alt="missing img" src={income.image} height={48} width={48} />
        </a>
      ) : null;
    },
  }),
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.documentSerial ?? '';
    },
    {
      id: 'documentSerial',
      header: 'Invoice Serial#',
      cell: info => {
        const income = info.row.original.data;
        return (
          <div className="flex flex-col">
            <span>{info.getValue()}</span>
            {income.allocationNumber && (
              <span className="text-xs">({income.allocationNumber})</span>
            )}
          </div>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.documentDate ?? '';
    },
    {
      id: 'documentDate',
      header: 'Invoice Date',
      cell: info => <span className="whitespace-nowrap">{info.getValue()}</span>,
    },
  ),
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.chargeDate ?? '';
    },
    {
      id: 'chargeDate',
      header: 'Transaction Date',
      cell: info => <span className="whitespace-nowrap">{info.getValue()}</span>,
    },
  ),
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.taxReducedForeignAmount?.raw ?? 0;
    },
    {
      id: 'amount',
      header: 'Amount',
      cell: info => {
        const income = info.row.original.data;
        return (
          <span className="whitespace-nowrap">{income.taxReducedForeignAmount?.formatted}</span>
        );
      },
    },
  ),
  columnHelper.accessor(
    row => {
      const income = row.data;
      return income.taxReducedLocalAmount?.raw ?? 0;
    },
    {
      id: 'localAmount',
      header: 'Amount ₪',
      cell: info => {
        const income = info.row.original.data;
        return <span className="whitespace-nowrap">{income.taxReducedLocalAmount?.formatted}</span>;
      },
    },
  ),
  columnHelper.accessor(row => row.cumulativeAmount, {
    id: 'cumulativeAmount',
    header: 'Cumulative Amount ₪',
    cell: info => (
      <span className="whitespace-nowrap">₪ {formatStringifyAmount(info.getValue(), 0)}</span>
    ),
  }),
  columnHelper.display({
    id: 'accountantApproval',
    header: 'Accountant Approval',
    cell: info => {
      const income = info.row.original.data;
      return <AccountantApproval data={income} />;
    },
  }),
  columnHelper.display({
    id: 'actions',
    header: 'Edit',
    cell: info => {
      const income = info.row.original.data;

      return (
        <div className="flex flex-col gap-2">
          <ToggleExpansionButton
            toggleExpansion={() => info.row.toggleExpanded()}
            isExpanded={info.row.getIsExpanded()}
          />
          <ToggleMergeSelected
            toggleMergeSelected={(): void => info.row.original.toggleMergeCharge(income.chargeId)}
            mergeSelected={info.row.original.mergeSelectedCharges.has(income.chargeId)}
          />
          <ChargeNavigateButton chargeId={income.chargeId} />
        </div>
      );
    },
  }),
]);
