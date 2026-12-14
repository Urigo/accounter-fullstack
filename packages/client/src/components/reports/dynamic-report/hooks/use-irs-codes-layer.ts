import { useCallback, useMemo, useState } from 'react';
import { useUpdateBusiness } from '../../../../hooks/use-update-business.js';
import { useUpdateTaxCategory } from '../../../../hooks/use-update-tax-category.js';
import type { FinancialEntityTypename } from '../../../../router/routes.js';
import type { IrsCodesLayer } from '../tree-panel.js';
import { isIrsCodeEditable } from '../utils/irs-codes.js';
import type { CustomData, FlatNode } from '../utils/types.js';

/** The part of a report figure the layer reads: the entity and its IRS code. */
export type IrsCodeSource = {
  business: { id: string; irsCode?: number | null };
};

type SavedCodes = {
  /** The figures the saved codes were made on top of. */
  source: readonly IrsCodeSource[];
  codes: ReadonlyMap<string, number>;
};

/**
 * The IRS codes layer: each entity's IRS code, read with the report's figures, and a way to change
 * it from the report.
 *
 * A change is a live write to the entity itself (its business or tax category record), not an edit
 * of the template: it is never part of the dirty flag or a save, and it is not gated by the Edit
 * switch or the template lock. A saved code is shown straight away, on top of the figures it was
 * saved over; figures fetched afterwards already carry it, so it is dropped once they arrive.
 *
 * Returns null while the layer is off.
 */
export function useIrsCodesLayer({
  enabled,
  businessSums,
  ownerId,
}: {
  enabled: boolean;
  businessSums: readonly IrsCodeSource[];
  /** The owner of the books; updateBusiness requires it. */
  ownerId: string;
}): IrsCodesLayer | null {
  const { updateBusiness } = useUpdateBusiness();
  const { updateTaxCategory } = useUpdateTaxCategory();

  const [saved, setSaved] = useState<SavedCodes>(() => ({ source: [], codes: new Map() }));
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());

  const codes = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const sum of businessSums) {
      map.set(sum.business.id, sum.business.irsCode ?? null);
    }
    if (saved.source === businessSums) {
      for (const [id, code] of saved.codes) map.set(id, code);
    }
    return map;
  }, [businessSums, saved]);

  const save = useCallback(
    async (entityId: string, typename: 'LtdFinancialEntity' | 'TaxCategory', code: number) => {
      setSavingIds(prev => new Set(prev).add(entityId));
      try {
        const result =
          typename === 'TaxCategory'
            ? await updateTaxCategory({ taxCategoryId: entityId, fields: { irsCode: code } })
            : await updateBusiness({ businessId: entityId, ownerId, fields: { irsCode: code } });
        // The hooks report a failure themselves, and resolve with nothing.
        if (!result) return;
        setSaved(prev => {
          const next = new Map(prev.source === businessSums ? prev.codes : []);
          next.set(entityId, code);
          return { source: businessSums, codes: next };
        });
      } finally {
        setSavingIds(prev => {
          const next = new Set(prev);
          next.delete(entityId);
          return next;
        });
      }
    },
    [updateBusiness, updateTaxCategory, ownerId, businessSums],
  );

  const onChangeFor = useCallback(
    (node: FlatNode<CustomData>) => {
      const typename: FinancialEntityTypename | undefined = node.data.entityTypename;
      if (!isIrsCodeEditable(typename)) return undefined;
      return (code: number) => void save(node.id, typename, code);
    },
    [save],
  );

  return useMemo(
    () => (enabled ? { codes, onChangeFor, savingIds } : null),
    [enabled, codes, onChangeFor, savingIds],
  );
}
