import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { endOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import {
  lockedYearError,
  translateReport1344ProfileWriteError,
  type Report1344ProfilePatch,
} from '../helpers/report-1344-profile.helper.js';
import type {
  IGetReport1344ProfilesByOwnerAndYearsQuery,
  IGetReport1344ProfilesByOwnerAndYearsResult,
  IUpsertReport1344ProfileQuery,
} from '../types.js';

const getReport1344ProfilesByOwnerAndYears = sql<IGetReport1344ProfilesByOwnerAndYearsQuery>`
  SELECT p.*
  FROM accounter_schema.report_1344_profiles p
  WHERE (p.owner_id, p.year) IN (
    SELECT k.owner_id, k.year
    FROM unnest($ownerIds::uuid[], $years::smallint[]) AS k(owner_id, year)
  );`;

/** Changes only the cells the save names, in one statement, so two saves never undo each other. */
const upsertReport1344Profile = sql<IUpsertReport1344ProfileQuery>`
  INSERT INTO accounter_schema.report_1344_profiles (owner_id, year, amounts, other_loss_details)
  VALUES ($ownerId!, $year!, $setAmounts!::jsonb, $otherLossDetails::text)
  ON CONFLICT (owner_id, year) DO UPDATE SET
    amounts = (report_1344_profiles.amounts - $clearAmounts!::text[]) || $setAmounts!::jsonb,
    other_loss_details = CASE
      WHEN $keepOtherLossDetails!::boolean THEN report_1344_profiles.other_loss_details
      ELSE $otherLossDetails::text
    END
  RETURNING *;`;

type OwnerYearKey = { ownerId: string; year: number };

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class Report1344ProfileProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchProfilesByOwnerAndYears(keys: readonly OwnerYearKey[]) {
    const rows = await getReport1344ProfilesByOwnerAndYears.run(
      {
        ownerIds: keys.map(key => key.ownerId),
        years: keys.map(key => key.year),
      },
      this.db,
    );
    const rowByKey = new Map(rows.map(row => [`${row.owner_id}:${row.year}`, row]));
    return keys.map(({ ownerId, year }) => rowByKey.get(`${ownerId}:${year}`) ?? null);
  }

  /** What was typed on the owner's form of a tax year, or `null` when nothing was. */
  public getProfileByOwnerAndYearLoader = new DataLoader(
    (keys: readonly OwnerYearKey[]) => this.batchProfilesByOwnerAndYears(keys),
    { cacheKeyFn: ({ ownerId, year }) => `${ownerId}:${year}` },
  );

  /**
   * Saves typed cells of the owner's form. The patch must already be validated
   * (`normalizeReport1344Input`): cells it does not name are kept. Refused in a year whose ledger is
   * locked: the lock date is read in the same transaction, and cannot move until it ends.
   */
  public async upsertProfile(
    ownerId: string,
    year: number,
    patch: Report1344ProfilePatch,
  ): Promise<IGetReport1344ProfilesByOwnerAndYearsResult> {
    try {
      return await this.db.transaction(async client => {
        const lockDate = await this.adminContextProvider.getLedgerLockForWrite(client, ownerId);
        if (isYearLocked(endOfTimelessYear(year), lockDate)) {
          throw lockedYearError(year);
        }
        const [row] = await upsertReport1344Profile.run(
          {
            ownerId,
            year,
            setAmounts: JSON.stringify(patch.setAmounts),
            clearAmounts: patch.clearAmounts,
            keepOtherLossDetails: patch.otherLossDetails === undefined,
            otherLossDetails: patch.otherLossDetails ?? null,
          },
          client,
        );
        return row;
      });
    } catch (error) {
      throw translateReport1344ProfileWriteError(error, year);
    } finally {
      this.clearCache();
    }
  }

  public clearCache() {
    this.getProfileByOwnerAndYearLoader.clearAll();
  }
}
