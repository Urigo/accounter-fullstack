import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { LedgerLockError } from '../../../shared/errors.js';
import { getTimelessDateYear } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { ClassificationHistoryProvider } from '../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import { isLedgerRecordFrozen } from '../../ledger/helpers/ledger-lock-reconcile.helper.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../ledger/types.js';
import { PROFIT_LOSS_SORT_CODES } from '../../reports/helpers/profit-and-loss.helper.js';
import { isKeptAsReported } from '../../reports/helpers/reported-year.helper.js';
import type {
  IDeletePriorPeriodAdjustmentQuery,
  IGetPriorPeriodAdjustmentsByChargeIdsQuery,
  IGetPriorPeriodAdjustmentsByOwnerIdsQuery,
  IGetTripsOverYearEndPaidByChargeQuery,
  IUpsertPriorPeriodAdjustmentQuery,
} from '../types.js';

const getPriorPeriodAdjustmentsByChargeIds = sql<IGetPriorPeriodAdjustmentsByChargeIdsQuery>`
  SELECT charge_id, belongs_to_year
  FROM accounter_schema.charge_prior_period_adjustments
  WHERE charge_id IN $$chargeIds;`;

// Row-level security shows the rows of every business in the read scope, so the owner is part of
// the condition: a business is never taxed by the marks of another
const getPriorPeriodAdjustmentsByOwnerIds = sql<IGetPriorPeriodAdjustmentsByOwnerIdsQuery>`
  SELECT owner_id, charge_id, belongs_to_year
  FROM accounter_schema.charge_prior_period_adjustments
  WHERE owner_id IN $$ownerIds;`;

const upsertPriorPeriodAdjustment = sql<IUpsertPriorPeriodAdjustmentQuery>`
  INSERT INTO accounter_schema.charge_prior_period_adjustments (charge_id, owner_id, belongs_to_year)
  SELECT id, owner_id, $belongsToYear!
  FROM accounter_schema.charges
  WHERE id = $chargeId! AND owner_id = $ownerId!
  ON CONFLICT (charge_id) DO UPDATE SET belongs_to_year = EXCLUDED.belongs_to_year
  RETURNING charge_id;`;

const deletePriorPeriodAdjustment = sql<IDeletePriorPeriodAdjustmentQuery>`
  DELETE FROM accounter_schema.charge_prior_period_adjustments
  WHERE charge_id = $chargeId! AND owner_id = $ownerId!
  RETURNING charge_id;`;

// The trips are found by the expenses the charge paid, as the tax computation finds the charge of an
// expense, and not by the trip the charge is linked to. A company event has no excess expenses
const getTripsOverYearEndPaidByCharge = sql<IGetTripsOverYearEndPaidByChargeQuery>`
  SELECT bt.name,
    EXTRACT(YEAR FROM min(a.arrival))::INTEGER AS "from_year!",
    EXTRACT(YEAR FROM max(a.departure))::INTEGER AS "to_year!"
  FROM accounter_schema.business_trips bt
  JOIN accounter_schema.business_trips_attendees a
    ON a.business_trip_id = bt.id
  WHERE bt.owner_id = $ownerId!
    AND bt.kind <> 'WELFARE'
    AND bt.id IN (
      SELECT e.business_trip_id
      FROM accounter_schema.extended_business_trip_transactions e
      WHERE $chargeId! = ANY (e.charge_ids))
  GROUP BY bt.id, bt.name
  HAVING EXTRACT(YEAR FROM min(a.arrival)) < EXTRACT(YEAR FROM max(a.departure))
  ORDER BY bt.name, bt.id;`;

type LedgerRecordAccounts = Pick<
  IGetLedgerRecordsByDatesResult,
  'invoice_date' | 'debit_entity1' | 'debit_entity2' | 'credit_entity1' | 'credit_entity2'
>;

/**
 * The charges whose income or expense belongs to an earlier tax year than the one it is booked in
 * (`charge_prior_period_adjustments`). The tax computation (`calculateYearTax`) takes what such a
 * charge books after that year out of the taxable income of the year it is booked in.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargePriorPeriodProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private ledgerProvider: LedgerProvider,
    private authContextProvider: AuthContextProvider,
    private auditLogsProvider: AuditLogsProvider,
    private financialEntitiesProvider: FinancialEntitiesProvider,
    private classificationHistoryProvider: ClassificationHistoryProvider,
  ) {}

  private async batchYearsByChargeIds(chargeIds: readonly string[]) {
    const rows = await getPriorPeriodAdjustmentsByChargeIds.run({ chargeIds }, this.db);
    const years = new Map(rows.map(row => [row.charge_id, row.belongs_to_year]));
    return chargeIds.map(id => years.get(id) ?? null);
  }

  /** The earlier tax year a charge is marked as belonging to, or null */
  public getYearByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchYearsByChargeIds(chargeIds),
  );

  private async batchYearsByOwnerIds(ownerIds: readonly string[]) {
    const rows = await getPriorPeriodAdjustmentsByOwnerIds.run({ ownerIds }, this.db);
    const byOwner = new Map(ownerIds.map(id => [id, new Map<string, number>()]));
    for (const row of rows) {
      byOwner.get(row.owner_id)?.set(row.charge_id, row.belongs_to_year);
    }
    return ownerIds.map(id => byOwner.get(id)!);
  }

  /** Every marked charge of a business, by charge id, with the year it belongs to */
  public getYearsByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchYearsByOwnerIds(ownerIds),
  );

  /**
   * Marks a charge of the request's business as belonging to an earlier tax year, or with null
   * takes the mark off. Whether anything changed.
   *
   * Refused (`LedgerLockError`) when the change starts or stops counting a locked ledger record:
   * the tax of its year was reported. A record is counted when it is dated (invoice date) in a
   * later year than the mark's, so locked records of the earlier year itself are no obstacle.
   * Refused in the same way when it would change a locked year's part of a business trip that
   * crosses the year end, see `assertKeepsLockedTripYears`.
   *
   * Refused too when the charge has a ledger but books no income or expense after the year: the
   * mark would do nothing. A payment alone, in a later year than its invoice, is no reason for one.
   */
  public async setPriorPeriodYear(
    chargeId: string,
    belongsToYear: number | null,
  ): Promise<boolean> {
    if (
      belongsToYear !== null &&
      (!Number.isInteger(belongsToYear) || belongsToYear < 2000 || belongsToYear > 2100)
    ) {
      throw new GraphQLError('The tax year must be a year from 2000 to 2100.');
    }
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();

    const booksProfitOrLoss = await this.profitOrLossRecordTest();

    try {
      return await this.db.transaction(async client => {
        const records = await this.ledgerProvider.lockChargeLedger(chargeId, client);
        if (!records) {
          throw new GraphQLError(`Charge ID="${chargeId}" not found`);
        }
        // read under the charge's row lock, so that two changes apply one after the other
        const [current] = await getPriorPeriodAdjustmentsByChargeIds.run(
          { chargeIds: [chargeId] },
          client,
        );
        const before = current?.belongs_to_year ?? null;
        if (before === belongsToYear) {
          return false;
        }

        const isCounted = (year: number | null) => (record: (typeof records)[number]) =>
          year !== null && getTimelessDateYear(record.invoice_date) > year;
        const ledgerLock = await this.adminContextProvider.getLedgerLockForWrite(client);
        const locked = records.find(
          record =>
            isCounted(before)(record) !== isCounted(belongsToYear)(record) &&
            isLedgerRecordFrozen(record, ledgerLock),
        );
        if (locked) {
          throw new LedgerLockError(
            `The prior period of charge ID="${chargeId}" cannot be changed: it has locked ledger records in ${getTimelessDateYear(locked.invoice_date)}, and the change would alter the tax of that year.`,
          );
        }
        await this.assertKeepsLockedTripYears(
          { chargeId, ownerId, before, after: belongsToYear, ledgerLock },
          client,
        );
        if (
          belongsToYear !== null &&
          records.length > 0 &&
          !records.some(record => isCounted(belongsToYear)(record) && booksProfitOrLoss(record))
        ) {
          throw new GraphQLError(
            `Charge ID="${chargeId}" books no income or expense after ${belongsToYear}. A prior period is an earlier year than the one the charge is booked in.`,
          );
        }

        const written =
          belongsToYear === null
            ? await deletePriorPeriodAdjustment.run({ chargeId, ownerId }, client)
            : await upsertPriorPeriodAdjustment.run({ chargeId, ownerId, belongsToYear }, client);
        if (written.length === 0) {
          // readable, but of another business than the one the request acts on
          throw new GraphQLError(`Charge ID="${chargeId}" not found`);
        }
        await this.logChange(client, ownerId, chargeId, before, belongsToYear);
        return true;
      });
    } finally {
      this.getYearByChargeIdLoader.clear(chargeId);
      this.getYearsByOwnerIdLoader.clearAll();
    }
  }

  /**
   * Refuses a change that alters the excess expenses of a locked year in which the charge may book
   * nothing. Each year of a trip that crosses the year end takes its part of the whole trip, less the
   * expenses of charges that belong to a year before it (`calculateTaxAmounts`). A year that is kept
   * as it was reported leaves such trips out, so nothing changes there.
   */
  private async assertKeepsLockedTripYears(
    {
      chargeId,
      ownerId,
      before,
      after,
      ledgerLock,
    }: {
      chargeId: string;
      ownerId: string;
      before: number | null;
      after: number | null;
      ledgerLock: TimelessDateString | null | undefined;
    },
    client: PoolClient,
  ): Promise<void> {
    if (!ledgerLock) {
      return;
    }
    const belongsBefore = (mark: number | null, year: number) => mark !== null && mark < year;
    const trips = await getTripsOverYearEndPaidByCharge.run({ chargeId, ownerId }, client);
    for (const { name, from_year, to_year } of trips) {
      for (let year = from_year; year <= to_year; year++) {
        if (
          belongsBefore(before, year) !== belongsBefore(after, year) &&
          isYearLocked(`${year}-12-31` as TimelessDateString, ledgerLock) &&
          !isKeptAsReported(year, ledgerLock)
        ) {
          throw new LedgerLockError(
            `The prior period of charge ID="${chargeId}" cannot be changed: it paid expenses of the business trip "${name}", which is partly in the locked year ${year}, and the change would alter the tax of that year.`,
          );
        }
      }
    }
  }

  /** Whether a ledger record has an account that was in the profit and loss in the record's year */
  private async profitOrLossRecordTest() {
    const [entities, timeline] = await Promise.all([
      this.financialEntitiesProvider.getAllFinancialEntities(),
      this.classificationHistoryProvider.getTimeline(),
    ]);
    const entitiesById = new Map(entities.map(entity => [entity.id, entity]));
    return (record: LedgerRecordAccounts) => {
      const entitiesOfYear = timeline.entitiesByIdAt(
        entitiesById,
        getTimelessDateYear(record.invoice_date),
      );
      return [
        record.debit_entity1,
        record.debit_entity2,
        record.credit_entity1,
        record.credit_entity2,
      ].some(id => {
        const sortCode = id ? entitiesOfYear.get(id)?.sort_code : undefined;
        return sortCode != null && PROFIT_LOSS_SORT_CODES.includes(sortCode);
      });
    };
  }

  /**
   * Refuses a merge of charges that are not marked alike: the merged charge has one mark, which
   * would count, or stop counting, the records of the others. Call it on the merge's transaction,
   * once the charges' ledgers are locked.
   */
  public async assertMergeOfChargesKeepsPriorPeriod(
    chargeIds: readonly string[],
    client: PoolClient,
  ): Promise<void> {
    const rows = await getPriorPeriodAdjustmentsByChargeIds.run({ chargeIds }, client);
    const marked = new Map(rows.map(row => [row.charge_id, row.belongs_to_year]));
    if (new Set(chargeIds.map(id => marked.get(id) ?? null)).size > 1) {
      throw new GraphQLError(
        'These charges cannot be merged: they do not have the same prior period (the earlier tax year a charge belongs to). Set the same one on all of them, or remove it, and merge again.',
      );
    }
  }

  private async logChange(
    client: PoolClient,
    ownerId: string,
    chargeId: string,
    before: number | null,
    after: number | null,
  ) {
    const authContext = await this.authContextProvider.getAuthContext();
    await this.auditLogsProvider.log(
      {
        ownerId,
        userId: authContext?.user?.userId,
        action: 'CHARGE_PRIOR_PERIOD_CHANGED',
        entity: 'Charge',
        entityId: chargeId,
        details: { before, after },
      },
      client,
    );
  }
}
