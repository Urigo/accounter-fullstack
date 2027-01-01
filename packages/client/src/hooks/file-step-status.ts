import type { SelectorStoreUpdater } from 'relay-runtime';

/**
 * Puts the step status a mutation answered with on its year's list. The store updates a row it has
 * by itself; the first save of a step makes a new one, which no list has yet.
 */
export function fileStepStatus<TResponse>(
  mutationField: string,
  { ownerId, year }: { ownerId: string; year: number },
): SelectorStoreUpdater<TResponse> {
  return store => {
    const list = ['annualAuditStepStatuses', { ownerId, year }] as const;
    const row = store.getRootField(mutationField as never) as ReturnType<typeof store.get>;
    const rows = store.getRoot().getLinkedRecords(...list);
    if (!row || !rows || rows.some(other => other?.getDataID() === row.getDataID())) {
      return;
    }
    store.getRoot().setLinkedRecords([...rows, row], ...list);
  };
}
