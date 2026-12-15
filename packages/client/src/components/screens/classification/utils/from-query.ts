import type { ClassificationEntity, ClassificationSortCode, EntityKind } from './types.js';

/** The part of the screen's query result that `toClassificationData` reads. */
export type ClassificationQueryData = {
  allSortCodesByBusiness?: ReadonlyArray<{
    key: number;
    name?: string | null;
    defaultIrsCode?: number | null;
  }> | null;
  allFinancialEntities?: {
    nodes: ReadonlyArray<{
      __typename: string;
      id: string;
      ownerId?: string | null;
      name: string;
      isActive: boolean;
      irsCode?: number | null;
      sortCode?: { key: number } | null;
    }>;
  } | null;
};

function kindOf(typename: string): EntityKind {
  if (typename === 'TaxCategory') return 'tax-category';
  if (typename === 'LtdFinancialEntity') return 'business';
  // Personal entities, and any type this screen does not know how to write, are read-only.
  return 'personal';
}

/**
 * Maps the screen's query result to its working data. The query returns the entities of every
 * business in scope, so only those of `ownerId` (the owner of the books) are kept. Nothing is kept
 * while the owner is unknown. The entities are sorted by name.
 */
export function toClassificationData(
  data: ClassificationQueryData | null | undefined,
  ownerId: string | null | undefined,
): { entities: ClassificationEntity[]; sortCodes: ClassificationSortCode[] } {
  const sortCodes: ClassificationSortCode[] = (data?.allSortCodesByBusiness ?? []).map(sc => ({
    key: sc.key,
    name: sc.name ?? null,
    defaultIrsCode: sc.defaultIrsCode ?? null,
  }));

  const entities: ClassificationEntity[] = [];
  if (ownerId) {
    for (const node of data?.allFinancialEntities?.nodes ?? []) {
      if (node.ownerId !== ownerId) continue;
      entities.push({
        id: node.id,
        name: node.name,
        kind: kindOf(node.__typename),
        isActive: node.isActive,
        irsCode: node.irsCode ?? null,
        sortCode: node.sortCode?.key ?? null,
      });
    }
    // Sorted once, by name: every list the screen builds keeps this order.
    entities.sort((a, b) => a.name.localeCompare(b.name));
  }
  return { entities, sortCodes };
}
