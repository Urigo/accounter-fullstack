import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { endOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';
import type { Report1322Model, Report1322Settings } from '../helpers/report-1322.helper.js';
import type {
  IGetReport1322FinalQuery,
  IGetReport1322FinalResult,
  IGetReport1322ProfileForUpdateQuery,
  IGetReport1322ProfileQuery,
  IGetReport1322ProfileResult,
  IInsertReport1322FinalQuery,
  IInsertReport1322ProfileQuery,
  IUpdateReport1322ProfileQuery,
} from '../types.js';

const getReport1322Profile = sql<IGetReport1322ProfileQuery>`
  SELECT owner_id, year, withholding_rule, foreign_asset_rule, cell_overrides, updated_at
  FROM accounter_schema.report_1322_profiles
  WHERE owner_id = $ownerId! AND year = $year!;`;

// Locks the row of the year until the transaction ends
const getReport1322ProfileForUpdate = sql<IGetReport1322ProfileForUpdateQuery>`
  SELECT owner_id, year, withholding_rule, foreign_asset_rule, cell_overrides, updated_at
  FROM accounter_schema.report_1322_profiles
  WHERE owner_id = $ownerId! AND year = $year!
  FOR UPDATE;`;

const insertReport1322Profile = sql<IInsertReport1322ProfileQuery>`
  INSERT INTO accounter_schema.report_1322_profiles (owner_id, year)
  VALUES ($ownerId!, $year!)
  ON CONFLICT (owner_id, year) DO NOTHING;`;

const updateReport1322Profile = sql<IUpdateReport1322ProfileQuery>`
  UPDATE accounter_schema.report_1322_profiles
  SET withholding_rule = $withholdingRule!,
      foreign_asset_rule = $foreignAssetRule!,
      cell_overrides = $cellOverrides!::jsonb
  WHERE owner_id = $ownerId! AND year = $year!;`;

// The final copy of a year is the latest one stored for it
const getReport1322Final = sql<IGetReport1322FinalQuery>`
  SELECT id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason
  FROM accounter_schema.report_1322_finals
  WHERE owner_id = $ownerId! AND year = $year!
  ORDER BY finalized_at DESC, id DESC
  LIMIT 1;`;

const insertReport1322Final = sql<IInsertReport1322FinalQuery>`
  INSERT INTO accounter_schema.report_1322_finals
    (owner_id, year, final_model, finalized_by, finalize_reason)
  VALUES ($ownerId!, $year!, $finalModel!::jsonb, $finalizedBy, $reason)
  RETURNING id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason;`;

/** A final copy of a year: a row of `report_1322_finals` */
export type Report1322FinalRow = IGetReport1322FinalResult;

/** The settings a row stores; they were validated when they were saved. Null for a year with none */
function settingsOf(row: IGetReport1322ProfileResult | undefined): Report1322Settings | null {
  return row
    ? {
        withholdingRule: row.withholding_rule as Report1322Settings['withholdingRule'],
        foreignAssetRule: row.foreign_asset_rule as Report1322Settings['foreignAssetRule'],
        cellOverrides: row.cell_overrides as Report1322Settings['cellOverrides'],
      }
    : null;
}

/**
 * What a person chose for forms 1322 and 1325 of a business and year, and the copies that were
 * finalized. Access is the caller's to check (`resolveReportOwner`); row-level security keeps every
 * query within the request's businesses.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class Report1322Provider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  /** The year's settings, or null when nothing was saved for it */
  public async getSettings(ownerId: string, year: number): Promise<Report1322Settings | null> {
    const [row] = await getReport1322Profile.run({ ownerId, year }, this.db);
    return settingsOf(row);
  }

  /** The year's settings, its row created when missing and locked until `client`'s transaction ends */
  public async lockSettings(
    ownerId: string,
    year: number,
    client: PoolClient,
  ): Promise<Report1322Settings> {
    // a missing row cannot be locked
    await insertReport1322Profile.run({ ownerId, year }, client);
    const [row] = await getReport1322ProfileForUpdate.run({ ownerId, year }, client);
    const settings = settingsOf(row);
    if (!settings) {
      throw new Error(`The settings row of forms 1322 of ${year} could not be read back`);
    }
    return settings;
  }

  /**
   * Changes a year's settings, in one transaction that holds the year's row: `change` is given what
   * is stored, so two saves of different cells both stay. Refused in a locked year: the lock date
   * is read in the same transaction and cannot move until it ends. Returns the settings as saved.
   */
  public async changeSettings(params: {
    ownerId: string;
    year: number;
    change: (stored: Report1322Settings) => Report1322Settings;
  }): Promise<Report1322Settings> {
    const { ownerId, year, change } = params;
    return this.db.transaction(async client => {
      const lockDate = await this.adminContextProvider.getLedgerLockForWrite(client, ownerId);
      if (isYearLocked(endOfTimelessYear(year), lockDate)) {
        throw new GraphQLError(
          `The year ${year} is locked, so the values of its forms 1322 and 1325 can't be changed`,
          { extensions: { code: 'LOCKED_PERIOD' } },
        );
      }
      const settings = change(await this.lockSettings(ownerId, year, client));
      await updateReport1322Profile.run(
        {
          ownerId,
          year,
          withholdingRule: settings.withholdingRule,
          foreignAssetRule: settings.foreignAssetRule,
          cellOverrides: JSON.stringify(settings.cellOverrides),
        },
        client,
      );
      return settings;
    });
  }

  /** The year's final copy: the latest one that was stored. Undefined when it was never finalized */
  public async getFinal(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<Report1322FinalRow | undefined> {
    const [row] = await getReport1322Final.run({ ownerId, year }, client ?? this.db);
    return row;
  }

  /**
   * Stores the forms a year was finalized as, with who finalized it and why. They become the year's
   * final copy; the copies stored before stay as they are.
   */
  public async storeFinal(
    params: {
      model: Report1322Model;
      finalizedBy: string | null;
      reason: string | null;
    },
    client: PoolClient,
  ): Promise<Report1322FinalRow> {
    const { model, finalizedBy, reason } = params;
    const [row] = await insertReport1322Final.run(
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
      throw new Error(`Finalizing forms 1322 of ${model.year} returned no row`);
    }
    return row;
  }
}
