import { GraphQLError } from 'graphql';

/**
 * Classification as of a tax year.
 *
 * The yearly reports are computed from the classification of the entities their ledger records
 * post to: an entity's sort code and own IRS code, a tax category's tax-excluded flag, a sort
 * code's tax treatment and default IRS code. The columns hold the value in force for the latest
 * period. A history row holds a past value: the one for the tax years up to and including its
 * `until_year`, and after the `until_year` of the row before it (of the same subject and field).
 * With no rows, the column applies to every year.
 */

export type EntityClassificationField = 'SORT_CODE' | 'IRS_CODE' | 'TAX_EXCLUDED';
export type SortCodeClassificationField = 'TAX_TREATMENT' | 'DEFAULT_IRS_CODE';

/** A past value of one field: it applied to the tax years up to and including `untilYear`. */
export type PastValue<T> = { untilYear: number; value: T };

export type EntityHistoryRow = {
  financial_entity_id: string;
  field: string;
  until_year: number;
  int_value: number | null;
  bool_value: boolean | null;
};

export type SortCodeHistoryRow = {
  owner_id: string;
  sort_code_key: number;
  field: string;
  until_year: number;
  tax_treatment: string | null;
  int_value: number | null;
};

/** The tax years a from-year may name. */
export function assertClassificationFromYear(fromYear: number | null | undefined): void {
  if (fromYear != null && (!Number.isInteger(fromYear) || fromYear < 1900 || fromYear > 2200)) {
    throw new GraphQLError(
      `classificationFromYear must be a tax year between 1900 and 2200, and ${fromYear} is not`,
    );
  }
}

/** The value of a field in a tax year: the past value that covers the year, or else the current one. */
export function valueAt<T>(past: readonly PastValue<T>[], current: T, year: number): T {
  let covering: PastValue<T> | undefined;
  for (const row of past) {
    if (row.untilYear >= year && (!covering || row.untilYear < covering.untilYear)) {
      covering = row;
    }
  }
  return covering ? covering.value : current;
}

/**
 * What a change of one field writes, or null when it changes no year.
 *
 * - With `fromYear`, the new value holds for that year and every later one: past values that reach
 *   it are dropped, and the value that was in force the year before is kept as a past value.
 * - Without it, the change covers every year: the past values are dropped. That only applies to a
 *   real change of the current value. Sending the current value again with no year is not a
 *   request to rewrite the past, so it does nothing.
 *
 * A past value equal to the one that follows it is never kept, so setting a value back from the
 * same year undoes the change.
 */
export function planFieldChange<T>(
  past: readonly PastValue<T>[],
  current: T,
  next: T,
  fromYear: number | null,
): {
  /** Past values with `untilYear` at or above this are deleted; null deletes none */
  deleteFrom: number | null;
  /** A past value to add (it never collides with one that is kept) */
  insert: PastValue<T> | null;
  /** The earliest tax year whose value changes; null when every year before the first past value changes too */
  firstChangedYear: number | null;
} | null {
  if (fromYear == null) {
    if (next === current) {
      return null;
    }
    const sorted = [...past].sort((a, b) => a.untilYear - b.untilYear);
    // every year before the first period that already held the new value
    let firstChangedYear: number | null = null;
    let previousUntil: number | null = null;
    for (const row of sorted) {
      if (row.value !== next) {
        firstChangedYear = previousUntil == null ? null : previousUntil + 1;
        break;
      }
      previousUntil = row.untilYear;
      firstChangedYear = row.untilYear + 1;
    }
    return { deleteFrom: 0, insert: null, firstChangedYear };
  }

  const sorted = [...past].sort((a, b) => a.untilYear - b.untilYear);
  // the periods from `fromYear` on, as [first year, value]
  let firstChangedYear: number | null = null;
  let periodStart = fromYear;
  for (const row of sorted) {
    if (row.untilYear < fromYear) {
      continue;
    }
    if (row.value !== next) {
      firstChangedYear = periodStart;
      break;
    }
    periodStart = row.untilYear + 1;
  }
  if (firstChangedYear == null && current !== next) {
    firstChangedYear = periodStart;
  }
  if (firstChangedYear == null) {
    return null;
  }

  const before = valueAt(past, current, fromYear - 1);
  const hasBoundary = sorted.some(row => row.untilYear === fromYear - 1);
  if (before === next) {
    // the year before already holds the new value: its own past value, if any, is now redundant
    return { deleteFrom: fromYear - 1, insert: null, firstChangedYear };
  }
  return {
    deleteFrom: fromYear,
    insert: hasBoundary ? null : { untilYear: fromYear - 1, value: before },
    firstChangedYear,
  };
}

type ClassifiedEntity = { id: string; sort_code: number | null; irs_code: number | null };
type ClassifiedSortCode = {
  key: number;
  owner_id: string;
  tax_treatment: string | null;
  default_irs_code: number | null;
};

/**
 * The classification history of the entities and sort codes in the request's scope, read once.
 * Every method returns its input untouched when there is no history for it, so a tenant that never
 * dated a change pays nothing and gets today's figures.
 */
export class ClassificationTimeline {
  private sortCodeOf = new Map<string, PastValue<number | null>[]>();
  private irsCodeOf = new Map<string, PastValue<number | null>[]>();
  private taxExcludedOf = new Map<string, PastValue<boolean>[]>();
  private taxTreatmentOf = new Map<string, PastValue<string | null>[]>();
  private defaultIrsCodeOf = new Map<string, PastValue<number | null>[]>();
  private entitiesByIdCache = new WeakMap<object, Map<number, Map<string, unknown>>>();

  constructor(
    entityHistory: readonly EntityHistoryRow[] = [],
    sortCodeHistory: readonly SortCodeHistoryRow[] = [],
  ) {
    const push = <T>(map: Map<string, PastValue<T>[]>, key: string, row: PastValue<T>) => {
      const rows = map.get(key);
      if (rows) {
        rows.push(row);
      } else {
        map.set(key, [row]);
      }
    };
    for (const row of entityHistory) {
      const untilYear = row.until_year;
      if (row.field === 'SORT_CODE') {
        push(this.sortCodeOf, row.financial_entity_id, { untilYear, value: row.int_value });
      } else if (row.field === 'IRS_CODE') {
        push(this.irsCodeOf, row.financial_entity_id, { untilYear, value: row.int_value });
      } else if (row.field === 'TAX_EXCLUDED') {
        push(this.taxExcludedOf, row.financial_entity_id, { untilYear, value: !!row.bool_value });
      }
    }
    for (const row of sortCodeHistory) {
      const key = sortCodeKey(row.owner_id, row.sort_code_key);
      const untilYear = row.until_year;
      if (row.field === 'TAX_TREATMENT') {
        push(this.taxTreatmentOf, key, { untilYear, value: row.tax_treatment });
      } else if (row.field === 'DEFAULT_IRS_CODE') {
        push(this.defaultIrsCodeOf, key, { untilYear, value: row.int_value });
      }
    }
  }

  /** No entity ever had another sort code or IRS code */
  public get hasEntityHistory(): boolean {
    return this.sortCodeOf.size > 0 || this.irsCodeOf.size > 0;
  }

  public get hasSortCodeHistory(): boolean {
    return this.taxTreatmentOf.size > 0 || this.defaultIrsCodeOf.size > 0;
  }

  /** The entities that had another sort code or IRS code in some year */
  public entitiesWithHistory(): string[] {
    return [...new Set([...this.sortCodeOf.keys(), ...this.irsCodeOf.keys()])];
  }

  public pastSortCodes(entityId: string): readonly PastValue<number | null>[] {
    return this.sortCodeOf.get(entityId) ?? [];
  }

  public pastIrsCodes(entityId: string): readonly PastValue<number | null>[] {
    return this.irsCodeOf.get(entityId) ?? [];
  }

  public pastTaxExcluded(entityId: string): readonly PastValue<boolean>[] {
    return this.taxExcludedOf.get(entityId) ?? [];
  }

  public pastTaxTreatments(ownerId: string, key: number): readonly PastValue<string | null>[] {
    return this.taxTreatmentOf.get(sortCodeKey(ownerId, key)) ?? [];
  }

  public pastDefaultIrsCodes(ownerId: string, key: number): readonly PastValue<number | null>[] {
    return this.defaultIrsCodeOf.get(sortCodeKey(ownerId, key)) ?? [];
  }

  /** The entity with the sort code and own IRS code it had in the tax year */
  public entityAt<T extends ClassifiedEntity>(entity: T, year: number): T {
    const sortCodes = this.sortCodeOf.get(entity.id);
    const irsCodes = this.irsCodeOf.get(entity.id);
    if (!sortCodes && !irsCodes) {
      return entity;
    }
    const sort_code = sortCodes ? valueAt(sortCodes, entity.sort_code, year) : entity.sort_code;
    const irs_code = irsCodes ? valueAt(irsCodes, entity.irs_code, year) : entity.irs_code;
    return sort_code === entity.sort_code && irs_code === entity.irs_code
      ? entity
      : { ...entity, sort_code, irs_code };
  }

  /** The entities as they were classified in the tax year */
  public entitiesAt<T extends ClassifiedEntity>(
    entities: readonly T[],
    year: number,
  ): readonly T[] {
    return this.hasEntityHistory ? entities.map(entity => this.entityAt(entity, year)) : entities;
  }

  /**
   * A dictionary of the entities as they were classified in the tax year. The same map when there
   * is no history; otherwise built once per dictionary and year.
   */
  public entitiesByIdAt<T extends ClassifiedEntity>(
    byId: Map<string, T>,
    year: number,
  ): Map<string, T> {
    if (!this.hasEntityHistory) {
      return byId;
    }
    let byYear = this.entitiesByIdCache.get(byId);
    if (!byYear) {
      byYear = new Map();
      this.entitiesByIdCache.set(byId, byYear);
    }
    let atYear = byYear.get(year) as Map<string, T> | undefined;
    if (!atYear) {
      atYear = new Map(byId);
      for (const id of this.entitiesWithHistory()) {
        const entity = byId.get(id);
        if (entity) {
          atYear.set(id, this.entityAt(entity, year));
        }
      }
      byYear.set(year, atYear);
    }
    return atYear;
  }

  /** The sort codes with the tax treatment and default IRS code they had in the tax year */
  public sortCodesAt<T extends ClassifiedSortCode>(
    sortCodes: readonly T[],
    year: number,
  ): readonly T[] {
    if (!this.hasSortCodeHistory) {
      return sortCodes;
    }
    return sortCodes.map(sortCode => {
      const key = sortCodeKey(sortCode.owner_id, sortCode.key);
      const treatments = this.taxTreatmentOf.get(key);
      const defaults = this.defaultIrsCodeOf.get(key);
      if (!treatments && !defaults) {
        return sortCode;
      }
      return {
        ...sortCode,
        tax_treatment: treatments
          ? (valueAt(treatments, sortCode.tax_treatment, year) as T['tax_treatment'])
          : sortCode.tax_treatment,
        default_irs_code: defaults
          ? valueAt(defaults, sortCode.default_irs_code, year)
          : sortCode.default_irs_code,
      };
    });
  }

  /** Whether the tax category was tax-excluded in the tax year */
  public taxExcludedAt(
    taxCategory: { id: string; tax_excluded: boolean | null },
    year: number,
  ): boolean {
    const past = this.taxExcludedOf.get(taxCategory.id);
    return past ? valueAt(past, !!taxCategory.tax_excluded, year) : !!taxCategory.tax_excluded;
  }

  /**
   * The tax years at which the classification of the entity or of any sort code may differ from
   * the year before: the year after each past value ends. With the year 0 (before every past
   * value) they are one representative year of every period.
   */
  public periodStarts(entityId: string, sortCodes: Iterable<{ ownerId: string; key: number }>) {
    const years = new Set<number>([0]);
    const add = (rows: readonly PastValue<unknown>[] | undefined) => {
      for (const row of rows ?? []) {
        years.add(row.untilYear + 1);
      }
    };
    add(this.sortCodeOf.get(entityId));
    add(this.irsCodeOf.get(entityId));
    add(this.taxExcludedOf.get(entityId));
    for (const { ownerId, key } of sortCodes) {
      add(this.taxTreatmentOf.get(sortCodeKey(ownerId, key)));
      add(this.defaultIrsCodeOf.get(sortCodeKey(ownerId, key)));
    }
    return [...years].sort((a, b) => a - b);
  }
}

function sortCodeKey(ownerId: string, key: number): string {
  return `${ownerId}:${key}`;
}

/** A timeline with no history: every year reads the current values */
export const EMPTY_CLASSIFICATION_TIMELINE = new ClassificationTimeline();
