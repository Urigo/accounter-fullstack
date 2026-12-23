import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import {
  LockedPeriodClassificationError,
  lockedPeriodClassificationMessage,
} from '../../../shared/errors.js';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import type {
  IDeleteFinancialEntityQuery,
  IGetAllFinancialEntitiesQuery,
  IGetAllFinancialEntitiesResult,
  IGetDefaultIrsCodesQuery,
  IGetFinancialEntitiesByIdsQuery,
  IGetFinancialEntitiesByIdsResult,
  IGetFinancialEntitiesUsedInYearQuery,
  IGetFinancialEntityForUpdateQuery,
  IInsertFinancialEntitiesParams,
  IInsertFinancialEntitiesQuery,
  IReplaceFinancialEntitiesQuery,
  IUpdateFinancialEntityParams,
  IUpdateFinancialEntityQuery,
} from '../types.js';
import { BusinessesOperationProvider } from './businesses-operation.provider.js';
import { BusinessesProvider } from './businesses.provider.js';
import { LockedPeriodUseProvider } from './locked-period-use.provider.js';
import { TaxCategoriesProvider } from './tax-categories.provider.js';

const getFinancialEntitiesByIds = sql<IGetFinancialEntitiesByIdsQuery>`
    SELECT *
    FROM accounter_schema.financial_entities
    WHERE id IN $$ids;`;

const getFinancialEntityForUpdate = sql<IGetFinancialEntityForUpdateQuery>`
    SELECT *
    FROM accounter_schema.financial_entities
    WHERE id = $id!
    FOR UPDATE;`;

const getDefaultIrsCodes = sql<IGetDefaultIrsCodesQuery>`
    SELECT sc.key, sc.owner_id, sc.default_irs_code
    FROM accounter_schema.sort_codes sc
    WHERE sc.owner_id = ANY($ownerIds!::UUID[])
      AND sc.key = ANY($keys!::INTEGER[]);`;

const getAllFinancialEntities = sql<IGetAllFinancialEntitiesQuery>`
    SELECT *
    FROM accounter_schema.financial_entities;`;

// The entities in use in a calendar year: a debit or credit entity of a ledger record by its invoice
// date (the date the yearly reports go by), the business of a transaction by its event date, the
// debtor or creditor of a document by its date, or the debtor or creditor of a misc expense by its
// invoice date. RLS scopes every source table to the current business scope.
const getFinancialEntitiesUsedInYear = sql<IGetFinancialEntitiesUsedInYearQuery>`
    SELECT fe.*
    FROM accounter_schema.financial_entities fe
    WHERE fe.id IN (
      SELECT entity.id
      FROM accounter_schema.ledger_records lr
      CROSS JOIN LATERAL (
        VALUES (lr.debit_entity1), (lr.debit_entity2), (lr.credit_entity1), (lr.credit_entity2)
      ) AS entity(id)
      WHERE lr.invoice_date >= make_date($year::INTEGER, 1, 1)
        AND lr.invoice_date < make_date($year::INTEGER + 1, 1, 1)
      UNION
      SELECT t.business_id
      FROM accounter_schema.transactions t
      WHERE t.event_date >= make_date($year::INTEGER, 1, 1)
        AND t.event_date < make_date($year::INTEGER + 1, 1, 1)
      UNION
      SELECT entity.id
      FROM accounter_schema.documents d
      CROSS JOIN LATERAL (VALUES (d.debtor_id), (d.creditor_id)) AS entity(id)
      WHERE d.date >= make_date($year::INTEGER, 1, 1)
        AND d.date < make_date($year::INTEGER + 1, 1, 1)
      UNION
      SELECT entity.id
      FROM accounter_schema.misc_expenses me
      CROSS JOIN LATERAL (VALUES (me.debtor_id), (me.creditor_id)) AS entity(id)
      WHERE me.invoice_date >= make_date($year::INTEGER, 1, 1)
        AND me.invoice_date < make_date($year::INTEGER + 1, 1, 1)
    );`;

const updateFinancialEntity = sql<IUpdateFinancialEntityQuery>`
  UPDATE accounter_schema.financial_entities
  SET
  name = COALESCE(
    $name,
    name
  ),
  sort_code = COALESCE(
    $sortCode,
    sort_code
  ),
  type = COALESCE(
    $type,
    type
  ),
  irs_code = CASE
    WHEN $clearIrsCode::BOOLEAN IS TRUE THEN NULL
    ELSE COALESCE($irsCode, irs_code)
  END,
  is_active = COALESCE(
    $isActive,
    is_active
  )
  WHERE
    id = $financialEntityId
  RETURNING *;
`;

const insertFinancialEntities = sql<IInsertFinancialEntitiesQuery>`
  INSERT INTO accounter_schema.financial_entities (type, owner_id, name, sort_code, irs_code, is_active)
  VALUES $$financialEntities(type, ownerId, name!, sortCode, irsCode, isActive)
  RETURNING *;`;

const deleteFinancialEntity = sql<IDeleteFinancialEntityQuery>`
    DELETE FROM accounter_schema.financial_entities
    WHERE id = $financialEntityId
    RETURNING id;
  `;

const replaceFinancialEntities = sql<IReplaceFinancialEntitiesQuery>`
  WITH ledger_debit1 AS (
    UPDATE accounter_schema.ledger_records
    SET debit_entity1 = $targetEntityId
    WHERE debit_entity1 = $entityIdToReplace
    RETURNING id
  ),
  ledger_debit2 AS (
    UPDATE accounter_schema.ledger_records
    SET debit_entity2 = $targetEntityId
    WHERE debit_entity2 = $entityIdToReplace
    RETURNING id
  ),
  ledger_credit1 AS (
    UPDATE accounter_schema.ledger_records
    SET credit_entity1 = $targetEntityId
    WHERE credit_entity1 = $entityIdToReplace
    RETURNING id
  ),
  ledger_credit2 AS (
    UPDATE accounter_schema.ledger_records
    SET credit_entity2 = $targetEntityId
    WHERE credit_entity2 = $entityIdToReplace
    RETURNING id
  ),
  misc_expenses_creditor AS (
    UPDATE accounter_schema.misc_expenses
    SET creditor_id = $targetEntityId
    WHERE creditor_id = $entityIdToReplace
    RETURNING id
  )
  UPDATE accounter_schema.misc_expenses
    SET debtor_id = $targetEntityId
    WHERE debtor_id = $entityIdToReplace
  RETURNING id;
`;

/** The fields of an update that classify the entity in the reports. */
type ClassificationParams = Pick<
  IUpdateFinancialEntityParams,
  'sortCode' | 'irsCode' | 'clearIrsCode'
>;

type ClassificationChange = {
  sortCode?: { from: number | null; to: number | null };
  /** The entity's own IRS code; null is "follows the default IRS code of its sort code" */
  irsCode?: { from: number | null; to: number | null };
};

/**
 * What an update really changes of an entity's classification, compared with the stored row.
 * A null sort code in an update keeps the stored one, so a sort code is never cleared. A null
 * IRS code keeps the stored one too, unless `clearIrsCode` is set.
 */
function classificationChange(
  current: Pick<IGetFinancialEntitiesByIdsResult, 'sort_code' | 'irs_code'>,
  params: ClassificationParams,
): ClassificationChange | null {
  const change: ClassificationChange = {};
  const sortCode = params.sortCode ?? current.sort_code;
  if (sortCode !== current.sort_code) {
    change.sortCode = { from: current.sort_code, to: sortCode };
  }
  const irsCode = params.clearIrsCode === true ? null : (params.irsCode ?? current.irs_code);
  if (irsCode !== current.irs_code) {
    change.irsCode = { from: current.irs_code, to: irsCode };
  }
  return Object.keys(change).length > 0 ? change : null;
}

/** The sort code of an owner, as the key of a map of the default IRS codes. */
const sortCodeOf = (ownerId: string | null, sortCode: number) => `${ownerId}:${sortCode}`;

/**
 * Which parts of a change move the entity in the reports of the years it has records in.
 *
 * Another sort code always does. Another IRS code of the entity's own does only when the code the
 * reports resolve for it changes: they read the entity's own IRS code, or else the default IRS
 * code of its sort code (`irsCodesByEntity`, `groupLedgerRecordsByIrsCode`). So giving an entity
 * the code it already inherits, or clearing a code equal to the default, changes no report.
 */
function reportedChanges(
  entity: Pick<IGetFinancialEntitiesByIdsResult, 'sort_code' | 'irs_code' | 'owner_id'>,
  change: ClassificationChange,
  defaultIrsCodes: ReadonlyMap<string, number | null>,
): Array<'sort code' | 'IRS code'> {
  const changes: Array<'sort code' | 'IRS code'> = [];
  if (change.sortCode) {
    changes.push('sort code');
  }
  if (change.irsCode) {
    const defaultOf = (sortCode: number | null) =>
      sortCode == null
        ? null
        : (defaultIrsCodes.get(sortCodeOf(entity.owner_id, sortCode)) ?? null);
    const sortCode = change.sortCode ? change.sortCode.to : entity.sort_code;
    const before = entity.irs_code ?? defaultOf(entity.sort_code);
    const after = change.irsCode.to ?? defaultOf(sortCode);
    if (before !== after) {
      changes.push('IRS code');
    }
  }
  return changes;
}

/**
 * `Business "Acme"`, or `Businesses "Acme", "Beta" and 3 more`. Each form is one whole phrase,
 * which the client translates.
 */
function describeEntities(
  entities: readonly Pick<IGetFinancialEntitiesByIdsResult, 'name' | 'type'>[],
): string {
  const NAMED = 5;
  const types = new Set(entities.map(entity => entity.type));
  const type = types.size === 1 ? entities[0]?.type : undefined;
  const names = entities
    .slice(0, NAMED)
    .map(entity => `"${entity.name}"`)
    .join(', ');
  const more = entities.length - Math.min(entities.length, NAMED);
  if (type === 'business') {
    if (entities.length === 1) return `Business ${names}`;
    return more > 0 ? `Businesses ${names} and ${more} more` : `Businesses ${names}`;
  }
  if (type === 'tax_category') {
    if (entities.length === 1) return `Tax category ${names}`;
    return more > 0 ? `Tax categories ${names} and ${more} more` : `Tax categories ${names}`;
  }
  if (entities.length === 1) return `Financial entity ${names}`;
  return more > 0 ? `Financial entities ${names} and ${more} more` : `Financial entities ${names}`;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FinancialEntitiesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private businessesProvider: BusinessesProvider,
    private businessesOperationProvider: BusinessesOperationProvider,
    private taxCategoriesProvider: TaxCategoriesProvider,
    private adminContextProvider: AdminContextProvider,
    private auditLogsProvider: AuditLogsProvider,
    private lockedPeriodUseProvider: LockedPeriodUseProvider,
  ) {}

  private async batchFinancialEntitiesByIds(ids: readonly string[]) {
    const financialEntities = await getFinancialEntitiesByIds.run(
      {
        ids,
      },
      this.db,
    );
    return findByKeys(ids, financialEntities, fe => fe.id);
  }

  public getFinancialEntityByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchFinancialEntitiesByIds(keys),
  );

  private allFinancialEntitiesCache: Promise<IGetAllFinancialEntitiesResult[]> | null = null;
  public getAllFinancialEntities() {
    if (this.allFinancialEntitiesCache) {
      return this.allFinancialEntitiesCache;
    }
    const result = getAllFinancialEntities.run(undefined, this.db).then(entities => {
      entities.map(entity => {
        this.getFinancialEntityByIdLoader.prime(entity.id, entity);
      });
      return entities;
    });
    this.allFinancialEntitiesCache = result;
    return result;
  }

  /**
   * The entities in use in a calendar year: in a ledger record, transaction, document or misc
   * expense of that year. See the query for the date each source goes by.
   */
  public getFinancialEntitiesUsedInYear(year: number): Promise<IGetAllFinancialEntitiesResult[]> {
    return getFinancialEntitiesUsedInYear.run({ year }, this.db);
  }

  /** Returns a map of sort_code → entity ids, built once per request from the cached entity list. */
  private entityBySortCodeMapCache: Promise<Map<number, string[]>> | null = null;
  public getEntityBySortCodeMap(): Promise<Map<number, string[]>> {
    if (this.entityBySortCodeMapCache) return this.entityBySortCodeMapCache;
    this.entityBySortCodeMapCache = this.getAllFinancialEntities().then(entities => {
      const map = new Map<number, string[]>();
      for (const entity of entities) {
        if (entity.sort_code == null) continue;
        const bucket = map.get(entity.sort_code);
        if (bucket) {
          bucket.push(entity.id);
        } else {
          map.set(entity.sort_code, [entity.id]);
        }
      }
      return map;
    });
    return this.entityBySortCodeMapCache;
  }

  /**
   * The refusal for an update that would change the classification of entities the locked period
   * uses, or null when the update is free to go through. Run it on the transaction that writes:
   * it holds the admin-context row lock until that transaction ends.
   *
   * An entity counts when one of the owner's ledger records dated on or before the ledger lock
   * date posts to it, and the update either moves it to another sort code or changes the IRS code
   * the reports resolve for it (see `reportedChanges`). Any other sort code counts, not only one
   * the reports treat differently: the reports of a year read the sort code itself (the P&L
   * line, the tax treatment, the default IRS code, the trial balance group, the account in the
   * uniform format file), so the same records would be reported elsewhere.
   */
  private async lockedPeriodRefusal(
    client: PoolClient,
    entities: readonly IGetFinancialEntitiesByIdsResult[],
    params: ClassificationParams,
  ): Promise<LockedPeriodClassificationError | null> {
    const changing = entities.flatMap(entity => {
      const change = classificationChange(entity, params);
      return change ? [{ entity, change }] : [];
    });
    if (changing.length === 0) {
      return null;
    }
    const lockedUse = await this.lockedPeriodUseProvider.getLockedPeriodUse(
      client,
      changing.map(({ entity }) => entity.id),
    );
    const locked = changing.filter(({ entity }) => lockedUse?.reopenToByEntity.has(entity.id));
    if (!lockedUse || locked.length === 0) {
      return null;
    }

    // Read after the admin-context row lock is taken: a change of a default IRS code takes the
    // same lock (`SortCodesProvider.updateSortCode`), so the two cannot pass each other.
    const defaultIrsCodes = new Map<string, number | null>();
    if (locked.some(({ change }) => change.irsCode)) {
      const sortCodes = await getDefaultIrsCodes.run(
        {
          ownerIds: [...new Set(locked.flatMap(({ entity }) => entity.owner_id ?? []))],
          keys: [
            ...new Set(
              locked.flatMap(({ entity, change }) => [
                ...(entity.sort_code == null ? [] : [entity.sort_code]),
                ...(change.sortCode?.to == null ? [] : [change.sortCode.to]),
              ]),
            ),
          ],
        },
        client,
      );
      for (const sortCode of sortCodes) {
        defaultIrsCodes.set(sortCodeOf(sortCode.owner_id, sortCode.key), sortCode.default_irs_code);
      }
    }

    const refused = locked.flatMap(({ entity, change }) => {
      const what = reportedChanges(entity, change, defaultIrsCodes);
      return what.length > 0 ? [{ entity, what }] : [];
    });
    if (refused.length === 0) {
      return null;
    }
    // the earliest of the dates: ISO dates sort as text
    const reopenTo = refused
      .map(({ entity }) => lockedUse.reopenToByEntity.get(entity.id)!)
      .reduce((earliest, date) => (date < earliest ? date : earliest));
    const sortCodeRefused = refused.some(entry => entry.what.includes('sort code'));
    const irsCodeRefused = refused.some(entry => entry.what.includes('IRS code'));
    const what =
      sortCodeRefused && irsCodeRefused
        ? 'sort code and IRS code'
        : sortCodeRefused
          ? 'sort code'
          : 'IRS code';
    return new LockedPeriodClassificationError(
      lockedPeriodClassificationMessage({
        subject: describeEntities(refused.map(({ entity }) => entity)),
        what,
        ledgerLock: lockedUse.ledgerLock,
        reopenTo,
        plural: refused.length > 1,
      }),
      {
        financialEntityIds: refused.map(({ entity }) => entity.id),
        ledgerLock: lockedUse.ledgerLock,
        reopenTo,
      },
    );
  }

  /**
   * Refuses (`LockedPeriodClassificationError`) an update of several entities before any of them
   * is written, when it would change the classification of entities the locked period uses (see
   * `updateFinancialEntity`). The refusal names all of them, so a batch is not refused one entity
   * at a time. Each write still makes its own check, under the lock it writes with.
   */
  public async assertClassificationChangeAllowed(
    financialEntityIds: readonly string[],
    params: ClassificationParams,
  ): Promise<void> {
    const asksForChange =
      params.sortCode != null || params.irsCode != null || params.clearIrsCode === true;
    if (financialEntityIds.length === 0 || !asksForChange) {
      return;
    }
    await this.db.transaction(async client => {
      const entities = await getFinancialEntitiesByIds.run({ ids: financialEntityIds }, client);
      const refusal = await this.lockedPeriodRefusal(client, entities, params);
      if (refusal) {
        throw refusal;
      }
    });
  }

  /**
   * Updates a financial entity. Returns the updated row, or nothing when there is no such entity.
   *
   * The reports of every year are computed from the current sort code and IRS code of the
   * entities their ledger records post to. So moving an entity to another sort code, or a change
   * of its own IRS code that changes the code the reports resolve for it, is refused
   * (`LockedPeriodClassificationError`) when a ledger record on or before the owner's ledger lock
   * date posts to it. Every change of either is written to the audit log when it goes through.
   * The check, the update and the log entry share one transaction that holds the admin-context
   * row lock, so the ledger lock cannot move in between.
   */
  public async updateFinancialEntity(
    params: IUpdateFinancialEntityParams,
    { userId }: { userId?: string | null } = {},
  ) {
    const id = params.financialEntityId;
    if (!id) {
      return [];
    }
    try {
      return await this.db.transaction(async client => {
        const [current] = await getFinancialEntityForUpdate.run({ id }, client);
        if (!current) {
          return [];
        }
        const refusal = await this.lockedPeriodRefusal(client, [current], params);
        if (refusal) {
          throw refusal;
        }

        const updated = await updateFinancialEntity.run(params, client);

        const change = classificationChange(current, params);
        if (change) {
          const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
          await this.auditLogsProvider.log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'FINANCIAL_ENTITY_CLASSIFICATION_CHANGED',
              entity: 'FinancialEntity',
              entityId: current.id,
              details: { name: current.name, type: current.type, ...change },
            },
            client,
          );
        }
        return updated;
      });
    } finally {
      this.invalidateFinancialEntityById(id);
    }
  }

  public insertFinancialEntity(
    params: IInsertFinancialEntitiesParams['financialEntities'][number],
    client?: PoolClient,
  ) {
    this.allFinancialEntitiesCache = null;
    return insertFinancialEntities.run({ financialEntities: [params] }, client ?? this.db);
  }

  private async batchInsertFinancialEntities(
    newFinancialEntities: readonly IInsertFinancialEntitiesParams['financialEntities'][number][],
  ) {
    const financialEntities = await insertFinancialEntities.run(
      {
        financialEntities: newFinancialEntities,
      },
      this.db,
    );
    return newFinancialEntities.map(fe => financialEntities.find(f => f.name === fe.name) ?? null);
  }

  public insertFinancialEntitiesLoader = new DataLoader(
    (financialEntities: readonly IInsertFinancialEntitiesParams['financialEntities'][number][]) =>
      this.batchInsertFinancialEntities(financialEntities),
    {
      cache: false,
    },
  );

  public async deleteFinancialEntityById(financialEntityId: string) {
    const entity = await this.getFinancialEntityByIdLoader.load(financialEntityId);
    if (!entity) {
      throw new Error(`Financial entity with id ${financialEntityId} not found`);
    }
    if (entity.id === entity.owner_id) {
      throw new Error('Cannot delete owner entity');
    }

    this.invalidateFinancialEntityById(financialEntityId);

    // remove business
    const deleteBusiness =
      entity.type === 'business'
        ? this.businessesOperationProvider.deleteBusinessById(financialEntityId)
        : Promise.resolve();

    // remove tax category
    const deleteTaxCategory =
      entity.type === 'tax_category'
        ? this.taxCategoriesProvider.deleteTaxCategoryById(financialEntityId)
        : Promise.resolve();

    await Promise.all([deleteBusiness, deleteTaxCategory]);

    // TODO: should remove ledger, misc expenses?

    // delete entity
    await deleteFinancialEntity.run({ financialEntityId }, this.db);
  }

  public async replaceFinancialEntity(
    targetEntityId: string,
    entityIdToReplace: string,
    deleteEntity: boolean = false,
  ) {
    const [entityToReplace, entity] = await Promise.all([
      this.getFinancialEntityByIdLoader.load(entityIdToReplace),
      this.getFinancialEntityByIdLoader.load(targetEntityId),
    ]);
    if (!entityToReplace) {
      throw new Error(`Financial entity with id ${entityIdToReplace} not found`);
    }
    if (!entity) {
      throw new Error(`Financial entity with id ${targetEntityId} not found`);
    }
    if (entityToReplace.type !== entity.type) {
      throw new Error('Cannot replace entities of different types');
    }
    if (entityToReplace.id === entityToReplace.owner_id) {
      throw new Error('Cannot replace owner entity');
    }
    this.invalidateFinancialEntityById(entityIdToReplace);
    this.invalidateFinancialEntityById(targetEntityId);

    // convert ledger, misc expenses
    await replaceFinancialEntities.run({ targetEntityId, entityIdToReplace }, this.db);

    // convert business
    const businessReplacementPromise =
      entity.type === 'business'
        ? this.businessesProvider.replaceBusiness(targetEntityId, entityIdToReplace).then(() => {
            if (deleteEntity)
              this.businessesOperationProvider.deleteBusinessById(entityIdToReplace);
          })
        : Promise.resolve();

    // convert tax category
    const taxCategoryReplacementPromise =
      entity.type === 'tax_category'
        ? this.taxCategoriesProvider.replaceTaxCategory(
            targetEntityId,
            entityIdToReplace,
            deleteEntity,
          )
        : Promise.resolve();

    await Promise.all([businessReplacementPromise, taxCategoryReplacementPromise]);

    if (deleteEntity) {
      await this.deleteFinancialEntityById(entityIdToReplace);
    }
  }

  public invalidateFinancialEntityById(financialEntityId: string) {
    this.businessesProvider.invalidateBusinessById(financialEntityId);
    this.taxCategoriesProvider.invalidateTaxCategoryById(financialEntityId);
    this.allFinancialEntitiesCache = null;
    this.getFinancialEntityByIdLoader.clear(financialEntityId);
  }

  public clearCache() {
    this.taxCategoriesProvider.clearCache();
    this.businessesProvider.clearCache();
    this.getFinancialEntityByIdLoader.clearAll();
    this.allFinancialEntitiesCache = null;
  }
}
