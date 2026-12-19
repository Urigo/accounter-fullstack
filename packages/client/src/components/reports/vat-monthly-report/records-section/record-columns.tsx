import type { ReactElement, ReactNode } from 'react';
import { PanelRightOpen } from 'lucide-react';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import { cn } from '@/lib/utils.js';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { formatStringifyAmount, formatTimelessDate } from '../../../../helpers/index.js';
import { t } from '../../../../i18n/index.js';
import type { RecordsTable_records$data } from '../../../../relay/__generated__/RecordsTable_records.graphql.js';
import { DateCell } from '../../../charges/cells/date.js';
import {
  ChargeNavigateButton,
  FinancialEntityLink,
  ToggleMergeSelected,
  Tooltip,
} from '../../../common/index.js';
import { Preview } from '../../../documents-table/cells/preview.js';
import { Button } from '../../../ui/button.js';
import { AccountantApproval } from '../cells/accountant-approval.js';
import { getRecordTypeName } from '../utils.js';

/** One record of the table, as `RecordsTable_records` reads it. */
export type VatReportRecordRow = RecordsTable_records$data[number];

/** Which list of the report a table shows: output VAT (income) or input VAT (expenses). */
export type VatReportSide = 'income' | 'expenses';

export type RecordsTableRowType = {
  data: VatReportRecordRow;
  side: VatReportSide;
  toggleMergeCharge: (chargeId: string) => void;
  mergeSelectedCharges: Set<string>;
  /** Expenses only: the rounded VAT of this row and the rows above it. */
  cumulativeVat: number;
  /** Opens the row's charge in the side panel. */
  openCharge: (chargeId: string) => void;
  cumulativeAmount: number;
};

/**
 * Whether the PCN874 file needs this record's counterparty VAT number. A regular input invoice
 * without one is filed as 999999999 (`getVatIdForTransaction` in the server's `pcn.helper.ts`), so
 * the report flags it; the other record types are filed without a VAT number or with a fixed one.
 */
export function needsVatNumber(record: Pick<VatReportRecordRow, 'recordType' | 'vatNumber'>) {
  return record.recordType === 'T' && !record.vatNumber;
}

/** The server's verdict on the document's allocation number, when it failed. */
export function allocationProblem(record: Pick<VatReportRecordRow, 'document'>): string | null {
  const check = record.document?.validation?.allocationValidation;
  return check && !check.isValid ? (check.message ?? t('Allocation number missing')) : null;
}

const columnHelper = createColumnHelper<TableFeaturesConfig, RecordsTableRowType>();

/** A small line under a cell's main value. */
function Hint({ children, error }: { children: ReactNode; error?: boolean }): ReactElement {
  return (
    <span
      className={cn(
        'block text-[11px] leading-tight whitespace-nowrap',
        error ? 'font-medium text-red-600' : 'text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

/** A shekel amount, right-aligned; `hint` is a line under it. */
function Shekels({ value, hint }: { value?: string | null; hint?: ReactNode }): ReactElement {
  return (
    <div className="text-end tabular-nums">
      <span className="whitespace-nowrap">{value}</span>
      {hint}
    </div>
  );
}

function shekelsHeader(title: string, description?: string): () => ReactElement {
  return function ShekelsHeader() {
    return (
      <span className="block text-end" title={description}>
        {title}
      </span>
    );
  };
}

/** The original amount under a shekel amount, when the document is in another currency. */
function foreignHint(record: VatReportRecordRow): ReactNode {
  return record.amount.formatted.includes('₪') ? null : <Hint>{record.amount.formatted}</Hint>;
}

const allColumns = columnHelper.columns([
  columnHelper.display({
    id: 'document',
    header: t('Doc'),
    cell: info => {
      const record = info.row.original.data;
      return (
        <div className="flex items-center gap-1.5">
          <Tooltip content={`${getRecordTypeName(record.recordType)} (${record.recordType})`}>
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-[10px] font-semibold text-muted-foreground">
              {record.recordType}
            </span>
          </Tooltip>
          <Preview
            document={{ image: record.document?.image ?? record.image ?? null }}
            className="h-10 w-8"
          />
        </div>
      );
    },
  }),
  columnHelper.accessor(row => row.data.business?.name ?? '', {
    id: 'business',
    header: t('Business'),
    cell: info => {
      const record = info.row.original.data;
      return (
        <div className="min-w-32">
          {record.business?.id ? (
            <FinancialEntityLink entity={record.business as NamedFinancialEntityRef} />
          ) : (
            <span>{record.business?.name}</span>
          )}
          {record.vatNumber ? (
            <Hint>{record.vatNumber}</Hint>
          ) : info.row.original.side === 'expenses' && needsVatNumber(record) ? (
            <Tooltip
              content={t(
                "A regular input invoice is filed with the supplier's VAT number; without one it is filed as 999999999. Set it on the business.",
              )}
            >
              <span>
                <Hint error>{t('No VAT number')}</Hint>
              </span>
            </Tooltip>
          ) : null}
        </div>
      );
    },
  }),
  columnHelper.accessor(row => row.data.documentSerial ?? '', {
    id: 'documentSerial',
    header: t('Serial'),
    cell: info => {
      const record = info.row.original.data;
      const problem = allocationProblem(record);
      return (
        <div>
          <span className="whitespace-nowrap">{info.getValue()}</span>
          {record.allocationNumber ? (
            <Hint>{t('Alloc. {number}', { number: record.allocationNumber })}</Hint>
          ) : problem ? (
            <Tooltip content={problem}>
              <span>
                <Hint error>{t('No allocation number')}</Hint>
              </span>
            </Tooltip>
          ) : null}
        </div>
      );
    },
  }),
  columnHelper.accessor(row => row.data.documentDate ?? '', {
    id: 'documentDate',
    header: t('Date'),
    cell: info => {
      const record = info.row.original.data;
      return (
        <div className="whitespace-nowrap">
          <DateCell date={record.documentDate ?? undefined} />
          {record.chargeDate && record.chargeDate !== record.documentDate && (
            <Tooltip content={t("The charge's transaction date")}>
              <span>
                <Hint>{t('Paid {date}', { date: formatTimelessDate(record.chargeDate) })}</Hint>
              </span>
            </Tooltip>
          )}
        </div>
      );
    },
  }),

  // Income: the two amounts the report adds up.
  columnHelper.accessor(row => row.data.taxReducedLocalAmount?.raw ?? 0, {
    id: 'incomeLocalAmount',
    header: shekelsHeader(t('Amount ₪')),
    cell: info => {
      const record = info.row.original.data;
      return <Shekels value={record.taxReducedLocalAmount?.formatted} hint={foreignHint(record)} />;
    },
  }),
  columnHelper.accessor(row => row.cumulativeAmount, {
    id: 'incomeCumulativeAmount',
    header: shekelsHeader(t('Cumulative ₪')),
    cell: info => <Shekels value={`₪ ${formatStringifyAmount(info.getValue(), 0)}`} />,
  }),

  // Expenses: every shekel amount, in the order of the tax authority's input VAT table.
  columnHelper.accessor(row => row.data.taxReducedLocalAmount?.raw ?? 0, {
    id: 'taxReducedLocalAmount',
    header: shekelsHeader(t('Before VAT ₪'), t('The amount without VAT, as filed')),
    cell: info => <Shekels value={info.row.original.data.taxReducedLocalAmount?.formatted} />,
  }),
  columnHelper.accessor(row => row.data.localVat?.raw ?? 0, {
    id: 'localVat',
    header: shekelsHeader(t('VAT ₪'), t('The VAT on the document')),
    cell: info => <Shekels value={info.row.original.data.localVat?.formatted} />,
  }),
  columnHelper.accessor(row => row.data.localVatAfterDeduction?.raw ?? 0, {
    id: 'localVatAfterDeduction',
    header: shekelsHeader(t('Deductible ₪'), t('The part of the VAT that may be deducted')),
    cell: info => {
      const record = info.row.original.data;
      return (
        <Shekels
          value={record.localVatAfterDeduction?.formatted}
          hint={
            record.foreignVatAfterDeduction &&
            !record.foreignVatAfterDeduction.formatted.includes('₪') ? (
              <Hint>{record.foreignVatAfterDeduction.formatted}</Hint>
            ) : null
          }
        />
      );
    },
  }),
  columnHelper.accessor(row => row.data.roundedLocalVatAfterDeduction?.raw ?? 0, {
    id: 'roundedLocalVatAfterDeduction',
    header: shekelsHeader(
      t('Filed VAT ₪'),
      t('The deductible VAT rounded to whole shekels, as filed'),
    ),
    cell: info => (
      <Shekels value={info.row.original.data.roundedLocalVatAfterDeduction?.formatted} />
    ),
  }),
  columnHelper.accessor(row => row.data.localAmount?.raw ?? 0, {
    id: 'localAmount',
    header: shekelsHeader(t('Total ₪'), t('The document total with VAT')),
    cell: info => {
      const record = info.row.original.data;
      return <Shekels value={record.localAmount?.formatted} hint={foreignHint(record)} />;
    },
  }),
  columnHelper.accessor(row => row.cumulativeAmount, {
    id: 'cumulativeAmount',
    header: shekelsHeader(t('Cum. before VAT ₪'), t('Before VAT, this row and the rows above it')),
    cell: info => <Shekels value={`₪ ${formatStringifyAmount(info.getValue(), 0)}`} />,
  }),
  columnHelper.accessor(row => row.cumulativeVat, {
    id: 'cumulativeVat',
    header: shekelsHeader(t('Cum. VAT ₪'), t('Filed VAT, this row and the rows above it')),
    cell: info => <Shekels value={`₪ ${formatStringifyAmount(info.getValue(), 0)}`} />,
  }),

  columnHelper.display({
    id: 'accountantApproval',
    header: t('Approval'),
    cell: info => <AccountantApproval data={info.row.original.data} />,
  }),
  columnHelper.display({
    id: 'actions',
    header: '',
    cell: info => {
      const record = info.row.original.data;
      return (
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            title={t('Open the charge beside the report')}
            aria-label={t('Open the charge beside the report')}
            onClick={(): void => info.row.original.openCharge(record.charge.id)}
          >
            <PanelRightOpen className="size-4" />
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
    'document',
    'business',
    'documentSerial',
    'documentDate',
    'incomeLocalAmount',
    'incomeCumulativeAmount',
    'accountantApproval',
    'actions',
  ],
  expenses: [
    'document',
    'business',
    'documentSerial',
    'documentDate',
    'taxReducedLocalAmount',
    'localVat',
    'localVatAfterDeduction',
    'roundedLocalVatAfterDeduction',
    'localAmount',
    'cumulativeAmount',
    'cumulativeVat',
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
