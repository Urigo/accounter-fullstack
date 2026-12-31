import type { ReactElement, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { createColumnHelper, type ColumnDef } from '@tanstack/react-table';
import type { TableFeaturesConfig } from '@/lib/table-features.js';
import { cn } from '@/lib/utils.js';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import type { AccountantStatus } from '../../../../gql/graphql.js';
import { formatStringifyAmount, formatTimelessDate } from '../../../../helpers/index.js';
import type { ChargeType } from '../../../../helpers/index.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import type { RecordsTable_records$data } from '../../../../relay/__generated__/RecordsTable_records.graphql.js';
import { DateCell } from '../../../charges/cells/date.js';
import { ChargeActionsMenu } from '../../../charges/charge-actions-menu.js';
import { FinancialEntityLink, Tooltip, UpdateAccountantStatus } from '../../../common/index.js';
import { Preview } from '../../../documents-table/cells/preview.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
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
  cumulativeAmount: number;
  /** After an action from the row's menu changed the charge. */
  onChargeChanged: (chargeId: string, detailsOpen: boolean) => void;
  /** After the charge was deleted: the report reads its lists again. */
  onChargeDeleted: () => void;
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
  return check && !check.isValid
    ? check.message
      ? serverText(check.message)
      : t('Allocation number missing')
    : null;
}

/**
 * The document's whole VAT in shekels, before any deduction. The server sends it as `localVat` for
 * a shekel document only; for a document in another currency it sends the VAT in that currency
 * (`foreignVat`), so this converts it at the rate the server used for the deductible VAT of the
 * same record. `foreign` is the VAT as written on the document, to show under the shekel amount.
 */
export function documentVatInShekels(
  record: Pick<
    VatReportRecordRow,
    'localVat' | 'foreignVat' | 'foreignVatAfterDeduction' | 'localVatAfterDeduction'
  >,
): { raw: number; formatted: string; foreign: string | null } | null {
  if (record.localVat) {
    return { raw: record.localVat.raw, formatted: record.localVat.formatted, foreign: null };
  }
  const { foreignVat, foreignVatAfterDeduction, localVatAfterDeduction } = record;
  if (!foreignVat || !foreignVatAfterDeduction?.raw || !localVatAfterDeduction) {
    return null;
  }
  const raw = foreignVat.raw * (localVatAfterDeduction.raw / foreignVatAfterDeduction.raw);
  return { raw, formatted: `₪ ${formatStringifyAmount(raw)}`, foreign: foreignVat.formatted };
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
    <div className="text-end rtl:text-start tabular-nums">
      <span className="whitespace-nowrap">
        <bdi dir="ltr">{value}</bdi>
      </span>
      {hint}
    </div>
  );
}

function shekelsHeader(title: string, description?: string): () => ReactElement {
  return function ShekelsHeader() {
    return (
      <span className="block text-end rtl:text-start" title={description}>
        {title}
      </span>
    );
  };
}

/** The original amount under a shekel amount, when the document is in another currency. */
function foreignHint(record: VatReportRecordRow): ReactNode {
  return record.amount.formatted.includes('₪') ? null : (
    <Hint>
      <bdi dir="ltr">{record.amount.formatted}</bdi>
    </Hint>
  );
}

const allColumns = columnHelper.columns([
  // The row's controls, in one cluster at its leading edge as on All Charges: select for merging,
  // open, approve, act. The rest of the row is data; clicking it also opens or closes the charge.
  columnHelper.display({
    id: 'controls',
    header: '',
    cell: info => {
      const { row } = info;
      const { data: record, side, mergeSelectedCharges, toggleMergeCharge } = row.original;
      const chargeId = record.charge.id;
      const isExpanded = row.getIsExpanded();
      return (
        <div className="flex items-center gap-1.5 border-e pe-2">
          <Checkbox
            className="border-gray-400"
            checked={mergeSelectedCharges.has(chargeId)}
            onCheckedChange={(): void => toggleMergeCharge(chargeId)}
            aria-label={t('Select the charge for merging')}
          />
          <Tooltip asChild content={isExpanded ? t('Collapse info') : t('Expand info')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={isExpanded ? t('Collapse info') : t('Expand info')}
              aria-expanded={isExpanded}
              onClick={(event): void => {
                event.stopPropagation();
                row.toggleExpanded();
              }}
              className="size-7"
            >
              <ChevronRight
                className={cn(
                  'size-4 transition-transform',
                  isExpanded ? 'rotate-90' : 'rtl:rotate-180',
                )}
              />
            </Button>
          </Tooltip>
          <UpdateAccountantStatus
            chargeId={chargeId}
            value={record.charge.accountantApproval as AccountantStatus}
            variant="segmented"
            // Once the status is set the charge is handled: close its details, as All Charges does.
            onStatusChange={(): void => row.toggleExpanded(false)}
          />
          <ChargeActionsMenu
            chargeId={chargeId}
            chargeType={record.charge.__typename as ChargeType}
            onChange={(): void => row.original.onChargeChanged(chargeId, row.getIsExpanded())}
            onDelete={row.original.onChargeDeleted}
            isIncome={side === 'income'}
          />
        </div>
      );
    },
  }),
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
  columnHelper.accessor(row => documentVatInShekels(row.data)?.raw ?? 0, {
    id: 'localVat',
    header: shekelsHeader(t('VAT ₪'), t('The VAT on the document')),
    cell: info => {
      const vat = documentVatInShekels(info.row.original.data);
      return (
        <Shekels
          value={vat?.formatted}
          hint={
            vat?.foreign ? (
              <Hint>
                <bdi dir="ltr">{vat.foreign}</bdi>
              </Hint>
            ) : null
          }
        />
      );
    },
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
              <Hint>
                <bdi dir="ltr">{record.foreignVatAfterDeduction.formatted}</bdi>
              </Hint>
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
]);

const COLUMN_IDS: Record<VatReportSide, string[]> = {
  income: [
    'controls',
    'document',
    'business',
    'documentSerial',
    'documentDate',
    'incomeLocalAmount',
    'incomeCumulativeAmount',
  ],
  expenses: [
    'controls',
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
  ],
};

/** The columns of one side of the report, in their order. */
// The columns keep their own value types in allColumns; a side's list only needs the common type.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
type RecordColumn = ColumnDef<TableFeaturesConfig, RecordsTableRowType, any>;

export const recordColumns: Record<VatReportSide, RecordColumn[]> = {
  income: COLUMN_IDS.income.map(id => (allColumns as RecordColumn[]).find(c => c.id === id)!),
  expenses: COLUMN_IDS.expenses.map(id => (allColumns as RecordColumn[]).find(c => c.id === id)!),
};
