import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { OperationContext } from 'urql';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { useClassifyEntities, type ClassifyResult } from '../../../hooks/use-classify-entities.js';
import { t } from '../../../i18n/index.js';
import { applyOverrides, entitiesToMove } from './utils/placement.js';
import { sortCodeItemKey } from './utils/sort-code-items.js';
import type {
  ClassificationEntity,
  ClassificationSortCode,
  ClassificationTab,
  EntityOverrides,
} from './utils/types.js';

type Field = 'irsCode' | 'sortCode';

/** One value written to one entity, shown in place of the loaded one. */
type Entry = {
  id: string;
  field: Field;
  value: number;
  /** What the server stored, when not `value`: null for a code the entity inherits instead. */
  stored?: null;
  /** The write has not finished. */
  pending: boolean;
  /** Identifies the write, so a late answer never settles a newer write of the same entity. */
  token: number;
};

type UseClassificationMovesArgs = {
  /** The loaded entities, without overrides: the hook applies its own. */
  entities: readonly ClassificationEntity[];
  /** Used to name a sort code in the success toast. */
  sortCodes?: readonly ClassificationSortCode[];
  tab: ClassificationTab;
  refetch: (opts?: Partial<OperationContext>) => void;
};

type UseClassificationMoves = {
  overrides: EntityOverrides;
  /** Ids of the entities whose write is in flight. */
  savingIds: ReadonlySet<string>;
  /** Resolves with the ids that were written successfully; never rejects. */
  move: (entityIds: string[], targetCode: number) => Promise<{ movedIds: string[] }>;
};

const fieldOf = (tab: ClassificationTab): Field => (tab === 'irs' ? 'irsCode' : 'sortCode');
const keyOf = (field: Field, id: string): string => `${field}:${id}`;
/** "3 entities", or "3 items" when sort codes are among them. */
const plural = (count: number, withSortCodes = false): string =>
  withSortCodes
    ? count === 1
      ? t('1 item')
      : t('{count} items', { count })
    : count === 1
      ? t('1 entity')
      : t('{count} entities', { count });
const nouns = (withSortCodes: boolean): string => (withSortCodes ? t('items') : t('entities'));
const hasSortCodes = (items: readonly ClassificationEntity[]): boolean =>
  items.some(item => item.kind === 'sort-code');

/**
 * The entries that still differ from the loaded entities: a settled entry is dropped once its
 * entity is loaded with the entry's value (or is gone). A refetch that lands with stale data keeps
 * it. Returns `entries` itself when nothing was dropped.
 */
function pruneSettled(
  entries: ReadonlyMap<string, Entry>,
  byId: ReadonlyMap<string, ClassificationEntity>,
): ReadonlyMap<string, Entry> {
  let next: Map<string, Entry> | null = null;
  for (const [key, entry] of entries) {
    if (entry.pending) continue;
    const loaded = byId.get(entry.id);
    if (
      loaded === undefined ||
      loaded[entry.field] === (entry.stored === null ? null : entry.value)
    ) {
      next ??= new Map(entries);
      next.delete(key);
    }
  }
  return next ?? entries;
}

/**
 * The writes of the Classification screen. A move is a live write to the entity records: the moved
 * entities show at the target at once (an override, marked as saving) and go back when the write
 * fails. The entities are always refetched after a write, whatever its outcome, because
 * `batchUpdateBusinesses` is not atomic and a failed call may have written some of its businesses.
 * An override is dropped once the refetched entity carries its value.
 *
 * The success toast offers Undo, which writes each entity's previous own value back. It is offered
 * only when every moved entity had one: the API cannot clear a code. An entity whose write is still
 * in flight is not moved again until it settles.
 */
export function useClassificationMoves({
  entities,
  sortCodes = [],
  tab,
  refetch,
}: UseClassificationMovesArgs): UseClassificationMoves {
  const { classify } = useClassifyEntities();
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(() => new Map());
  const tokenRef = useRef(0);

  // Settled overrides leave as soon as the loaded entities carry their value. This adjusts state
  // while rendering, which React allows for the component's own state; it settles in one pass.
  const loadedById = useMemo(
    () => new Map(entities.map(entity => [entity.id, entity])),
    [entities],
  );
  const pruned = pruneSettled(entries, loadedById);
  if (pruned !== entries) setEntries(pruned);

  const { overrides, savingIds } = useMemo(() => {
    const overrideMap = new Map<string, { irsCode?: number; sortCode?: number }>();
    const saving = new Set<string>();
    for (const entry of pruned.values()) {
      overrideMap.set(entry.id, { ...overrideMap.get(entry.id), [entry.field]: entry.value });
      if (entry.pending) saving.add(entry.id);
    }
    return { overrides: overrideMap as EntityOverrides, savingIds: saving as ReadonlySet<string> };
  }, [pruned]);

  // Read through a ref so `move` (and the Undo action of a toast) stay stable and see fresh values.
  const latest = useRef({ entities, sortCodes, tab, refetch, classify, overrides, savingIds });
  useLayoutEffect(() => {
    latest.current = { entities, sortCodes, tab, refetch, classify, overrides, savingIds };
  });

  // A toast outlives the screen: its Undo must not refetch for a screen that is gone.
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const refetchFresh = useCallback((): void => {
    if (isMounted.current) latest.current.refetch({ requestPolicy: 'network-only' });
  }, []);

  /** Optimistic write of `code` to `toMove` (editable entities only). */
  const write = useCallback(
    async (
      toMove: readonly ClassificationEntity[],
      field: Field,
      code: number,
      /** The tax year the change starts from; every year without it */
      fromYear?: number,
    ): Promise<ClassifyResult> => {
      const token = ++tokenRef.current;
      setEntries(prev => {
        const next = new Map(prev);
        for (const entity of toMove) {
          next.set(keyOf(field, entity.id), {
            id: entity.id,
            field,
            value: code,
            pending: true,
            token,
          });
        }
        return next;
      });

      const sortCodeItems = toMove.flatMap(item => {
        const key = item.kind === 'sort-code' ? sortCodeItemKey(item.id) : null;
        return key === null ? [] : [{ id: item.id, key }];
      });
      const result = await latest.current.classify({
        field,
        code,
        businessIds: toMove.filter(e => e.kind === 'business').map(e => e.id),
        taxCategoryIds: toMove.filter(e => e.kind === 'tax-category').map(e => e.id),
        ...(sortCodeItems.length > 0 ? { sortCodes: sortCodeItems } : {}),
        ...(fromYear === undefined ? {} : { fromYear }),
      });

      const failed = new Set(result.failedIds);
      const inheriting = new Set(result.inheritingIds);
      setEntries(prev => {
        const next = new Map<string, Entry>();
        for (const [key, entry] of prev) {
          if (entry.token !== token) {
            next.set(key, entry);
          } else if (!failed.has(entry.id)) {
            next.set(key, {
              ...entry,
              pending: false,
              ...(inheriting.has(entry.id) ? { stored: null } : {}),
            });
          }
        }
        return next;
      });
      return result;
    },
    [],
  );

  const move = useCallback(
    async (entityIds: string[], targetCode: number): Promise<{ movedIds: string[] }> => {
      const { current } = latest;
      const field = fieldOf(current.tab);
      // The override-applied entities: a moved entity's previous value is what the screen shows.
      const byId = new Map(
        applyOverrides(current.entities, current.overrides).map(entity => [entity.id, entity]),
      );
      // An entity whose write is in flight has no settled value to go back to: skip it.
      const idle = entityIds.filter(id => !current.savingIds.has(id));
      const skippedSaving = entityIds.length - idle.length;
      const toMove = entitiesToMove(idle, byId, current.tab, targetCode);
      const skippedNote =
        skippedSaving > 0
          ? t('{what} still saving, not moved.', {
              what: plural(
                skippedSaving,
                entityIds.some(id => sortCodeItemKey(id) !== null),
              ),
            })
          : undefined;
      if (toMove.length === 0) {
        if (skippedNote) toast.error(skippedNote);
        return { movedIds: [] };
      }

      const { failedIds, inheritingIds, error, lockRefused, earliestFromYear } = await write(
        toMove,
        field,
        targetCode,
      );
      // Whatever happened, the server decides: a failed call may have written part of its chunk.
      refetchFresh();
      const failed = new Set(failedIds);
      const moved = toMove.filter(entity => !failed.has(entity.id));

      const itemsMoved = hasSortCodes(toMove);
      /** Moves the refused ones from a tax year on, so the locked years keep their classification. */
      const moveFromYear = async (year: number): Promise<void> => {
        const refused = toMove.filter(entity => failed.has(entity.id));
        const result = await write(refused, field, targetCode, year);
        refetchFresh();
        if (result.failedIds.length > 0) {
          toast.error(
            t('Could not move {failed} of {total} {what}', {
              failed: result.failedIds.length,
              total: refused.length,
              what: nouns(itemsMoved),
            }),
            result.lockRefused
              ? { description: result.error, duration: Infinity, closeButton: true }
              : { description: result.error, duration: 10_000 },
          );
        }
        const done = refused.length - result.failedIds.length;
        if (done > 0) {
          toast.success(
            t('Moved {what} from {year} on; earlier years stay as they were reported', {
              what: plural(done, itemsMoved),
              year,
            }),
          );
        }
      };
      if (failed.size > 0) {
        toast.error(
          t('Could not move {failed} of {total} {what}', {
            failed: failed.size,
            total: toMove.length,
            what: nouns(itemsMoved),
          }),
          // The ledger lock's refusal says what to do about it (which entities, the date to reopen
          // the ledger to): it stays until the user closes it.
          lockRefused
            ? {
                description: error,
                duration: Infinity,
                closeButton: true,
                // The other way forward: leave the locked years as they were reported.
                ...(earliestFromYear
                  ? {
                      action: {
                        label: t('Apply from {year} on', { year: earliestFromYear }),
                        onClick: () => void moveFromYear(earliestFromYear),
                      },
                    }
                  : {}),
              }
            : { description: error, duration: 10_000 },
        );
      }
      if (moved.length === 0) return { movedIds: [] };
      const movedIds = moved.map(entity => entity.id);

      const targetLabel =
        field === 'irsCode'
          ? formatIrsCode(targetCode)
          : sortCodeLabel(targetCode, latest.current.sortCodes);
      // The server stores no code that repeats the sort code's default. An entity that had none of
      // its own already followed it, so nothing changed for it.
      const inheriting = new Set(inheritingIds);
      const unchanged = moved.filter(entity => inheriting.has(entity.id) && entity[field] == null);
      const changed = moved.filter(entity => !unchanged.includes(entity));
      if (unchanged.length > 0) {
        toast.info(
          t("Nothing to change for {what}: {target} is already the sort code's default", {
            what: plural(unchanged.length),
            target: targetLabel,
          }),
          { duration: 8000 },
        );
      }
      if (changed.length === 0) return { movedIds };
      const followNote = changed.some(entity => inheriting.has(entity.id))
        ? t(
            "Where it is the sort code's default, the entity follows its sort code and has no IRS code of its own.",
          )
        : undefined;
      const inheritedNote =
        field === 'sortCode' && moved.some(entity => entity.irsCode == null)
          ? t('Their inherited IRS code changes with the sort code.')
          : undefined;
      const sortCodeNote = moved.some(item => item.kind === 'sort-code')
        ? t('Entities without an IRS code of their own under these sort codes follow them.')
        : undefined;
      const description =
        [followNote, inheritedNote, sortCodeNote, skippedNote].filter(Boolean).join(' ') ||
        undefined;

      // The previous own values to write back; none when any entity had no value to go back to.
      const previous = new Map<number, ClassificationEntity[]>();
      let canUndo = true;
      for (const entity of changed) {
        const value = entity[field];
        if (value == null) {
          canUndo = false;
          break;
        }
        previous.set(value, [...(previous.get(value) ?? []), entity]);
      }

      const undo = async (): Promise<void> => {
        let failedCount = 0;
        let firstError: string | undefined;
        let lockRefusedUndo = false;
        for (const [value, group] of previous) {
          const result = await write(group, field, value);
          failedCount += result.failedIds.length;
          firstError ??= result.error;
          lockRefusedUndo ||= result.lockRefused === true;
        }
        refetchFresh();
        if (failedCount > 0) {
          toast.error(
            t('Could not undo {failed} of {total} {what}', {
              failed: failedCount,
              total: changed.length,
              what: nouns(itemsMoved),
            }),
            lockRefusedUndo
              ? { description: firstError, duration: Infinity, closeButton: true }
              : { description: firstError, duration: 10_000 },
          );
        } else {
          toast.success(t('Moved {what} back', { what: plural(changed.length, itemsMoved) }));
        }
      };

      toast.success(
        t('Moved {what} to {target}', {
          what: plural(changed.length, itemsMoved),
          target: targetLabel,
        }),
        {
          description,
          duration: 8000,
          ...(canUndo ? { action: { label: t('Undo'), onClick: () => void undo() } } : {}),
        },
      );
      return { movedIds };
    },
    [write, refetchFresh],
  );

  return { overrides, savingIds, move };
}

function sortCodeLabel(key: number, sortCodes: readonly ClassificationSortCode[]): string {
  const name = sortCodes.find(sortCode => sortCode.key === key)?.name;
  return name ? `${key} — ${name}` : String(key);
}
