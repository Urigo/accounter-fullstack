import { useCallback, useMemo, useState } from 'react';
import {
  formatIrsCode,
  getIrsCodeOptions,
  isIrsSummaryCode,
} from '../../../../helpers/irs-codes.js';
import { useUpdateBusiness } from '../../../../hooks/use-update-business.js';
import { useUpdateTaxCategory } from '../../../../hooks/use-update-tax-category.js';
import { t } from '../../../../i18n/index.js';
import type { CodeDisplay } from '../code-slot.js';
import type { EntityCodeLayer } from '../tree-panel.js';
import { isEntityCodeEditable, type EditableEntityTypename } from '../utils/entity-codes.js';
import type { CustomData, FlatNode } from '../utils/types.js';

/** The part of a report figure the code layers read: the entity and its codes. */
export type EntityCodeSource = {
  business: { id: string; irsCode?: number | null; sortCode?: { key: number } | null };
};

type SavedCodes = {
  /** The figures the saved codes were made on top of. */
  source: readonly EntityCodeSource[];
  codes: ReadonlyMap<string, number>;
};

/** Writes one code to an entity. Resolves true once it is saved. */
type SaveCode = (
  entityId: string,
  typename: EditableEntityTypename,
  code: number,
) => Promise<boolean>;

/**
 * One code layer of the report (IRS codes, sort codes): each entity's code, read with the report's
 * figures, and a way to change it from the report.
 *
 * A change is a live write to the entity itself (its business or tax category record), not an edit
 * of the template: it is never part of the dirty flag or a save, and it is not gated by the Edit
 * switch or the template lock. A saved code is shown straight away, on top of the figures it was
 * saved over; figures fetched afterwards already carry it, so it is dropped once they arrive.
 *
 * Returns null while the layer is off.
 */
export function useEntityCodeLayer({
  enabled,
  businessSums,
  read,
  display,
  save,
}: {
  enabled: boolean;
  businessSums: readonly EntityCodeSource[];
  /** The layer's code of a figure's entity. Must be stable. */
  read: (sum: EntityCodeSource) => number | null;
  display: CodeDisplay;
  save: SaveCode;
}): EntityCodeLayer | null {
  const [saved, setSaved] = useState<SavedCodes>(() => ({ source: [], codes: new Map() }));
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());

  const codes = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const sum of businessSums) {
      map.set(sum.business.id, read(sum));
    }
    if (saved.source === businessSums) {
      for (const [id, code] of saved.codes) map.set(id, code);
    }
    return map;
  }, [businessSums, read, saved]);

  const saveAndShow = useCallback(
    async (entityId: string, typename: EditableEntityTypename, code: number) => {
      setSavingIds(prev => new Set(prev).add(entityId));
      try {
        if (!(await save(entityId, typename, code))) return;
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
    [save, businessSums],
  );

  const onChangeFor = useCallback(
    (node: FlatNode<CustomData>) => {
      const typename = node.data.entityTypename;
      if (!isEntityCodeEditable(typename)) return undefined;
      return (code: number) => void saveAndShow(node.id, typename, code);
    },
    [saveAndShow],
  );

  return useMemo(
    () => (enabled ? { codes, display, onChangeFor, savingIds } : null),
    [enabled, codes, display, onChangeFor, savingIds],
  );
}

/**
 * Saves entity fields through updateBusiness or updateTaxCategory, by the entity's type. The hooks
 * report a failure themselves and resolve with nothing, so a falsy result means it wasn't saved.
 */
function useSaveEntityFields(
  ownerId: string,
): (
  entityId: string,
  typename: EditableEntityTypename,
  fields: { irsCode?: number; sortCode?: number },
) => Promise<boolean> {
  const { updateBusiness } = useUpdateBusiness();
  const { updateTaxCategory } = useUpdateTaxCategory();
  return useCallback(
    async (entityId, typename, fields) => {
      const result =
        typename === 'TaxCategory'
          ? await updateTaxCategory({ taxCategoryId: entityId, fields })
          : await updateBusiness({ businessId: entityId, ownerId, fields });
      return !!result;
    },
    [updateBusiness, updateTaxCategory, ownerId],
  );
}

const readIrsCode = (sum: EntityCodeSource): number | null => sum.business.irsCode ?? null;

const IRS_CODE_DISPLAY: CodeDisplay = {
  noun: t('IRS code'),
  plural: t('IRS codes'),
  format: formatIrsCode,
  options: getIrsCodeOptions(),
  describeUnlisted: code => (isIrsSummaryCode(code) ? t('Summary code: not assignable') : ''),
};

/** The IRS codes layer. Null while it is off. */
export function useIrsCodesLayer({
  enabled,
  businessSums,
  ownerId,
}: {
  enabled: boolean;
  businessSums: readonly EntityCodeSource[];
  /** The owner of the books; updateBusiness requires it. */
  ownerId: string;
}): EntityCodeLayer | null {
  const saveFields = useSaveEntityFields(ownerId);
  const save = useCallback<SaveCode>(
    (entityId, typename, irsCode) => saveFields(entityId, typename, { irsCode }),
    [saveFields],
  );
  return useEntityCodeLayer({
    enabled,
    businessSums,
    read: readIrsCode,
    display: IRS_CODE_DISPLAY,
    save,
  });
}

const readSortCode = (sum: EntityCodeSource): number | null => sum.business.sortCode?.key ?? null;

/**
 * The sort codes layer. Null while it is off.
 *
 * The bank tree groups entities by sort code, so after a change `onSaved` is called to fetch the
 * figures again, which moves the entity to its new sort code's branch. The entity's IRS code is
 * left as it is: changing the sort code doesn't reset it to the sort code's default.
 */
export function useSortCodesLayer({
  enabled,
  businessSums,
  ownerId,
  sortCodes,
  onSaved,
}: {
  enabled: boolean;
  businessSums: readonly EntityCodeSource[];
  /** The owner of the books; updateBusiness requires it. */
  ownerId: string;
  /** The sort codes that can be assigned. */
  sortCodes: readonly { key: number; name?: string | null }[];
  onSaved: () => void;
}): EntityCodeLayer | null {
  const saveFields = useSaveEntityFields(ownerId);
  const save = useCallback<SaveCode>(
    async (entityId, typename, sortCode) => {
      const isSaved = await saveFields(entityId, typename, { sortCode });
      if (isSaved) onSaved();
      return isSaved;
    },
    [saveFields, onSaved],
  );

  const display = useMemo<CodeDisplay>(() => {
    const names = new Map(sortCodes.map(sortCode => [sortCode.key, sortCode.name ?? null]));
    const format = (key: number): string => `${names.get(key) ?? t('Unknown')} (${key})`;
    return {
      noun: t('sort code'),
      plural: t('sort codes'),
      format,
      options: [...sortCodes]
        .sort((a, b) => a.key - b.key)
        .map(sortCode => ({ value: String(sortCode.key), label: format(sortCode.key) })),
    };
  }, [sortCodes]);

  return useEntityCodeLayer({
    enabled,
    businessSums,
    read: readSortCode,
    display,
    save,
  });
}
