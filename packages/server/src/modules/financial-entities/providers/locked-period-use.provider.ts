import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { IGetEntitiesLedgerUseUpToDateQuery } from '../types.js';

// For each of the entities, over the ledger records of the owner that are dated on or before the
// date (by either of their dates, as the ledger lock counts them), post to the entity and have an
// invoice date in the tax year given for the entity or a later one (the reports put a record in
// the year of its invoice date): the day before the earliest of them, which is the latest date the
// ledger lock can be moved back to for none of them to be locked, and the year after the latest of
// them, which is the first tax year a change can start from without touching a locked record.
// An entity with no such record has no row.
//
// SOFTENING THE RULE: a record counts as locked by either date, so a record invoiced in an open
// year with a value date in the locked period still blocks a change that starts in its year. That
// is strict on purpose (decided with the classification-from-year change). If a real case needs
// it softer, count a record by its invoice date only: drop the value_date half of the condition
// here and in getSortCodeUseUpToDate (sort-codes.provider.ts).
const getEntitiesLedgerUseUpToDate = sql<IGetEntitiesLedgerUseUpToDateQuery>`
  SELECT wanted.id,
    (MIN(LEAST(lr.invoice_date, lr.value_date)) - 1)::date AS reopen_to,
    (MAX(EXTRACT(YEAR FROM lr.invoice_date)) + 1)::integer AS earliest_from_year
  FROM unnest($entityIds!::UUID[], $fromYears!::INTEGER[]) AS wanted(id, from_year)
  INNER JOIN accounter_schema.ledger_records lr
    ON lr.owner_id = $ownerId!
    AND (lr.invoice_date <= $date! OR lr.value_date <= $date!)
    AND wanted.id IN (lr.debit_entity1, lr.debit_entity2, lr.credit_entity1, lr.credit_entity2)
    AND EXTRACT(YEAR FROM lr.invoice_date) >= wanted.from_year
  GROUP BY wanted.id;`;

type Client = Parameters<typeof getEntitiesLedgerUseUpToDate.run>[1];

/** The ledger lock date, and what each entity that a locked record posts to would need. */
export type LockedPeriodUse = {
  ledgerLock: TimelessDateString;
  /**
   * By entity id: the date the ledger has to be reopened to (the new lock date) for none of the
   * entity's records to be locked. Entities with no locked record are not in the map.
   */
  reopenToByEntity: Map<string, TimelessDateString>;
  /**
   * By entity id: the first tax year a change of the entity can start from with no locked record
   * in the way (the year after its latest locked record, by invoice date).
   */
  earliestFromYearByEntity: Map<string, number>;
};

/**
 * Which financial entities the locked period uses. The reports of every year are computed from the
 * current classification of the entities their ledger records post to (sort code, IRS code, the
 * tax-excluded flag), so a change to it has to know whether a locked record posts to the entity.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class LockedPeriodUseProvider {
  constructor(private adminContextProvider: AdminContextProvider) {}

  /**
   * The locked records of the request's owner that post to the entities, read inside the caller's
   * transaction. Null when the ledger is not locked. The admin-context row stays locked until that
   * transaction ends (`AdminContextProvider.getLedgerLockForUpdate`), so the ledger lock cannot
   * move between this check and a write that follows it on `client`. Records of another owner
   * that post to the same entity are not part of this owner's reports and do not count.
   *
   * With `fromYearByEntity`, only the records of an entity whose invoice date is in that tax year
   * or a later one count: the ones a change that starts in that year would report differently. An
   * entity not in the map counts from its first record.
   */
  public async getLockedPeriodUse(
    client: Client,
    entityIds: readonly string[],
    fromYearByEntity?: ReadonlyMap<string, number>,
  ): Promise<LockedPeriodUse | null> {
    const ledgerLock = await this.adminContextProvider.getLedgerLockForUpdate(client);
    if (!ledgerLock) {
      return null;
    }
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const rows =
      entityIds.length === 0
        ? []
        : await getEntitiesLedgerUseUpToDate.run(
            {
              ownerId,
              date: ledgerLock,
              entityIds: [...entityIds],
              fromYears: entityIds.map(id => fromYearByEntity?.get(id) ?? 0),
            },
            client,
          );
    const reopenToByEntity = new Map<string, TimelessDateString>();
    const earliestFromYearByEntity = new Map<string, number>();
    for (const row of rows) {
      if (row.id && row.reopen_to) {
        reopenToByEntity.set(row.id, row.reopen_to);
        if (row.earliest_from_year != null) {
          earliestFromYearByEntity.set(row.id, row.earliest_from_year);
        }
      }
    }
    return { ledgerLock, reopenToByEntity, earliestFromYearByEntity };
  }
}
