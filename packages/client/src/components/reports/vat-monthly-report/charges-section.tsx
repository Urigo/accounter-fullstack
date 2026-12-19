import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { OnChangeFn, RowSelectionState } from '@tanstack/react-table';
import { Card } from '@/components/ui/card.js';
import type { ChargeRows_charges$data } from '../../../relay/__generated__/ChargeRows_charges.graphql.js';
import type { ChargeRowsTable_charges$key } from '../../../relay/__generated__/ChargeRowsTable_charges.graphql.js';
import { ChargeRowsTable } from '../../../relay/all-charges/charge-rows-table.js';
import { Badge } from '../../ui/badge.js';
import { matchesVatReportRowFilter, type VatReportRowFilter } from './utils.js';

export type ChargesSectionProps = {
  rowSelection: RowSelectionState;
  onRowSelectionChange: OnChangeFn<RowSelectionState>;
  /** The report changed under a list (a charge deleted): read it again. */
  onReportChanged: () => void;
  /** The screen's search and approval filter. */
  rowFilter: VatReportRowFilter;
};

/**
 * A titled part of the report that opens and closes. `count` is shown beside the title when it is
 * known; `onIntent` runs when the pointer reaches the title of a closed section, so a lazy section
 * can start its query before the click.
 */
export function ReportSection({
  id,
  title,
  description,
  count,
  defaultOpen,
  tone = 'default',
  onIntent,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  count?: number | null;
  defaultOpen: boolean;
  tone?: 'default' | 'warning' | 'success';
  onIntent?: () => void;
  children: () => ReactNode;
}): ReactElement {
  const [isOpened, setIsOpened] = useState(defaultOpen);
  const Chevron = isOpened ? ChevronDown : ChevronRight;
  return (
    <Card id={id} className="scroll-mt-4 p-6">
      <button
        type="button"
        className="flex w-full items-start gap-2 text-start"
        aria-expanded={isOpened}
        onClick={(): void => setIsOpened(open => !open)}
        onPointerEnter={isOpened ? undefined : onIntent}
        onFocus={isOpened ? undefined : onIntent}
      >
        <Chevron
          className={`mt-1 size-5 shrink-0 text-muted-foreground ${isOpened ? '' : 'rtl:rotate-180'}`}
        />
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-2 text-lg font-semibold">
            {title}
            {count != null && (
              <Badge
                variant={tone === 'warning' && count > 0 ? 'destructive' : 'secondary'}
                className={tone === 'success' && count > 0 ? 'bg-green-100 text-green-800' : ''}
              >
                {count}
              </Badge>
            )}
          </span>
          {description && (
            <span className="text-sm font-normal text-muted-foreground">{description}</span>
          )}
        </span>
      </button>
      {isOpened && <div className="mt-4">{children()}</div>}
    </Card>
  );
}

/** A charge passes the screen's filter by its counterparty, description or tags. */
export function useChargeRowFilter(
  rowFilter: VatReportRowFilter,
): ((charge: ChargeRows_charges$data[number]) => boolean) | undefined {
  return useMemo(
    () =>
      rowFilter.search.trim() || rowFilter.onlyNotApproved
        ? (charge: ChargeRows_charges$data[number]): boolean =>
            matchesVatReportRowFilter(rowFilter, charge.accountantApproval, [
              charge.counterparty?.name,
              charge.userDescription,
              ...charge.tags.map(tag => tag.name),
            ])
        : undefined,
    [rowFilter],
  );
}

/** The charges of a list, as the All Charges rows. */
export function ChargesList({
  charges,
  showExport,
  rowSelection,
  onRowSelectionChange,
  onReportChanged,
  rowFilter,
}: ChargesSectionProps & {
  charges: ChargeRowsTable_charges$key;
  showExport?: boolean;
}): ReactElement {
  const filter = useChargeRowFilter(rowFilter);
  const onListChanged = useCallback(() => onReportChanged(), [onReportChanged]);
  return (
    <ChargeRowsTable
      charges={charges}
      rowSelection={rowSelection}
      onRowSelectionChange={onRowSelectionChange}
      onListChanged={onListChanged}
      showExport={showExport}
      rowFilter={filter}
    />
  );
}
