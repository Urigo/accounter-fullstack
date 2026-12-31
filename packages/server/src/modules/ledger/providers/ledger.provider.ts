import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { LedgerLockError } from '../../../shared/errors.js';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { isLedgerDateLocked } from '../helpers/ledger-lock-date.helper.js';
import { validateLedgerRecordParams } from '../helpers/ledger-validation.helper.js';
import type {
  IDeleteLedgerRecordsByChargeIdsQuery,
  IDeleteLedgerRecordsQuery,
  IGetLedgerBalancesBeforeDateQuery,
  IGetLedgerRecordsByChargesIdsQuery,
  IGetLedgerRecordsByChargesIdsResult,
  IGetLedgerRecordsByDatesParams,
  IGetLedgerRecordsByDatesQuery,
  IGetLedgerRecordsByEntitiesQuery,
  IGetLedgerRecordsByFiltersParams,
  IGetLedgerRecordsByFiltersQuery,
  IGetLedgerRecordsByFinancialEntityIdsQuery,
  IGetLedgerRecordsByIdsQuery,
  IGetLedgerRecordsOfChargeForUpdateQuery,
  IGetLockedLedgerRecordsOfEntitiesQuery,
  IGetUnbalancedChargesBeforeDateQuery,
  IInsertLedgerRecordsParams,
  IInsertLedgerRecordsQuery,
  ILockChargeForLedgerWriteQuery,
  ILockLedgerRecordsOfChargesQuery,
  IReplaceLedgerRecordsChargeIdParams,
  IReplaceLedgerRecordsChargeIdQuery,
  IUpdateLedgerRecordParams,
  IUpdateLedgerRecordQuery,
} from '../types.js';

const getLedgerRecordsByIds = sql<IGetLedgerRecordsByIdsQuery>`
SELECT *
FROM accounter_schema.ledger_records
WHERE id IN $$ids
AND owner_id = $ownerId;`;

// The records of a charge, whichever business it belongs to: row-level security keeps the read
// inside the request's scope. Filtering by the one business the request works in would make every
// other charge in scope look as if it had no ledger.
const getLedgerRecordsByChargesIds = sql<IGetLedgerRecordsByChargesIdsQuery>`
    SELECT *
    FROM accounter_schema.ledger_records
    WHERE charge_id IN $$chargeIds;`;

const getLedgerRecordsByFinancialEntityIds = sql<IGetLedgerRecordsByFinancialEntityIdsQuery>`
    SELECT *
    FROM accounter_schema.ledger_records
    WHERE (debit_entity1 IN $$financialEntityIds
      OR debit_entity2 IN $$financialEntityIds
      OR credit_entity1 IN $$financialEntityIds
      OR credit_entity2 IN $$financialEntityIds)
      AND owner_id = $ownerId;`;

const getLedgerRecordsByDates = sql<IGetLedgerRecordsByDatesQuery>`
    SELECT *
    FROM accounter_schema.ledger_records
    WHERE invoice_date BETWEEN $fromDate AND $toDate
    AND owner_id = $ownerId;`;

// Every record that names one of the entities in any of its four slots, with no cap: the balance
// of an entity needs all of them. Unset filters are ignored, and row-level security keeps the
// read inside the request's scope.
const getLedgerRecordsByEntities = sql<IGetLedgerRecordsByEntitiesQuery>`
    SELECT *
    FROM accounter_schema.ledger_records
    WHERE ($ownerIds::UUID[] IS NULL OR owner_id = ANY ($ownerIds::UUID[]))
      AND ($entityIds::UUID[] IS NULL
        OR credit_entity1 = ANY ($entityIds::UUID[])
        OR credit_entity2 = ANY ($entityIds::UUID[])
        OR debit_entity1 = ANY ($entityIds::UUID[])
        OR debit_entity2 = ANY ($entityIds::UUID[]))
      AND ($fromDate::DATE IS NULL OR invoice_date >= $fromDate::DATE)
      AND ($toDate::DATE IS NULL OR invoice_date <= $toDate::DATE)
    ORDER BY invoice_date, id;`;

const getLedgerRecordsByFilters = sql<IGetLedgerRecordsByFiltersQuery>`
    SELECT *
    FROM accounter_schema.ledger_records
    WHERE ($chargeIds::UUID[] IS NULL OR charge_id = ANY($chargeIds::UUID[]))
      AND ($ownerIds::UUID[] IS NULL OR owner_id = ANY($ownerIds::UUID[]))
      AND ($financialEntityIds::UUID[] IS NULL OR (
            ($matchDebit1 = 1 AND debit_entity1 = ANY($financialEntityIds::UUID[]))
         OR ($matchDebit2 = 1 AND debit_entity2 = ANY($financialEntityIds::UUID[]))
         OR ($matchCredit1 = 1 AND credit_entity1 = ANY($financialEntityIds::UUID[]))
         OR ($matchCredit2 = 1 AND credit_entity2 = ANY($financialEntityIds::UUID[]))
      ))
      AND ($fromInvoiceDate::DATE IS NULL OR invoice_date >= $fromInvoiceDate)
      AND ($toInvoiceDate::DATE IS NULL OR invoice_date <= $toInvoiceDate)
      AND ($fromValueDate::DATE IS NULL OR value_date >= $fromValueDate)
      AND ($toValueDate::DATE IS NULL OR value_date <= $toValueDate)
      -- "any date" matches when *either* date falls inside the requested window,
      -- so the two bounds must be applied to the same column rather than mixed
      -- across columns (which would match a record whose invoice date is after
      -- the window and whose value date is before it).
      AND (
        ($fromAnyDate::DATE IS NULL AND $toAnyDate::DATE IS NULL)
        OR (($fromAnyDate::DATE IS NULL OR invoice_date >= $fromAnyDate)
            AND ($toAnyDate::DATE IS NULL OR invoice_date <= $toAnyDate))
        OR (($fromAnyDate::DATE IS NULL OR value_date >= $fromAnyDate)
            AND ($toAnyDate::DATE IS NULL OR value_date <= $toAnyDate))
      )
    -- Oldest first by default, newest first when asked, so that a capped result
    -- drops the oldest records rather than the newest. Each CASE is constant for
    -- the direction not asked for, so it leaves the order to the other three.
    -- (No semicolons in these comments: pgtyped reads one as the end of the query.)
    -- Postgres sorts NULLs last ascending and first descending, so newest first
    -- is the exact reverse of oldest first.
    ORDER BY
      CASE WHEN $newestFirst = 0 THEN invoice_date END ASC,
      CASE WHEN $newestFirst = 0 THEN value_date END ASC,
      CASE WHEN $newestFirst = 0 THEN id END ASC,
      CASE WHEN $newestFirst = 1 THEN invoice_date END DESC,
      CASE WHEN $newestFirst = 1 THEN value_date END DESC,
      CASE WHEN $newestFirst = 1 THEN id END DESC
    LIMIT $limit;`;

// Every one of the four entity slots contributes to the balance, so all four are
// summed. UNION ALL rather than UNION: two ledger sides that happen to share an
// entity and an amount are two real movements, and deduplicating them would
// drop one of them from the sum. The owner filter is explicit: the request's RLS
// read scope can span several businesses, and their books must not be added up.
const getLedgerBalancesBeforeDate = sql<IGetLedgerBalancesBeforeDateQuery>`
    WITH owner_records AS (SELECT *
                           FROM accounter_schema.ledger_records
                           WHERE owner_id = $ownerId
                             AND invoice_date < $beforeDate),
         grouped_entities AS (SELECT credit_entity1 AS entity_id, credit_local_amount1 AS amount
                              FROM owner_records
                              UNION ALL
                              SELECT credit_entity2, credit_local_amount2
                              FROM owner_records
                              UNION ALL
                              SELECT debit_entity1, debit_local_amount1 * -1
                              FROM owner_records
                              UNION ALL
                              SELECT debit_entity2, debit_local_amount2 * -1
                              FROM owner_records)
    SELECT entity_id, sum(amount)
    FROM grouped_entities
    WHERE entity_id IS NOT NULL
    GROUP BY entity_id;`;

// An amount counts only in a slot that names an account, as in the balances above. A charge
// balances under half an agora, the tolerance ledger generation has.
const getUnbalancedChargesBeforeDate = sql<IGetUnbalancedChargesBeforeDateQuery>`
    WITH record_sides AS (SELECT charge_id,
                                 invoice_date < $beforeDate AS is_before,
                                 CASE WHEN debit_entity1 IS NULL THEN 0 ELSE COALESCE(debit_local_amount1, 0) END
                                   + CASE WHEN debit_entity2 IS NULL THEN 0 ELSE COALESCE(debit_local_amount2, 0) END AS debit,
                                 CASE WHEN credit_entity1 IS NULL THEN 0 ELSE COALESCE(credit_local_amount1, 0) END
                                   + CASE WHEN credit_entity2 IS NULL THEN 0 ELSE COALESCE(credit_local_amount2, 0) END AS credit
                          FROM accounter_schema.ledger_records
                          WHERE owner_id = $ownerId)
    SELECT charge_id,
           sum(debit) FILTER (WHERE is_before) AS debit_before,
           sum(credit) FILTER (WHERE is_before) AS credit_before,
           sum(debit) AS debit,
           sum(credit) AS credit
    FROM record_sides
    GROUP BY charge_id
    HAVING abs(sum(debit - credit) FILTER (WHERE is_before)) >= 0.005
    ORDER BY charge_id;`;

const updateLedgerRecord = sql<IUpdateLedgerRecordQuery>`
  UPDATE accounter_schema.ledger_records
  SET
  charge_id = COALESCE(
    $chargeId,
    charge_id
  ),
  credit_entity1 = COALESCE(
    $creditEntity1,
    credit_entity1
  ),
  credit_entity2 = COALESCE(
    $creditEntity2,
    credit_entity2
  ),
  credit_foreign_amount1 = COALESCE(
    $creditForeignAmount1,
    credit_foreign_amount1
  ),
  credit_foreign_amount2 = COALESCE(
    $creditForeignAmount2,
    credit_foreign_amount2
  ),
  credit_local_amount1 = COALESCE(
    $creditLocalAmount1,
    credit_local_amount1
  ),
  credit_local_amount2 = COALESCE(
    $creditLocalAmount2,
    credit_local_amount2
  ),
  currency = COALESCE(
    $currency,
    currency
  ),
  debit_entity1 = COALESCE(
    $debitEntity1,
    debit_entity1
  ),
  debit_entity2 = COALESCE(
    $debitEntity2,
    debit_entity2
  ),
  debit_foreign_amount1 = COALESCE(
    $debitForeignAmount1,
    debit_foreign_amount1
  ),
  debit_foreign_amount2 = COALESCE(
    $debitForeignAmount2,
    debit_foreign_amount2
  ),
  debit_local_amount1 = COALESCE(
    $debitLocalAmount1,
    debit_local_amount1
  ),
  debit_local_amount2 = COALESCE(
    $debitLocalAmount2,
    debit_local_amount2
  ),
  description = COALESCE(
    $description,
    description
  ),
  invoice_date = COALESCE(
    $invoiceDate,
    invoice_date
  ),
  reference1 = COALESCE(
    $reference,
    reference1
  ),
  value_date = COALESCE(
    $valueDate,
    value_date
  )
  WHERE
    id = $ledgerId
    AND owner_id = $ownerId
  RETURNING *;
`;

const insertLedgerRecords = sql<IInsertLedgerRecordsQuery>`
  INSERT INTO accounter_schema.ledger_records (
    charge_id,
    credit_entity1,
    credit_entity2,
    credit_foreign_amount1,
    credit_foreign_amount2,
    credit_local_amount1,
    credit_local_amount2,
    currency,
    debit_entity1,
    debit_entity2,
    debit_foreign_amount1,
    debit_foreign_amount2,
    debit_local_amount1,
    debit_local_amount2,
    description,
    invoice_date,
    owner_id,
    reference1,
    value_date
  )
  VALUES $$ledgerRecords(
    chargeId!,
    creditEntity1,
    creditEntity2,
    creditForeignAmount1,
    creditForeignAmount2,
    creditLocalAmount1,
    creditLocalAmount2,
    currency!,
    debitEntity1,
    debitEntity2,
    debitForeignAmount1,
    debitForeignAmount2,
    debitLocalAmount1,
    debitLocalAmount2,
    description,
    invoiceDate!,
    ownerId!,
    reference,
    valueDate!
  )
  RETURNING *;
`;

const deleteLedgerRecords = sql<IDeleteLedgerRecordsQuery>`
  DELETE FROM accounter_schema.ledger_records
  WHERE id IN $$ledgerRecordIds
  AND owner_id = $ownerId;
`;

const lockLedgerRecordsOfCharges = sql<ILockLedgerRecordsOfChargesQuery>`
  SELECT id, charge_id, locked, owner_id, invoice_date, value_date
  FROM accounter_schema.ledger_records
  WHERE charge_id IN $$chargeIds
  AND owner_id = $ownerId
  FOR UPDATE;
`;

// The locked records that name one of the entities: flagged as locked, whoever owns them, or of
// this owner and dated on or before its ledger lock date (a null date matches no record).
const getLockedLedgerRecordsOfEntities = sql<IGetLockedLedgerRecordsOfEntitiesQuery>`
  SELECT id, debit_entity1, debit_entity2, credit_entity1, credit_entity2
  FROM accounter_schema.ledger_records
  WHERE (debit_entity1 = ANY ($entityIds::UUID[])
      OR debit_entity2 = ANY ($entityIds::UUID[])
      OR credit_entity1 = ANY ($entityIds::UUID[])
      OR credit_entity2 = ANY ($entityIds::UUID[]))
    AND (locked IS TRUE
      OR (owner_id = $ownerId
        AND (invoice_date <= $ledgerLock::DATE OR value_date <= $ledgerLock::DATE)));
`;

const deleteLedgerRecordsByChargeIds = sql<IDeleteLedgerRecordsByChargeIdsQuery>`
  DELETE FROM accounter_schema.ledger_records
  WHERE charge_id IN $$chargeIds
  AND owner_id = $ownerId;
`;

const replaceLedgerRecordsChargeId = sql<IReplaceLedgerRecordsChargeIdQuery>`
  UPDATE accounter_schema.ledger_records
    SET
    charge_id = $assertChargeID
  WHERE
    charge_id = $replaceChargeID
  RETURNING *
`;

// Takes the charge row for the rest of the transaction. FOR NO KEY UPDATE makes ledger writers of
// one charge wait for each other, and leaves inserts that only reference the charge free to go.
const lockChargeForLedgerWrite = sql<ILockChargeForLedgerWriteQuery>`
  SELECT id
  FROM accounter_schema.charges
  WHERE id = $chargeId!
  FOR NO KEY UPDATE;
`;

// Row locks on the charge's records until the transaction ends, so the ledger lock (an UPDATE of
// these rows) cannot flag them between the check and the write.
const getLedgerRecordsOfChargeForUpdate = sql<IGetLedgerRecordsOfChargeForUpdateQuery>`
  SELECT *
  FROM accounter_schema.ledger_records
  WHERE charge_id = $chargeId!
  AND owner_id = $ownerId!
  FOR UPDATE;
`;

/**
 * Fallback cap for a filtered ledger search that names no `limit`. The table is
 * the largest in the schema, so an unbounded read is a foot-gun — a caller that
 * genuinely wants more rows asks for them explicitly.
 */
export const DEFAULT_LEDGER_RECORDS_LIMIT = 10_000;

/** The account slots a ledger record can reference a financial entity in. */
export const LEDGER_RECORD_ACCOUNTS = [
  'DEBIT_ACCOUNT_1',
  'DEBIT_ACCOUNT_2',
  'CREDIT_ACCOUNT_1',
  'CREDIT_ACCOUNT_2',
] as const;

export type LedgerRecordAccount = (typeof LEDGER_RECORD_ACCOUNTS)[number];

/** Caller-facing filters for {@link LedgerProvider.getLedgerRecordsByFilters}. */
export type LedgerRecordsFiltersParams = {
  fromInvoiceDate?: TimelessDateString | null;
  toInvoiceDate?: TimelessDateString | null;
  fromValueDate?: TimelessDateString | null;
  toValueDate?: TimelessDateString | null;
  fromAnyDate?: TimelessDateString | null;
  toAnyDate?: TimelessDateString | null;
  financialEntityIds?: readonly string[] | null;
  financialEntityAccounts?: readonly LedgerRecordAccount[] | null;
  ownerIds?: readonly string[] | null;
  chargeIds?: readonly string[] | null;
  limit?: number | null;
  /**
   * Order by invoice date, value date and id descending instead of ascending, so that when more
   * records match than `limit`, the oldest are the ones left out. Defaults to ascending.
   */
  newestFirst?: boolean | null;
};

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LedgerProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchLedgerRecordsByIds(ids: readonly string[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const ledgerRecords = await getLedgerRecordsByIds.run(
      {
        ids,
        ownerId,
      },
      this.db,
    );
    return findByKeys(ids, ledgerRecords, record => record.id);
  }

  public getLedgerRecordsByIdLoader = new DataLoader((ledgerIds: readonly string[]) =>
    this.batchLedgerRecordsByIds(ledgerIds),
  );

  private async batchLedgerRecordsByChargesIds(ids: readonly string[]) {
    const ledgerRecords = await getLedgerRecordsByChargesIds.run({ chargeIds: ids }, this.db);
    return filterByKeys(ids, ledgerRecords, record => record.charge_id);
  }

  public getLedgerRecordsByChargesIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchLedgerRecordsByChargesIds(keys),
  );

  private async batchLedgerRecordsByFinancialEntityIds(ids: readonly string[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const ledgerRecords = await getLedgerRecordsByFinancialEntityIds.run(
      {
        financialEntityIds: ids,
        ownerId,
      },
      this.db,
    );
    return ids.map(id =>
      ledgerRecords.filter(record =>
        [
          record.debit_entity1,
          record.debit_entity2,
          record.credit_entity1,
          record.credit_entity2,
        ].includes(id),
      ),
    );
  }

  public getLedgerRecordsByFinancialEntityIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchLedgerRecordsByFinancialEntityIds(keys),
  );
  public async getLedgerRecordsByDates(params: IGetLedgerRecordsByDatesParams) {
    // the active business's settings are only needed to fill in an owner that is not given
    const ownerId =
      params.ownerId ?? (await this.adminContextProvider.getVerifiedAdminContext()).ownerId;
    return getLedgerRecordsByDates.run(reassureOwnerIdExists(params, ownerId), this.db);
  }

  /**
   * The ledger records that name any of `entityIds` (in any slot), by invoice date. Each filter
   * that is unset or empty is ignored: no `entityIds` means every record in the scope. Unlike
   * {@link getLedgerRecordsByFilters} it has no cap, since an entity's balance needs every record.
   */
  public getLedgerRecordsByEntities(params: {
    ownerIds?: readonly string[] | null;
    entityIds?: readonly string[] | null;
    fromDate?: TimelessDateString | null;
    toDate?: TimelessDateString | null;
  }) {
    const idsOrNull = (ids?: readonly string[] | null) => (ids?.length ? [...ids] : null);
    return getLedgerRecordsByEntities
      .run(
        {
          ownerIds: idsOrNull(params.ownerIds),
          entityIds: idsOrNull(params.entityIds),
          fromDate: params.fromDate ?? null,
          toDate: params.toDate ?? null,
        },
        this.db,
      )
      .then(records => {
        records.map(record => this.getLedgerRecordsByIdLoader.prime(record.id, record));
        return records;
      });
  }

  public getLedgerRecordsByFilters(params: LedgerRecordsFiltersParams) {
    const isChargeIds = !!params.chargeIds?.filter(Boolean).length;
    const isOwnerIds = !!params.ownerIds?.filter(Boolean).length;
    const isFinancialEntityIds = !!params.financialEntityIds?.filter(Boolean).length;

    // An empty/omitted account list means "any account slot" — narrowing to a
    // subset is opt-in, so an unspecified filter must not silently match nothing.
    const accounts = params.financialEntityAccounts?.length
      ? params.financialEntityAccounts
      : LEDGER_RECORD_ACCOUNTS;

    const fullParams: IGetLedgerRecordsByFiltersParams = {
      // A NULL list means no filter. Spread rather than pass the caller's readonly arrays straight through:
      // the generated params take mutable arrays.
      chargeIds: isChargeIds ? [...params.chargeIds!] : null,
      ownerIds: isOwnerIds ? [...params.ownerIds!] : null,
      financialEntityIds: isFinancialEntityIds ? [...params.financialEntityIds!] : null,
      matchDebit1: accounts.includes('DEBIT_ACCOUNT_1') ? 1 : 0,
      matchDebit2: accounts.includes('DEBIT_ACCOUNT_2') ? 1 : 0,
      matchCredit1: accounts.includes('CREDIT_ACCOUNT_1') ? 1 : 0,
      matchCredit2: accounts.includes('CREDIT_ACCOUNT_2') ? 1 : 0,
      fromInvoiceDate: params.fromInvoiceDate ?? null,
      toInvoiceDate: params.toInvoiceDate ?? null,
      fromValueDate: params.fromValueDate ?? null,
      toValueDate: params.toValueDate ?? null,
      fromAnyDate: params.fromAnyDate ?? null,
      toAnyDate: params.toAnyDate ?? null,
      limit: params.limit ?? DEFAULT_LEDGER_RECORDS_LIMIT,
      newestFirst: params.newestFirst ? 1 : 0,
    };

    return getLedgerRecordsByFilters.run(fullParams, this.db).then(records => {
      records.map(record => this.getLedgerRecordsByIdLoader.prime(record.id, record));
      return records;
    });
  }

  /**
   * Each account's balance (credit minus debit, in local currency) from the owner's ledger records
   * dated strictly before `beforeDate`. For an opening balance on 1 January pass that 1 January:
   * a record dated 31 December of the year before, the day year-end revaluations and accruals are
   * booked, belongs to the opening. The owner defaults to the admin context's.
   */
  public async getLedgerBalancesBeforeDate(params: {
    beforeDate: TimelessDateString;
    ownerId?: string | null;
  }) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return getLedgerBalancesBeforeDate.run(reassureOwnerIdExists(params, ownerId), this.db);
  }

  /**
   * The owner's charges whose ledger records dated strictly before `beforeDate` do not balance:
   * what those records add up to on each side, and what the whole ledger of the charge does. The
   * charge is dated across that date when its whole ledger balances, and is wrong when it does not.
   */
  public async getUnbalancedChargesBeforeDate(params: {
    beforeDate: TimelessDateString;
    ownerId: string;
  }) {
    return getUnbalancedChargesBeforeDate.run(params, this.db);
  }

  /**
   * The ledger lock date of a record's owner, for a write on `client`. The ledger lock has two
   * parts:
   * - this date: nothing may be written on or before it (moving it back reopens the period);
   * - the per-record `locked` flag, set when locking: reported records never change, even after
   *   the date is moved back (see `assertNotFlagged`).
   *
   * The date is the stored one, read inside the write's transaction with the owner's admin-context
   * row share-locked (`AdminContextProvider.getLedgerLockForWrite`), never the one the request
   * cached when it began: a request can read its context while the ledger is open and write minutes
   * later, after the year was locked. An owner whose admin context the request cannot lock falls
   * back to the cached date.
   */
  private async getLockDate(
    client: PoolClient,
    ownerId?: string | null,
  ): Promise<TimelessDateString | null | undefined> {
    const stored = await this.adminContextProvider.getLedgerLockForWrite(client, ownerId);
    if (stored !== undefined || !ownerId) {
      return stored;
    }
    const ownerContext = await this.adminContextProvider.adminContextByOwnerIdLoader.load(ownerId);
    return ownerContext?.ledgerLock;
  }

  /**
   * Runs a ledger write in a transaction that starts by share-locking the request owner's
   * admin-context row, so the lock date cannot move until the write is committed. On a caller's
   * `client` the write joins that transaction; the caller should have taken the same lock first
   * (see `AdminContextProvider.getLedgerLockForWrite` on the order).
   */
  private async inWriteScope<T>(
    client: PoolClient | undefined,
    write: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const run = async (scope: PoolClient) => {
      await this.adminContextProvider.getLedgerLockForWrite(scope);
      return write(scope);
    };
    return client ? run(client) : this.db.transaction(run);
  }

  /** Throws if any existing record carries the per-record lock flag. */
  private assertNotFlagged(records: readonly ({ locked?: boolean | null } | undefined)[]) {
    if (records.some(record => record?.locked)) {
      throw new LedgerLockError();
    }
  }

  /**
   * Throws if any of the records is dated on or before its owner's ledger lock, as stored when the
   * write's transaction reads it on `client`.
   */
  private async assertNotLocked(
    client: PoolClient,
    records: readonly {
      ownerId?: string | null | void;
      invoiceDate?: TimelessDateString | null | void;
      valueDate?: TimelessDateString | null | void;
    }[],
  ) {
    const lockDates = new Map<string | null, TimelessDateString | null | undefined>();
    for (const record of records) {
      const ownerId = record.ownerId || null;
      if (!lockDates.has(ownerId)) {
        lockDates.set(ownerId, await this.getLockDate(client, ownerId));
      }
      const lockDate = lockDates.get(ownerId);
      if (isLedgerDateLocked(lockDate, record.invoiceDate || null, record.valueDate || null)) {
        throw new LedgerLockError(
          `Cannot write ledger records dated on or before the ledger lock date (${lockDate})`,
        );
      }
    }
  }

  public async updateLedgerRecord(params: IUpdateLedgerRecordParams) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    try {
      return await this.inWriteScope(undefined, async client => {
        // validate the record isn't locked (flag or date), and isn't moved into the locked period.
        // Read past the cache: the flag may have been set since the request loaded the record.
        if (params.ledgerId) {
          const record = await this.getLedgerRecordsByIdLoader
            .clear(params.ledgerId)
            .load(params.ledgerId);
          if (record) {
            this.assertNotFlagged([record]);
            await this.assertNotLocked(client, [
              {
                ownerId: record.owner_id,
                invoiceDate: record.invoice_date,
                valueDate: record.value_date,
              },
              {
                ownerId: record.owner_id,
                invoiceDate: params.invoiceDate,
                valueDate: params.valueDate,
              },
            ]);
          }
        }
        return updateLedgerRecord.run(reassureOwnerIdExists(params, ownerId), client);
      });
    } finally {
      this.clearCache();
    }
  }

  public async insertLedgerRecords(params: IInsertLedgerRecordsParams, client?: PoolClient) {
    if (params.ledgerRecords.length === 0) return [];

    this.clearCache();
    const { defaultLocalCurrency } = await this.adminContextProvider.getVerifiedAdminContext();
    params.ledgerRecords.map(record => validateLedgerRecordParams(record, defaultLocalCurrency));
    return this.inWriteScope(client, async scope => {
      await this.assertNotLocked(scope, params.ledgerRecords);
      return insertLedgerRecords.run(params, scope);
    });
  }

  /**
   * Starts a write to one charge's ledger, inside a `transaction()` scope: share-locks the owner's
   * admin-context row (so the ledger lock date cannot move under the write), locks the charge row,
   * then reads and locks the charge's stored records, on the scope's client and past the DataLoader
   * cache. The locks hold until the scope ends, and are taken in the order every other writer uses. Null when the charge is not there to lock (deleted,
   * or not the request's).
   *
   * The charge row lock makes ledger writers of one charge take turns: without it, two requests that
   * read a charge's ledger and then write it both act on the same state and both write, and no
   * unique constraint can catch the second one (a charge has many records). The record locks make
   * the ledger lock (`LedgerRecordsLockProvider`, an UPDATE of the records that does not touch the
   * charge) wait for the scope, so the `locked` flags read here still hold when the scope writes.
   */
  public async lockChargeLedger(
    chargeId: string,
    client: PoolClient,
  ): Promise<IGetLedgerRecordsByChargesIdsResult[] | null> {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await this.adminContextProvider.getLedgerLockForWrite(client);
    const [charge] = await lockChargeForLedgerWrite.run({ chargeId }, client);
    if (!charge) {
      return null;
    }
    return getLedgerRecordsOfChargeForUpdate.run({ chargeId, ownerId }, client);
  }

  /**
   * Stores the first generated ledger of a charge, unless the charge already has records. The check
   * and the insert run in one transaction under the charge's lock (see `lockChargeLedger`), so
   * first reads of a charge that run at once (two fields of one response, a prefetch and a click,
   * two tabs) store it once. Answers the records it inserted: none when the charge had records.
   */
  public async insertInitialLedgerRecords(
    chargeId: string,
    ledgerRecords: IInsertLedgerRecordsParams['ledgerRecords'],
  ) {
    if (ledgerRecords.length === 0) return [];

    const { defaultLocalCurrency } = await this.adminContextProvider.getVerifiedAdminContext();
    ledgerRecords.map(record => validateLedgerRecordParams(record, defaultLocalCurrency));
    try {
      return await this.db.transaction(async client => {
        const stored = await this.lockChargeLedger(chargeId, client);
        if (!stored || stored.length > 0) {
          return [];
        }
        await this.assertNotLocked(client, ledgerRecords);
        return insertLedgerRecords.run({ ledgerRecords }, client);
      });
    } finally {
      // After the commit, not before: a read that ran meanwhile may have cached the empty ledger.
      this.clearCache();
    }
  }

  /**
   * Deletes stored records on a `transaction()` scope's client, as read and locked there by
   * `lockChargeLedger`. Refuses the lot if any of them is flagged as locked or dated on or before
   * the ledger lock date: their row locks keep the flag from changing until the scope ends.
   */
  public async deleteLedgerRecordsOnClient(
    records: readonly IGetLedgerRecordsByChargesIdsResult[],
    client: PoolClient,
  ) {
    if (records.length === 0) return;
    this.assertNotFlagged(records);
    await this.assertNotLocked(
      client,
      records.map(record => ({
        ownerId: record.owner_id,
        invoiceDate: record.invoice_date,
        valueDate: record.value_date,
      })),
    );

    this.clearCache();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await deleteLedgerRecords.run(
      { ledgerRecordIds: records.map(record => record.id), ownerId },
      client,
    );
  }

  /** First-ledger generations started in this request, by charge id. See `generateInitialLedgerOnce`. */
  private initialLedgerGenerations = new Map<string, Promise<void>>();

  /**
   * Runs `generate` once per charge in this request. Every field that asks for a charge's ledger to be
   * generated if missing (`Charge.ledger(generateIfMissing: true)`, under any alias) waits for that one
   * generation instead of running its own.
   */
  public generateInitialLedgerOnce(chargeId: string, generate: () => Promise<void>): Promise<void> {
    const generation = this.initialLedgerGenerations.getOrInsertComputed(chargeId, () =>
      generate(),
    );
    return generation;
  }

  private async deleteLedgerRecordsByIds(ids: readonly string[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    try {
      await this.inWriteScope(undefined, async client => {
        // validate none are locked, on records read past the cache
        for (const id of ids) {
          this.getLedgerRecordsByIdLoader.clear(id);
        }
        const records = await this.getLedgerRecordsByIdLoader.loadMany(ids);
        await this.assertNotLocked(
          client,
          records.map(record => {
            if (record instanceof Error) {
              throw record;
            }
            this.assertNotFlagged([record]);
            return {
              ownerId: record?.owner_id,
              invoiceDate: record?.invoice_date,
              valueDate: record?.value_date,
            };
          }),
        );
        await deleteLedgerRecords.run({ ledgerRecordIds: ids, ownerId }, client);
      });
    } finally {
      this.clearCache();
    }
    return ids.map(_id => void 0);
  }

  public deleteLedgerRecordsByIdLoader = new DataLoader(
    (keys: readonly string[]) => this.deleteLedgerRecordsByIds(keys),
    { cache: false },
  );

  /**
   * Deletes the ledger records of the given charges, refusing (with `LedgerLockError`) when any
   * of them is flagged as locked or dated on or before the ledger lock date. A plain method rather
   * than a DataLoader, so that it can run inside a caller's `transaction()` scope: the lock checks
   * and the delete all run on its `client`.
   *
   * The lock date is read inside the transaction (see `getLockDate`), and the check locks the
   * records it reads (`FOR UPDATE`) until the transaction ends, so a concurrent `lockLedgerRecords`
   * cannot lock them between the check and the delete. Without a
   * `client` it opens a transaction of its own for that.
   */
  public async deleteLedgerRecordsByChargeIds(chargeIds: readonly string[], client?: PoolClient) {
    if (chargeIds.length === 0) {
      return;
    }
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();

    await this.inWriteScope(client, async db => {
      const records = await lockLedgerRecordsOfCharges.run({ chargeIds, ownerId }, db);
      this.assertNotFlagged(records);
      await this.assertNotLocked(
        db,
        records.map(r => ({
          ownerId: r.owner_id,
          invoiceDate: r.invoice_date,
          valueDate: r.value_date,
        })),
      );
      this.clearCache();
      await deleteLedgerRecordsByChargeIds.run({ chargeIds, ownerId }, db);
    });
  }

  /**
   * Refuses (`LedgerLockError`) a merge of charges that would change a locked ledger record. A
   * record is locked when it carries the `locked` flag or is dated (invoice or value date) on or
   * before the owner's ledger lock date. A merge moves the records of the merged charges to the
   * base charge, which changes them, so a merged charge may hold no locked record.
   * Open records may move into a base charge that has locked records: those stay as they are, and
   * a regeneration of the base charge posts what it changes in the open period.
   *
   * Runs on the merge's transaction `client`: the lock date is read under the admin-context row
   * lock `moveLedgerLock` takes, and the records are read `FOR UPDATE`, so neither the lock nor
   * the records can change between this check and the move.
   */
  public async assertMergeOfChargesLeavesLockedRecords(
    baseChargeId: string,
    chargeIdsToMerge: readonly string[],
    client: PoolClient,
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const ledgerLock = await this.adminContextProvider.getLedgerLockForUpdate(client);
    const chargeIds = [baseChargeId, ...chargeIdsToMerge];
    const records = await lockLedgerRecordsOfCharges.run({ chargeIds, ownerId }, client);

    const withLockedRecords = new Set<string>();
    for (const record of records) {
      if (
        record.charge_id &&
        (record.locked || isLedgerDateLocked(ledgerLock, record.invoice_date, record.value_date))
      ) {
        withLockedRecords.add(record.charge_id);
      }
    }

    const lockedChargeId = chargeIdsToMerge.find(id => withLockedRecords.has(id));
    if (lockedChargeId) {
      // The other way round works when no other charge has a locked record.
      const reversible = withLockedRecords.size === 1;
      throw new LedgerLockError(
        reversible
          ? `Charge ID="${lockedChargeId}" has locked ledger records, which a merge would move to another charge, so it cannot be merged into another charge. Make it the base charge and merge the other charge into it instead.`
          : `Charge ID="${lockedChargeId}" has locked ledger records, which a merge would move to another charge, so these charges cannot be merged.`,
        { chargeIds: [...withLockedRecords], ledgerLock },
      );
    }
  }

  /**
   * Which of the entities are named (in any debit or credit slot) by a locked ledger record:
   * one that carries the `locked` flag, or one of the request's owner dated on or before
   * `ledgerLock`. Pass the lock date read with `AdminContextProvider.getLedgerLockForUpdate` on
   * the same transaction `client`, so that it cannot move before the caller writes.
   */
  public async getEntitiesWithLockedRecords(
    entityIds: readonly string[],
    ledgerLock: TimelessDateString | null,
    client: PoolClient,
  ): Promise<Set<string>> {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const records = await getLockedLedgerRecordsOfEntities.run(
      { entityIds: [...entityIds], ownerId, ledgerLock },
      client,
    );
    const named = new Set(
      records.flatMap(record => [
        record.debit_entity1,
        record.debit_entity2,
        record.credit_entity1,
        record.credit_entity2,
      ]),
    );
    return new Set(entityIds.filter(id => named.has(id)));
  }

  public replaceLedgerRecordsChargeId(
    params: IReplaceLedgerRecordsChargeIdParams,
    client?: PoolClient,
  ) {
    this.clearCache();
    return replaceLedgerRecordsChargeId.run(params, client ?? this.db);
  }

  public clearCache() {
    this.getLedgerRecordsByIdLoader.clearAll();
    this.getLedgerRecordsByChargesIdLoader.clearAll();
    this.getLedgerRecordsByFinancialEntityIdLoader.clearAll();
  }
}
