import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { ChevronDown } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import {
  flexRender,
  useTable,
  type ColumnFiltersState,
  type SortingState,
} from '@tanstack/react-table';
import type { ChargeType } from '@/helpers/charges.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { tableFeaturesConfig } from '@/lib/table-features.js';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import type {
  ChargeMatches_matches$data,
  ChargeMatches_matches$key,
} from '../../relay/__generated__/ChargeMatches_matches.graphql.js';
import { MergeChargesButton } from '../common/index.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { ChargeMatchesRow } from './charge-matches-row.js';
import { columns } from './columns.js';

const matchesFragment = graphql`
  fragment ChargeMatches_matches on ChargeMatch @relay(plural: true) {
    charge {
      id
      __typename
      minEventDate
      minDebitDate
      minDocumentsDate
      totalAmount {
        raw
        formatted
      }
      vat {
        raw
        formatted
      }
      counterparty {
        __typename
        name
        id
      }
      userDescription
      tags {
        id
        name
        namePath
      }
      taxCategory {
        id
        name
      }
    }
    confidenceScore
    reasons
  }
`;

export interface ChargeMatchRow {
  id: string;
  confidenceScore: number;
  reasons: readonly string[];
  type: ChargeType;
  date?: TimelessDateString;
  amountRaw?: number;
  amountFormatted?: string;
  vatAmountRaw?: number;
  vatAmountFormatted?: string;
  business?: NamedFinancialEntityRef;
  description?: string;
  tags: Array<{
    id: string;
    name: string;
    namePath?: readonly string[];
  }>;
  taxCategoryId?: string;
  taxCategoryName?: string;
  selectCharge: (id: string | null) => void;
  isSelected: boolean;
}

function convertChargeMatchFragmentToTableRow(
  match: ChargeMatches_matches$data[number],
  selectCharge: (id: string | null) => void,
  selectedChargeId: string | null,
): ChargeMatchRow {
  const rawDate =
    match.charge.minDocumentsDate ||
    match.charge.minEventDate ||
    match.charge.minDebitDate ||
    undefined;
  return {
    id: match.charge.id,
    confidenceScore: match.confidenceScore,
    reasons: match.reasons,
    type: match.charge.__typename as ChargeType,
    date: rawDate,
    amountRaw: match.charge.totalAmount?.raw,
    amountFormatted: match.charge.totalAmount?.formatted,
    vatAmountRaw: match.charge.vat?.raw,
    vatAmountFormatted: match.charge.vat?.formatted,
    business: match.charge.counterparty as NamedFinancialEntityRef | undefined,
    description: match.charge.userDescription ?? undefined,
    tags: match.charge.tags.map(tag => ({
      id: tag.id,
      name: tag.name,
      namePath: tag.namePath ?? undefined,
    })),
    taxCategoryId: match.charge.taxCategory?.id,
    taxCategoryName: match.charge.taxCategory?.name,
    selectCharge,
    isSelected: match.charge.id === selectedChargeId,
  };
}

type Props = {
  originChargeId: string;
  chargesProps?: ChargeMatches_matches$key;
  onChange: () => void;
};

export const ChargeMatchesTable = ({
  originChargeId,
  chargesProps,
  onChange,
}: Props): ReactElement => {
  const [sorting, setSorting] = useState<SortingState>([
    {
      id: 'confidenceScore',
      desc: true,
    },
    {
      id: 'amountRaw',
      desc: true,
    },
  ]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [selectedChargeId, setSelectedChargeId] = useState<string | null>(null);
  const [mergeSelected, setMergeSelected] = useState<Array<{ id: string; onChange: () => void }>>([
    { id: originChargeId, onChange },
  ]);

  useEffect(() => {
    setMergeSelected(
      [originChargeId, ...(selectedChargeId ? [selectedChargeId] : [])].map(id => ({
        id,
        onChange,
      })),
    );
  }, [selectedChargeId, onChange, originChargeId]);

  const matches = useFragment(matchesFragment, chargesProps);
  const charges = useMemo(
    () =>
      matches
        ?.map(rawCharge =>
          convertChargeMatchFragmentToTableRow(rawCharge, setSelectedChargeId, selectedChargeId),
        )
        .sort((a, b) => b.confidenceScore - a.confidenceScore) ?? [],
    [matches, selectedChargeId],
  );

  const table = useTable({
    features: tableFeaturesConfig,
    data: charges,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    state: {
      sorting,
      columnFilters,
    },
  });

  return (
    <div className="max-w-[90vw]">
      <div className="flex items-center py-4 gap-4">
        <MergeChargesButton
          selected={mergeSelected}
          resetMergeList={() => setSelectedChargeId(null)}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild className="ms-auto">
            <Button variant="outline">
              {t('Columns')} <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {table
              .getAllColumns()
              .filter(column => column.getCanHide())
              .map(column => {
                return (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize"
                    checked={column.getIsVisible()}
                    onCheckedChange={value => column.toggleVisibility(!!value)}
                  >
                    {column.id}
                  </DropdownMenuCheckboxItem>
                );
              })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map(header => (
                  <TableHead key={header.id} colSpan={header.colSpan}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
                <TableHead />
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map(row => <ChargeMatchesRow key={row.id} row={row} />)
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  {t('No charge looks like a match for this one.')}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};
