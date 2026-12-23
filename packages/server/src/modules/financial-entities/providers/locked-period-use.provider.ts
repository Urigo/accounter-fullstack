import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { IGetEntitiesLedgerUseUpToDateQuery } from '../types.js';

// For each of the entities, the day before the earliest ledger record of the owner that is dated
// on or before the date (by either of its dates, as the ledger lock counts them) and posts to the
// entity. An entity with no such record has no row. It is the latest date the ledger lock can be
// moved back to for none of the entity's records to be locked.
const getEntitiesLedgerUseUpToDate = sql<IGetEntitiesLedgerUseUpToDateQuery>`
  SELECT entity.id, (MIN(LEAST(lr.invoice_date, lr.value_date)) - 1)::date AS reopen_to
  FROM accounter_schema.ledger_records lr
  CROSS JOIN LATERAL (
    VALUES (lr.debit_entity1), (lr.debit_entity2), (lr.credit_entity1), (lr.credit_entity2)
  ) AS entity(id)
  WHERE lr.owner_id = $ownerId!
    AND (lr.invoice_date <= $date! OR lr.value_date <= $date!)
    AND entity.id = ANY($entityIds!::UUID[])
  GROUP BY entity.id;`;

type Client = Parameters<typeof getEntitiesLedgerUseUpToDate.run>[1];

/** The ledger lock date, and what each entity that a locked record posts to would need. */
export type LockedPeriodUse = {
  ledgerLock: TimelessDateString;
  /**
   * By entity id: the date the ledger has to be reopened to (the new lock date) for none of the
   * entity's records to be locked. Entities with no locked record are not in the map.
   */
  reopenToByEntity: Map<string, TimelessDateString>;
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
   */
  public async getLockedPeriodUse(
    client: Client,
    entityIds: readonly string[],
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
            { ownerId, date: ledgerLock, entityIds: [...entityIds] },
            client,
          );
    const reopenToByEntity = new Map<string, TimelessDateString>();
    for (const row of rows) {
      if (row.id && row.reopen_to) {
        reopenToByEntity.set(row.id, row.reopen_to);
      }
    }
    return { ledgerLock, reopenToByEntity };
  }
}
