import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  ClassificationTimeline,
  planFieldChange,
  type EntityClassificationField,
  type PastValue,
  type SortCodeClassificationField,
} from '../helpers/classification-history.helper.js';
import type {
  IDeleteEntityClassificationHistoryFromQuery,
  IDeleteSortCodeClassificationHistoryFromQuery,
  IGetAllEntityClassificationHistoryQuery,
  IGetAllSortCodeClassificationHistoryQuery,
  IInsertEntityClassificationHistoryQuery,
  IInsertSortCodeClassificationHistoryQuery,
} from '../types.js';

const getAllEntityClassificationHistory = sql<IGetAllEntityClassificationHistoryQuery>`
  SELECT financial_entity_id, field, until_year, int_value, bool_value
  FROM accounter_schema.financial_entity_classification_history;`;

const getAllSortCodeClassificationHistory = sql<IGetAllSortCodeClassificationHistoryQuery>`
  SELECT owner_id, sort_code_key, field, until_year, tax_treatment::TEXT AS tax_treatment, int_value
  FROM accounter_schema.sort_code_classification_history;`;

const deleteEntityClassificationHistoryFrom = sql<IDeleteEntityClassificationHistoryFromQuery>`
  DELETE FROM accounter_schema.financial_entity_classification_history
  WHERE financial_entity_id = $entityId!
    AND field = $field!
    AND until_year >= $fromUntilYear!;`;

const insertEntityClassificationHistory = sql<IInsertEntityClassificationHistoryQuery>`
  INSERT INTO accounter_schema.financial_entity_classification_history
    (owner_id, financial_entity_id, field, until_year, int_value, bool_value)
  VALUES ($ownerId!, $entityId!, $field!, $untilYear!, $intValue, $boolValue);`;

const deleteSortCodeClassificationHistoryFrom = sql<IDeleteSortCodeClassificationHistoryFromQuery>`
  DELETE FROM accounter_schema.sort_code_classification_history
  WHERE owner_id = $ownerId!
    AND sort_code_key = $key!
    AND field = $field!
    AND until_year >= $fromUntilYear!;`;

const insertSortCodeClassificationHistory = sql<IInsertSortCodeClassificationHistoryQuery>`
  INSERT INTO accounter_schema.sort_code_classification_history
    (owner_id, sort_code_key, field, until_year, tax_treatment, int_value)
  VALUES (
    $ownerId!, $key!, $field!, $untilYear!,
    $taxTreatment::TEXT::accounter_schema.sort_code_tax_treatment, $intValue
  );`;

type FieldPlan<T> = NonNullable<ReturnType<typeof planFieldChange<T>>>;

/**
 * The past values of the classification the yearly reports are computed from (see
 * `classification-history.helper.ts`). Reports read `getTimeline()`; the providers that own the
 * current values write the past ones here, inside the transaction of their own update.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ClassificationHistoryProvider {
  constructor(private db: TenantAwareDBClient) {}

  private timelineCache: Promise<ClassificationTimeline> | null = null;

  /**
   * The classification history of everything in the request's scope, read once per request. With
   * `client` it is read afresh inside that transaction, for a check that a write on it follows.
   */
  public getTimeline(client?: PoolClient): Promise<ClassificationTimeline> {
    const read = (executor: PoolClient | TenantAwareDBClient) =>
      Promise.all([
        getAllEntityClassificationHistory.run(undefined, executor),
        getAllSortCodeClassificationHistory.run(undefined, executor),
      ]).then(([entities, sortCodes]) => new ClassificationTimeline(entities, sortCodes));
    if (client) {
      return read(client);
    }
    this.timelineCache ??= read(this.db);
    return this.timelineCache;
  }

  /** Writes the past values a planned change of an entity's field calls for. */
  public async applyEntityPlan(
    client: PoolClient,
    target: { ownerId: string; entityId: string; field: EntityClassificationField },
    plan: FieldPlan<number | null> | FieldPlan<boolean>,
  ): Promise<void> {
    if (plan.deleteFrom != null) {
      await deleteEntityClassificationHistoryFrom.run(
        { entityId: target.entityId, field: target.field, fromUntilYear: plan.deleteFrom },
        client,
      );
    }
    if (plan.insert) {
      const { untilYear, value } = plan.insert as PastValue<number | boolean | null>;
      await insertEntityClassificationHistory.run(
        {
          ...target,
          untilYear,
          intValue: typeof value === 'number' ? value : null,
          boolValue: typeof value === 'boolean' ? value : null,
        },
        client,
      );
    }
    this.timelineCache = null;
  }

  /** Writes the past values a planned change of a sort code's field calls for. */
  public async applySortCodePlan(
    client: PoolClient,
    target: { ownerId: string; key: number; field: SortCodeClassificationField },
    plan: FieldPlan<number | null> | FieldPlan<string | null>,
  ): Promise<void> {
    if (plan.deleteFrom != null) {
      await deleteSortCodeClassificationHistoryFrom.run(
        { ...target, fromUntilYear: plan.deleteFrom },
        client,
      );
    }
    if (plan.insert) {
      const { untilYear, value } = plan.insert as PastValue<number | string | null>;
      await insertSortCodeClassificationHistory.run(
        {
          ...target,
          untilYear,
          taxTreatment: target.field === 'TAX_TREATMENT' ? (value as string | null) : null,
          intValue: target.field === 'DEFAULT_IRS_CODE' ? (value as number | null) : null,
        },
        client,
      );
    }
    this.timelineCache = null;
  }

  public clearCache() {
    this.timelineCache = null;
  }
}
