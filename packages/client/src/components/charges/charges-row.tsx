import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { useQuery } from 'urql';
import { flexRender, type Row } from '@tanstack/react-table';
import {
  ChargeForChargesTableFieldsFragmentDoc,
  RefetchChargeForChargesTableDocument,
} from '@/gql/graphql.js';
import { getFragmentData } from '@/gql/index.js';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { cn } from '@/lib/utils.js';
import { useRegisterChargeRefresh } from '../../providers/charge-refresh.js';
import { dropRowClassName, useChargeFileDrop } from '../common/index.js';
import { Card } from '../ui/card.js';
import { TableCell, TableRow } from '../ui/table.js';
import { ChargeExtendedInfo } from './charge-extended-info.js';
import { BatchChargesExtendedInfoContext } from './charges-extended-info-loader.js';
import {
  convertChargeFragmentToTableRow,
  type ChargeRow as ChargeRowType,
} from './charges-table.js';
import { isRowToggleClick } from './row-toggle-click.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query RefetchChargeForChargesTable($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ...ChargeForChargesTableFields
    }
  }
`;

type Props = {
  updateCharge: (charge: ChargeRowType) => void;
  removeCharge: (chargeId: string) => void;
  row: Row<PaginatedTableFeaturesConfig, ChargeRowType>;
};

export const ChargeRow = ({ row, updateCharge, removeCharge }: Props): ReactElement => {
  const [{ data: newData, fetching }, fetchCharge] = useQuery({
    query: RefetchChargeForChargesTableDocument,
    pause: true,
    variables: {
      chargeId: row.original.id,
    },
  });

  // The handler every action in (and under) this row calls once it has mutated the charge.
  //  * `network-only` — this always runs right after a mutation, so a replayed/cached result would
  //    silently re-apply the pre-mutation charge. Mirrors `ChargeExtendedInfo`'s refetch.
  //  * argument-swallowing — `onChange` is handed to plain callbacks and DOM handlers alike;
  //    forwarding their argument would land it in urql's `OperationContext`.
  const refetchCharge = useCallback((): void => {
    fetchCharge({ requestPolicy: 'network-only' });
  }, [fetchCharge]);

  // Publish the same refetch under this charge's id, so a batch mutation elsewhere in the tree can
  // refresh this row without holding a reference to it. `row.original` is swapped out on every
  // refresh, but its id is stable, which is what the registry keys on.
  // The table reads a batch of rows in one request instead (`refreshMany`) and writes the result
  // itself; the row is only told while that is in flight, so its open details follow it as they
  // follow the row's own refetch (the `fetching` handed to `ChargeExtendedInfo`).
  const [batchRefreshing, setBatchRefreshing] = useState(false);
  useRegisterChargeRefresh(row.original.id, refetchCharge, setBatchRefreshing);

  // For actions that change what the expansion shows (documents, ledger), such as a drag & drop
  // upload or the actions menu. In expand-all mode the expansion reads the charge from the table's
  // batched query, which the row refetch doesn't reach, so refetch that batch too. Do it even while
  // this row is collapsed: re-expanding the row reads from the batch rather than fetching anew. In
  // per-row mode the open expansion follows the row refetch by itself (its `fetching` effect), and
  // a collapsed one fetches fresh data when it mounts.
  // Other cell edits (description, tags, accountant status) and batch actions keep the plain row
  // refetch: the batch spans every charge on the page, with each one's ledger and its validation.
  const { active: batchActive, refetch: refetchBatch } = useContext(
    BatchChargesExtendedInfoContext,
  );
  const refetchChargeAndExpansion = useCallback((): void => {
    refetchCharge();
    if (batchActive) {
      refetchBatch();
    }
  }, [refetchCharge, batchActive, refetchBatch]);

  const dropCharge = useCallback((): void => {
    removeCharge(row.original.id);
  }, [removeCharge, row.original.id]);

  const originalStringified = useMemo(() => JSON.stringify(row.original), [row.original]);
  const newRow = useMemo(
    () =>
      newData?.charge
        ? convertChargeFragmentToTableRow(
            getFragmentData(ChargeForChargesTableFieldsFragmentDoc, newData.charge),
          )
        : null,
    [newData],
  );
  const newStringified = useMemo(() => (newRow ? JSON.stringify(newRow) : null), [newRow]);

  // Each result of the row's own refetch is applied once. Comparing against `row.original` alone
  // would apply it again whenever the row changed for another reason (a batched refresh), putting
  // the older data back.
  const appliedData = useRef<typeof newData>(undefined);
  useEffect(() => {
    if (!newRow || !newStringified || fetching || appliedData.current === newData) {
      return;
    }
    appliedData.current = newData;
    if (newStringified !== originalStringified) {
      updateCharge(newRow);
    }
  }, [newData, newRow, newStringified, originalStringified, fetching, updateCharge]);

  // react-table's row model is mutated in place to thread this row's refetch
  // handlers onto `row.original.onChange` and `row.original.onChangeWithExpansion`,
  // which the cells read to reload the charge after an edit. `updateCharge` swaps
  // `row.original` for a freshly converted row whose handlers are inert stubs, so
  // the re-threading below has to happen on every render — not just on mount.
  // eslint-disable-next-line react-hooks/immutability -- intentional react-table row-model mutation
  row.original.onChange = refetchCharge;
  // No store to write the saved charge into, so the row is loaded again.
  // eslint-disable-next-line react-hooks/immutability -- intentional react-table row-model mutation
  row.original.onSaved = refetchCharge;
  // eslint-disable-next-line react-hooks/immutability -- intentional react-table row-model mutation
  row.original.onChangeWithExpansion = refetchChargeAndExpansion;
  // Same threading for the delete path — the row is dropped from the table instead of refetched.
  // eslint-disable-next-line react-hooks/immutability -- intentional react-table row-model mutation
  row.original.onDelete = dropCharge;

  // Files dropped anywhere on the charge, its expansion included, upload to it.
  const drop = useChargeFileDrop<HTMLTableRowElement>(row.original.id, refetchChargeAndExpansion);
  const dropClassName = dropRowClassName(drop);

  return (
    <>
      <TableRow
        key={row.id}
        className={cn('w-fit max-w-full cursor-pointer', dropClassName)}
        data-charge-id={row.original.id}
        aria-expanded={row.getIsExpanded()}
        // Anywhere on the row that is not a control opens or closes it; the expand button stays
        // the keyboard's way in.
        onClick={event => {
          if (isRowToggleClick(event)) {
            row.toggleExpanded();
          }
        }}
        {...drop.dropProps}
      >
        {fetching && !row.original ? (
          <TableCell colSpan={row.getVisibleCells().length + 1}>Loading...</TableCell>
        ) : (
          <>
            {row.getVisibleCells().map(cell => (
              <TableCell key={cell.id}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </>
        )}
      </TableRow>

      {/* Charge expansion row */}
      {row.getIsExpanded() && (
        <TableRow className={dropClassName} {...drop.dropProps}>
          <TableCell colSpan={row.getVisibleCells().length}>
            {/* `w-0 min-w-full` keeps the (wide) extended info from contributing to the
                outer table's intrinsic width — it renders at the row's width, its nested
                tables wrap their cells, and anything still too wide scrolls in here
                instead of stretching the page sideways. */}
            <div className="w-0 min-w-full overflow-x-auto [&_th]:whitespace-normal [&_td]:whitespace-normal">
              <Card className="w-full shadow-lg">
                <ChargeExtendedInfo
                  chargeID={row.original.id}
                  onChange={refetchCharge}
                  onChargeDeleted={removeCharge}
                  fetching={fetching || batchRefreshing}
                />
              </Card>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};
