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
import {
  assertClassificationFromYear,
  planFieldChange,
  valueAt,
  type ClassificationTimeline,
} from '../helpers/classification-history.helper.js';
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
import { ClassificationHistoryProvider } from './classification-history.provider.js';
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

/**
 * The fields of an update that classify the entity in the reports, and the tax year the change
 * starts from. Without `fromYear` a change covers every year.
 */
type ClassificationParams = Pick<
  IUpdateFinancialEntityParams,
  'sortCode' | 'irsCode' | 'clearIrsCode'
> & {
  fromYear?: number | null;
  /** The year the IRS code change starts from, when it is not `fromYear` */
  irsCodeFromYear?: number | null;
};

type NewFinancialEntity = IInsertFinancialEntitiesParams['financialEntities'][number];

type ClassificationChange = {
  sortCode?: { from: number | null; to: number | null };
  /** The entity's own IRS code; null is "follows the default IRS code of its sort code" */
  irsCode?: { from: number | null; to: number | null };
  /** The tax year the change starts from; absent when it covers every year */
  fromYear?: number;
};

type FieldPlan = NonNullable<ReturnType<typeof planFieldChange<number | null>>>;

/** What an update changes of one entity's classification, and in which years the reports see it. */
type EntityClassificationPlan = {
  entity: IGetFinancialEntitiesByIdsResult;
  sortCode: FieldPlan | null;
  irsCode: FieldPlan | null;
  /** For the audit log */
  change: ClassificationChange;
  /** The parts of the change that move the entity in the reports of some year */
  reported: Array<'sort code' | 'IRS code'>;
  /** The earliest tax year whose reports the change moves the entity in; 0 is "every year" */
  firstReportedYear: number;
};

/** The sort code of an owner, as the key of a map of the default IRS codes. */
const sortCodeOf = (ownerId: string | null, sortCode: number) => `${ownerId}:${sortCode}`;

/**
 * What an update really changes of an entity's classification, compared with what is stored: the
 * current values and the past ones (see `planFieldChange`). A null sort code in an update keeps
 * the stored one, so a sort code is never cleared. A null IRS code keeps the stored one too,
 * unless `clearIrsCode` is set. Null when the update changes no year.
 *
 * `reported` says which parts move the entity in the reports of some year. Another sort code
 * always does. Another IRS code of the entity's own does only when the code the reports resolve
 * for it changes: they read the entity's own IRS code of the year, or else the default IRS code
 * that its sort code of the year had that year (`irsCodesByEntity`,
 * `groupLedgerRecordsByIrsCode`). So giving an entity the code it already inherits, or clearing a
 * code equal to the default, changes no report.
 */
function planClassificationChange(
  entity: IGetFinancialEntitiesByIdsResult,
  params: ClassificationParams,
  timeline: ClassificationTimeline,
  defaultIrsCodes: ReadonlyMap<string, number | null>,
): EntityClassificationPlan | null {
  const fromYear = params.fromYear ?? null;
  const irsCodeFromYear = params.irsCodeFromYear ?? fromYear;
  const pastSortCodes = timeline.pastSortCodes(entity.id);
  const pastIrsCodes = timeline.pastIrsCodes(entity.id);
  const nextIrsCode = params.clearIrsCode === true ? null : (params.irsCode ?? undefined);
  const sortCode =
    params.sortCode == null
      ? null
      : planFieldChange(pastSortCodes, entity.sort_code, params.sortCode, fromYear);
  const irsCode =
    nextIrsCode === undefined
      ? null
      : planFieldChange(pastIrsCodes, entity.irs_code, nextIrsCode, irsCodeFromYear);
  if (!sortCode && !irsCode) {
    return null;
  }

  const change: ClassificationChange = {};
  if (sortCode) {
    change.sortCode = {
      from: valueAt(pastSortCodes, entity.sort_code, sortCode.firstChangedYear ?? 0),
      to: params.sortCode!,
    };
  }
  if (irsCode) {
    change.irsCode = {
      from: valueAt(pastIrsCodes, entity.irs_code, irsCode.firstChangedYear ?? 0),
      to: nextIrsCode!,
    };
  }
  if (fromYear != null) {
    change.fromYear = fromYear;
  }

  // One year of every period in which the classification of the entity, or the default IRS code
  // of a sort code it has in some year, stays the same, from the first year the update reaches.
  const sortCodes = new Set<number>(
    [entity.sort_code, ...pastSortCodes.map(past => past.value), params.sortCode ?? null].filter(
      (key): key is number => key != null,
    ),
  );
  const starts = timeline.periodStarts(
    entity.id,
    entity.owner_id ? [...sortCodes].map(key => ({ ownerId: entity.owner_id!, key })) : [],
  );
  const firstYear = fromYear ?? 0;
  const years = [...new Set([firstYear, ...starts.filter(year => year > firstYear)])];
  const defaultAt = (key: number | null, year: number) =>
    key == null || !entity.owner_id
      ? null
      : valueAt(
          timeline.pastDefaultIrsCodes(entity.owner_id, key),
          defaultIrsCodes.get(sortCodeOf(entity.owner_id, key)) ?? null,
          year,
        );
  const reported = new Set<'sort code' | 'IRS code'>();
  let firstReportedYear: number | null = null;
  for (const year of years.sort((a, b) => a - b)) {
    const sortCodeBefore = valueAt(pastSortCodes, entity.sort_code, year);
    const sortCodeAfter = sortCode ? params.sortCode! : sortCodeBefore;
    const irsCodeBefore = valueAt(pastIrsCodes, entity.irs_code, year);
    const irsCodeAfter = irsCode && year >= (irsCodeFromYear ?? 0) ? nextIrsCode! : irsCodeBefore;
    const sortCodeMoves = sortCodeBefore !== sortCodeAfter;
    const irsCodeMoves =
      (irsCodeBefore ?? defaultAt(sortCodeBefore, year)) !==
      (irsCodeAfter ?? defaultAt(sortCodeAfter, year));
    if (sortCodeMoves) {
      reported.add('sort code');
    }
    if (irsCode && irsCodeMoves) {
      reported.add('IRS code');
    }
    if ((sortCodeMoves || irsCodeMoves) && firstReportedYear == null) {
      firstReportedYear = year;
    }
  }
  return {
    entity,
    sortCode,
    irsCode,
    change,
    reported: [...reported],
    firstReportedYear: firstReportedYear ?? firstYear,
  };
}

/**
 * How an update leaves out an IRS code that the entity would follow its sort code to anyway: the
 * code is the default of the sort code it has after the update, in every year the code would
 * apply to. Such a code is not stored, because a copy of the default would stay behind when the
 * default, or the sort code, changes. Null when the update stores its code, or keeps the stored one.
 *
 * It leaves out no more than the update's own code: `clearFromYear` is the first year from which
 * the entity has none of its own, null for every year. When the update names no year and sends the
 * code the entity has now, its own or the one it follows its sort code to, that is the year after
 * the last past code, so the codes of earlier years stay.
 *
 * Only a real change counts. Sending the values an entity already has again leaves them as they
 * are, a copy that was stored in the past included.
 */
function repeatsSortCodeDefault(
  entity: IGetFinancialEntitiesByIdsResult,
  params: ClassificationParams,
  timeline: ClassificationTimeline,
  defaultIrsCodes: ReadonlyMap<string, number | null>,
): { clearFromYear: number | null } | null {
  const { irsCode } = params;
  const ownerId = entity.owner_id;
  if (irsCode == null || params.clearIrsCode === true || !ownerId) {
    return null;
  }
  const fromYear = params.fromYear ?? null;
  const pastSortCodes = timeline.pastSortCodes(entity.id);
  const pastIrsCodes = timeline.pastIrsCodes(entity.id);
  const movesSortCode =
    params.sortCode != null &&
    planFieldChange(pastSortCodes, entity.sort_code, params.sortCode, fromYear) != null;
  const changesIrsCode = planFieldChange(pastIrsCodes, entity.irs_code, irsCode, fromYear) != null;
  if (!movesSortCode && !changesIrsCode) {
    return null;
  }
  // An entity with no code of its own that stays under its sort code already has the code sent, or
  // the code does not repeat the default and is stored.
  const hasCodeNow = !changesIrsCode || (entity.irs_code == null && !movesSortCode);
  const clearFromYear =
    hasCodeNow && fromYear == null && pastIrsCodes.length > 0
      ? Math.max(...pastIrsCodes.map(past => past.untilYear)) + 1
      : fromYear;

  const keys = new Set(
    (movesSortCode
      ? [params.sortCode]
      : [entity.sort_code, ...pastSortCodes.map(past => past.value)]
    ).filter((key): key is number => key != null),
  );
  const firstYear = clearFromYear ?? 0;
  const starts = timeline.periodStarts(
    entity.id,
    [...keys].map(key => ({ ownerId, key })),
  );
  const repeats = [firstYear, ...starts.filter(year => year > firstYear)].every(year => {
    const key = movesSortCode ? params.sortCode! : valueAt(pastSortCodes, entity.sort_code, year);
    return (
      key != null &&
      valueAt(
        timeline.pastDefaultIrsCodes(ownerId, key),
        defaultIrsCodes.get(sortCodeOf(ownerId, key)) ?? null,
        year,
      ) === irsCode
    );
  });
  return repeats ? { clearFromYear } : null;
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
    private classificationHistoryProvider: ClassificationHistoryProvider,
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
  ): Promise<{
    refusal: LockedPeriodClassificationError | null;
    plans: EntityClassificationPlan[];
    /** The entities whose new IRS code is not stored (see `repeatsSortCodeDefault`) */
    followSortCode: ReadonlySet<string>;
  }> {
    assertClassificationFromYear(params.fromYear);
    const asksForChange =
      params.sortCode != null || params.irsCode != null || params.clearIrsCode === true;
    if (entities.length === 0 || !asksForChange) {
      return { refusal: null, plans: [], followSortCode: new Set() };
    }
    // Taken first: a change of a default IRS code takes the same lock
    // (`SortCodesProvider.updateSortCode`), so the two cannot pass each other, and the history
    // and the default IRS codes read below are the ones the write is made against.
    await this.adminContextProvider.getLedgerLockForUpdate(client);
    const timeline = await this.classificationHistoryProvider.getTimeline(client);
    const defaultIrsCodes = new Map<string, number | null>();
    const ownerIds = [...new Set(entities.flatMap(entity => entity.owner_id ?? []))];
    const keys = [
      ...new Set(
        entities.flatMap(entity => [
          ...(entity.sort_code == null ? [] : [entity.sort_code]),
          ...timeline.pastSortCodes(entity.id).flatMap(past => past.value ?? []),
          ...(params.sortCode == null ? [] : [params.sortCode]),
        ]),
      ),
    ];
    if (ownerIds.length > 0 && keys.length > 0) {
      for (const sortCode of await getDefaultIrsCodes.run({ ownerIds, keys }, client)) {
        defaultIrsCodes.set(sortCodeOf(sortCode.owner_id, sortCode.key), sortCode.default_irs_code);
      }
    }

    const followSortCode = new Set<string>();
    const plans = entities.flatMap(entity => {
      const follows = repeatsSortCodeDefault(entity, params, timeline, defaultIrsCodes);
      if (follows) {
        followSortCode.add(entity.id);
      }
      const plan = planClassificationChange(
        entity,
        follows
          ? {
              ...params,
              irsCode: null,
              clearIrsCode: true,
              irsCodeFromYear: follows.clearFromYear,
            }
          : params,
        timeline,
        defaultIrsCodes,
      );
      return plan ? [plan] : [];
    });
    const reported = plans.filter(plan => plan.reported.length > 0);
    if (reported.length === 0) {
      return { refusal: null, plans, followSortCode };
    }
    const lockedUse = await this.lockedPeriodUseProvider.getLockedPeriodUse(
      client,
      reported.map(({ entity }) => entity.id),
      new Map(reported.map(plan => [plan.entity.id, plan.firstReportedYear])),
    );
    const refused = reported.filter(({ entity }) => lockedUse?.reopenToByEntity.has(entity.id));
    if (!lockedUse || refused.length === 0) {
      return { refusal: null, plans, followSortCode };
    }
    // the earliest of the dates: ISO dates sort as text
    const reopenTo = refused
      .map(({ entity }) => lockedUse.reopenToByEntity.get(entity.id)!)
      .reduce((earliest, date) => (date < earliest ? date : earliest));
    const earliestFromYear = Math.max(
      ...refused.map(({ entity }) => lockedUse.earliestFromYearByEntity.get(entity.id) ?? 0),
    );
    const sortCodeRefused = refused.some(entry => entry.reported.includes('sort code'));
    const irsCodeRefused = refused.some(entry => entry.reported.includes('IRS code'));
    const what =
      sortCodeRefused && irsCodeRefused
        ? 'sort code and IRS code'
        : sortCodeRefused
          ? 'sort code'
          : 'IRS code';
    return {
      plans,
      followSortCode,
      refusal: new LockedPeriodClassificationError(
        lockedPeriodClassificationMessage({
          subject: describeEntities(refused.map(({ entity }) => entity)),
          what,
          ledgerLock: lockedUse.ledgerLock,
          reopenTo,
          earliestFromYear,
          plural: refused.length > 1,
        }),
        {
          financialEntityIds: refused.map(({ entity }) => entity.id),
          ledgerLock: lockedUse.ledgerLock,
          reopenTo,
          earliestFromYear,
        },
      ),
    };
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
      const { refusal } = await this.lockedPeriodRefusal(client, entities, params);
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
   * A new IRS code that only repeats the default of the sort code is not stored (see
   * `repeatsSortCodeDefault`). The check, the update and the log entry share one transaction that
   * holds the admin-context row lock, so the ledger lock cannot move in between.
   */
  public async updateFinancialEntity(
    params: IUpdateFinancialEntityParams & { fromYear?: number | null },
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
        const {
          refusal,
          plans: [plan],
          followSortCode,
        } = await this.lockedPeriodRefusal(client, [current], params);
        if (refusal) {
          throw refusal;
        }

        const { fromYear: _fromYear, ...values } = params;
        if (followSortCode.has(current.id)) {
          values.irsCode = null;
          values.clearIrsCode = true;
        }
        const updated = await updateFinancialEntity.run(values, client);

        if (plan) {
          const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
          const target = { ownerId: current.owner_id ?? ownerId, entityId: current.id };
          if (plan.sortCode) {
            await this.classificationHistoryProvider.applyEntityPlan(
              client,
              { ...target, field: 'SORT_CODE' },
              plan.sortCode,
            );
          }
          if (plan.irsCode) {
            await this.classificationHistoryProvider.applyEntityPlan(
              client,
              { ...target, field: 'IRS_CODE' },
              plan.irsCode,
            );
          }
          await this.auditLogsProvider.log(
            {
              ownerId,
              userId: userId ?? undefined,
              action: 'FINANCIAL_ENTITY_CLASSIFICATION_CHANGED',
              entity: 'FinancialEntity',
              entityId: current.id,
              details: { name: current.name, type: current.type, ...plan.change },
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

  /**
   * The entities to insert, each without an IRS code that only repeats the default of its sort
   * code in every year: it follows the sort code instead (see `repeatsSortCodeDefault`).
   */
  private async withoutRepeatedIrsCodes(
    entities: readonly NewFinancialEntity[],
    client?: PoolClient,
  ): Promise<NewFinancialEntity[]> {
    const ownerIds = new Set<string>();
    const keys = new Set<number>();
    for (const { ownerId, sortCode, irsCode } of entities) {
      if (irsCode != null && sortCode != null && ownerId) {
        ownerIds.add(ownerId);
        keys.add(sortCode);
      }
    }
    if (keys.size === 0) {
      return [...entities];
    }
    const [sortCodes, timeline] = await Promise.all([
      getDefaultIrsCodes.run({ ownerIds: [...ownerIds], keys: [...keys] }, client ?? this.db),
      this.classificationHistoryProvider.getTimeline(client),
    ]);
    const defaultIrsCodes = new Map(
      sortCodes.map(sortCode => [
        sortCodeOf(sortCode.owner_id, sortCode.key),
        sortCode.default_irs_code,
      ]),
    );
    return entities.map(entity => {
      const { ownerId, sortCode, irsCode } = entity;
      const repeats =
        irsCode != null &&
        sortCode != null &&
        !!ownerId &&
        defaultIrsCodes.get(sortCodeOf(ownerId, sortCode)) === irsCode &&
        timeline.pastDefaultIrsCodes(ownerId, sortCode).every(past => past.value === irsCode);
      return repeats ? { ...entity, irsCode: null } : entity;
    });
  }

  public async insertFinancialEntity(params: NewFinancialEntity, client?: PoolClient) {
    const financialEntities = await this.withoutRepeatedIrsCodes([params], client);
    this.allFinancialEntitiesCache = null;
    return insertFinancialEntities.run({ financialEntities }, client ?? this.db);
  }

  private async batchInsertFinancialEntities(newFinancialEntities: readonly NewFinancialEntity[]) {
    const financialEntities = await insertFinancialEntities.run(
      { financialEntities: await this.withoutRepeatedIrsCodes(newFinancialEntities) },
      this.db,
    );
    return newFinancialEntities.map(fe => financialEntities.find(f => f.name === fe.name) ?? null);
  }

  public insertFinancialEntitiesLoader = new DataLoader(
    (financialEntities: readonly NewFinancialEntity[]) =>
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
        ? this.businessesProvider.replaceBusiness(targetEntityId, entityIdToReplace)
        : Promise.resolve();

    // convert tax category
    const taxCategoryReplacementPromise =
      entity.type === 'tax_category'
        ? this.taxCategoriesProvider.replaceTaxCategory(targetEntityId, entityIdToReplace)
        : Promise.resolve();

    await Promise.all([businessReplacementPromise, taxCategoryReplacementPromise]);

    // also deletes the business or tax category row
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
