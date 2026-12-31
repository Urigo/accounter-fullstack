import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { endOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import type { Report1323Cells, Report1323Model } from '../helpers/report-1323.helper.js';
import type {
  IGetReport1323FinalQuery,
  IGetReport1323FinalResult,
  IGetReport1323ProfileForUpdateQuery,
  IGetReport1323ProfileQuery,
  IGetReport1323ProfileResult,
  IInsertReport1323FinalQuery,
  IInsertReport1323ProfileQuery,
  IUpdateReport1323ProfileQuery,
} from '../types.js';

const getReport1323Profile = sql<IGetReport1323ProfileQuery>`
  SELECT owner_id, year, cell_overrides, updated_at
  FROM accounter_schema.report_1323_profiles
  WHERE owner_id = $ownerId! AND year = $year!;`;

// Locks the row of the year until the transaction ends
const getReport1323ProfileForUpdate = sql<IGetReport1323ProfileForUpdateQuery>`
  SELECT owner_id, year, cell_overrides, updated_at
  FROM accounter_schema.report_1323_profiles
  WHERE owner_id = $ownerId! AND year = $year!
  FOR UPDATE;`;

const insertReport1323Profile = sql<IInsertReport1323ProfileQuery>`
  INSERT INTO accounter_schema.report_1323_profiles (owner_id, year)
  VALUES ($ownerId!, $year!)
  ON CONFLICT (owner_id, year) DO NOTHING;`;

const updateReport1323Profile = sql<IUpdateReport1323ProfileQuery>`
  UPDATE accounter_schema.report_1323_profiles
  SET cell_overrides = $cellOverrides!::jsonb
  WHERE owner_id = $ownerId! AND year = $year!;`;

// The final copy of a year is the latest one stored for it
const getReport1323Final = sql<IGetReport1323FinalQuery>`
  SELECT id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason
  FROM accounter_schema.report_1323_finals
  WHERE owner_id = $ownerId! AND year = $year!
  ORDER BY finalized_at DESC, id DESC
  LIMIT 1;`;

const insertReport1323Final = sql<IInsertReport1323FinalQuery>`
  INSERT INTO accounter_schema.report_1323_finals
    (owner_id, year, final_model, finalized_by, finalize_reason)
  VALUES ($ownerId!, $year!, $finalModel!::jsonb, $finalizedBy, $reason)
  RETURNING id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason;`;

/** A final copy of a year: a row of `report_1323_finals` */
export type Report1323FinalRow = IGetReport1323FinalResult;

/** The typed values a row stores; they were validated when they were saved. Null for no row */
const cellsOf = (row: IGetReport1323ProfileResult | undefined): Report1323Cells | null =>
  row ? (row.cell_overrides as Report1323Cells) : null;

/**
 * What a person typed for form 1323 of a business and year, and the copies that were
 * finalized. Access is the caller's to check (`resolveReportOwner`); row-level security keeps every
 * query within the request's businesses.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class Report1323Provider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  /** The year's typed values, or null when nothing was saved for it */
  public async getCells(ownerId: string, year: number): Promise<Report1323Cells | null> {
    const [row] = await getReport1323Profile.run({ ownerId, year }, this.db);
    return cellsOf(row);
  }

  /** The year's typed values, its row created when missing and locked until `client`'s transaction ends */
  public async lockCells(
    ownerId: string,
    year: number,
    client: PoolClient,
  ): Promise<Report1323Cells> {
    // a missing row cannot be locked
    await insertReport1323Profile.run({ ownerId, year }, client);
    const [row] = await getReport1323ProfileForUpdate.run({ ownerId, year }, client);
    const cells = cellsOf(row);
    if (!cells) {
      throw new Error(`The row of form 1323 of ${year} could not be read back`);
    }
    return cells;
  }

  /**
   * Changes a year's typed values, in one transaction that holds the year's row: `change` is given what
   * is stored, so two saves of different cells both stay. Refused in a locked year: the lock date
   * is read in the same transaction and cannot move until it ends. Returns the values as saved.
   */
  public async changeCells(params: {
    ownerId: string;
    year: number;
    change: (stored: Report1323Cells) => Report1323Cells;
  }): Promise<Report1323Cells> {
    const { ownerId, year, change } = params;
    return this.db.transaction(async client => {
      const lockDate = await this.adminContextProvider.getLedgerLockForWrite(client, ownerId);
      if (isYearLocked(endOfTimelessYear(year), lockDate)) {
        throw new GraphQLError(
          `The year ${year} is locked, so the values of its form 1323 can't be changed`,
          { extensions: { code: 'LOCKED_PERIOD' } },
        );
      }
      const cells = change(await this.lockCells(ownerId, year, client));
      await updateReport1323Profile.run(
        {
          ownerId,
          year,
          cellOverrides: JSON.stringify(cells),
        },
        client,
      );
      return cells;
    });
  }

  /** The year's final copy: the latest one that was stored. Undefined when it was never finalized */
  public async getFinal(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<Report1323FinalRow | undefined> {
    const [row] = await getReport1323Final.run({ ownerId, year }, client ?? this.db);
    return row;
  }

  /**
   * Stores the form a year was finalized as, with who finalized it and why. It becomes the year's
   * final copy; the copies stored before stay as they are.
   */
  public async storeFinal(
    params: {
      model: Report1323Model;
      finalizedBy: string | null;
      reason: string | null;
    },
    client: PoolClient,
  ): Promise<Report1323FinalRow> {
    const { model, finalizedBy, reason } = params;
    const [row] = await insertReport1323Final.run(
      {
        ownerId: model.ownerId,
        year: model.year,
        finalModel: JSON.stringify(model),
        finalizedBy,
        reason,
      },
      client,
    );
    if (!row) {
      throw new Error(`Finalizing form 1323 of ${model.year} returned no row`);
    }
    return row;
  }
}
