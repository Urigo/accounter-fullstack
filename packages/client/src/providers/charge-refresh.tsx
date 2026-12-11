import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';

// A charge-id → refresh registry for the charges table.
//
// Every `ChargeRow` already owns a network-only refetch of its own charge, threaded onto
// `row.original.onChange` for the actions rendered inside that row. That covers the charge a user
// acted on, but not the *other* charges a batch mutation touched — most visibly "Approve selected"
// in the similar-charges dialog, which applies one charge's tags/description to N others that may
// themselves be rows in the table behind the dialog.
//
// Those rows are unreachable from the mutation site: it has charge ids, not rows. The registry
// closes that gap — each row publishes its refetch under its id, and anything holding a list of
// mutated ids can refresh whichever of them happen to be on screen. Ids that aren't rendered are
// silently skipped, so callers never need to know what the table is currently showing.
//
// A table can also hand the provider a way to read many charges in one request (`refreshMany`).
// Then a refresh of several charges is one request per chunk (`REFRESH_CHUNK_SIZE`) instead of one
// per row. Each per-row request holds a database connection on the server for as long as it runs,
// and a batch action over a full page sent dozens at once: enough to fill the server's connection
// pool and make every other request, the next login's included, wait for a slot.

/** How many charges one batched refresh request reads. */
export const REFRESH_CHUNK_SIZE = 25;

/** How many batched refresh requests may be in flight at once. */
export const REFRESH_CONCURRENCY = 2;

/** One row's registration: its own refetch, and what it wants to hear while a batch reads it. */
interface Registration {
  refresh: () => void;
  /** Told `true` when a batched refresh of this charge starts and `false` when it has ended. */
  onBatchRefresh?: (pending: boolean) => void;
}

export interface ChargeRefreshContextValue {
  /** Publishes a charge's refresh handler. Returns the matching unregister. */
  register: (chargeId: string, registration: Registration) => () => void;
  /** Refreshes every one of these charges that is currently rendered; unknown ids are ignored. */
  refreshCharges: (chargeIds: string[]) => void;
}

const ChargeRefreshContext = createContext<ChargeRefreshContextValue>({
  register: () => () => void 0,
  refreshCharges: () => void 0,
});

type Props = {
  children: ReactNode;
  /**
   * Reads these charges again, all of them, and writes the result wherever the table keeps its
   * rows. Called with at most {@link REFRESH_CHUNK_SIZE} ids, and resolves once that read is over.
   * Without it, every charge is refreshed by its own row.
   */
  refreshMany?: (chargeIds: string[]) => Promise<void>;
};

export function ChargeRefreshProvider({ children, refreshMany }: Props): ReactElement {
  // A ref, not state: registrations are a side channel between rows and mutation sites, and
  // re-rendering the whole table whenever a row mounts would be pure cost. A `Set` per id keeps
  // concurrent registrations for the same charge (a charge rendered twice, or React StrictMode's
  // double-invoked effects) from clobbering one another.
  const registry = useRef(new Map<string, Set<Registration>>());

  const register = useCallback((chargeId: string, registration: Registration) => {
    const handlers = registry.current.get(chargeId) ?? new Set<Registration>();
    handlers.add(registration);
    registry.current.set(chargeId, handlers);

    return () => {
      const current = registry.current.get(chargeId);
      if (!current) {
        return;
      }
      current.delete(registration);
      if (current.size === 0) {
        registry.current.delete(chargeId);
      }
    };
  }, []);

  // Read through a ref, so `refreshCharges` stays stable when a table passes a new function.
  const refreshManyRef = useRef(refreshMany);
  useEffect(() => {
    refreshManyRef.current = refreshMany;
  }, [refreshMany]);

  const refreshCharges = useCallback((chargeIds: string[]) => {
    // Snapshot before acting: a refresh handler can drop or replace registrations (a refetch that
    // removes the row) while we're still walking the registry.
    const targets = [...new Set(chargeIds)].flatMap(chargeId => {
      const handlers = registry.current.get(chargeId);
      return handlers?.size ? [{ chargeId, handlers: [...handlers] }] : [];
    });
    if (targets.length === 0) {
      return;
    }

    const batch = refreshManyRef.current;
    if (!batch) {
      for (const { handlers } of targets) {
        for (const { refresh } of handlers) {
          refresh();
        }
      }
      return;
    }

    const registrations = targets.flatMap(({ handlers }) => handlers);
    for (const { onBatchRefresh } of registrations) {
      onBatchRefresh?.(true);
    }
    void runInChunks(
      targets.map(({ chargeId }) => chargeId),
      REFRESH_CHUNK_SIZE,
      REFRESH_CONCURRENCY,
      batch,
    )
      .catch(error => {
        // The request's own error is already reported where the table's requests are; the rows
        // keep what they showed.
        console.error('Failed to refresh charges', error);
      })
      .finally(() => {
        for (const { onBatchRefresh } of registrations) {
          onBatchRefresh?.(false);
        }
      });
  }, []);

  // Both handlers close over the ref alone, so this value is stable for the provider's lifetime.
  const value = useMemo<ChargeRefreshContextValue>(
    () => ({ register, refreshCharges }),
    [register, refreshCharges],
  );

  return <ChargeRefreshContext.Provider value={value}>{children}</ChargeRefreshContext.Provider>;
}

/**
 * Publishes `refresh` as the way to reload `chargeId` for as long as the caller is mounted.
 * `onBatchRefresh` is told when the provider reads the charge in a batch instead (see
 * `refreshMany`), so a row can show it as loading and bring whatever follows the row up to date.
 *
 * `refresh` is a dependency on purpose: a row's refetch identity tracks urql's `executeQuery`, so
 * re-registering when it changes is what keeps the registry from holding a stale handler.
 */
export function useRegisterChargeRefresh(
  chargeId: string,
  refresh: () => void,
  onBatchRefresh?: (pending: boolean) => void,
): void {
  const { register } = useContext(ChargeRefreshContext);

  useEffect(
    () => register(chargeId, { refresh, onBatchRefresh }),
    [register, chargeId, refresh, onBatchRefresh],
  );
}

/**
 * Returns a stable handler that reloads the given charges wherever they're rendered.
 *
 * Safe outside a `ChargeRefreshProvider` — the default context value makes it a no-op, so mutation
 * hooks can call it unconditionally without caring whether a charges table is on screen.
 */
export function useRefreshCharges(): (chargeIds: string[]) => void {
  return useContext(ChargeRefreshContext).refreshCharges;
}

/**
 * The charge-refresh registry the caller renders in, to hand to something rendered elsewhere: a
 * follow-up reviewed from the header still refreshes the rows of the table it was offered from.
 */
export function useChargeRefreshScope(): ChargeRefreshContextValue {
  return useContext(ChargeRefreshContext);
}

/** Renders `children` against a registry taken earlier with `useChargeRefreshScope`. */
export function ChargeRefreshScope({
  scope,
  children,
}: {
  scope: ChargeRefreshContextValue;
  children: ReactNode;
}): ReactElement {
  return <ChargeRefreshContext.Provider value={scope}>{children}</ChargeRefreshContext.Provider>;
}

/**
 * Runs `run` over `ids` in chunks of `size`, with at most `concurrency` chunks in flight. Every
 * chunk runs, whether or not another failed; it rejects with the first failure once all are done.
 */
export async function runInChunks(
  ids: string[],
  size: number,
  concurrency: number,
  run: (chunk: string[]) => Promise<void>,
): Promise<void> {
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += size) {
    chunks.push(ids.slice(start, start + size));
  }

  let next = 0;
  const failures: unknown[] = [];
  const worker = async (): Promise<void> => {
    while (next < chunks.length) {
      const chunk = chunks[next++]!;
      try {
        await run(chunk);
      } catch (error) {
        failures.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, worker));
  if (failures.length > 0) {
    throw failures[0];
  }
}
