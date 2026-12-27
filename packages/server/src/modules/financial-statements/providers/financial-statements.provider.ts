import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { StatementsSettings } from '../helpers/settings.helper.js';
import type {
  IGetFinancialStatementsQuery,
  IGetFinancialStatementsResult,
  IGetLatestFinancialStatementsBeforeQuery,
  IInsertFinancialStatementsSettingsQuery,
  IUpsertFinancialStatementsSettingsQuery,
} from '../types.js';

const getFinancialStatements = sql<IGetFinancialStatementsQuery>`
  SELECT owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
         created_at, updated_at
  FROM accounter_schema.financial_statements
  WHERE owner_id = $ownerId! AND year = $year!;`;

const getLatestFinancialStatementsBefore = sql<IGetLatestFinancialStatementsBeforeQuery>`
  SELECT owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
         created_at, updated_at
  FROM accounter_schema.financial_statements
  WHERE owner_id = $ownerId! AND year < $year!
  ORDER BY year DESC
  LIMIT 1;`;

// The final columns are not named, so a save leaves a finalized copy as it is.
const upsertFinancialStatementsSettings = sql<IUpsertFinancialStatementsSettingsQuery>`
  INSERT INTO accounter_schema.financial_statements (owner_id, year, settings)
  VALUES ($ownerId!, $year!, $settings!::jsonb)
  ON CONFLICT (owner_id, year) DO UPDATE
    SET settings = EXCLUDED.settings
  RETURNING owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
            created_at, updated_at;`;

// Returns no row when the year already has one.
const insertFinancialStatementsSettings = sql<IInsertFinancialStatementsSettingsQuery>`
  INSERT INTO accounter_schema.financial_statements (owner_id, year, settings)
  VALUES ($ownerId!, $year!, $settings!::jsonb)
  ON CONFLICT (owner_id, year) DO NOTHING
  RETURNING owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
            created_at, updated_at;`;

/** A year's row of `financial_statements`. */
export type FinancialStatementsRow = IGetFinancialStatementsResult;

/** The settings a row stores. They were validated when they were saved. */
export function storedSettings(row: Pick<FinancialStatementsRow, 'settings'>): StatementsSettings {
  return row.settings as unknown as StatementsSettings;
}

/**
 * The stored financial statements of a business and year: their settings and, once finalized, the
 * document as computed. Access is the caller's to check (`resolveReportOwner`); row-level security
 * keeps every query within the request's businesses.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class FinancialStatementsProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getByYear(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<FinancialStatementsRow | undefined> {
    const [row] = await getFinancialStatements.run({ ownerId, year }, client ?? this.db);
    return row;
  }

  /** The latest year before `year` that has a row. */
  public async getLatestBefore(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<FinancialStatementsRow | undefined> {
    const [row] = await getLatestFinancialStatementsBefore.run(
      { ownerId, year },
      client ?? this.db,
    );
    return row;
  }

  /** Stores a year's settings in place of what it had. The finalized copy is not touched. */
  public async saveSettings(
    params: { ownerId: string; year: number; settings: StatementsSettings },
    client?: PoolClient,
  ): Promise<FinancialStatementsRow> {
    const { ownerId, year, settings } = params;
    const [row] = await upsertFinancialStatementsSettings.run(
      { ownerId, year, settings: JSON.stringify(settings) },
      client ?? this.db,
    );
    if (!row) {
      throw new Error(`Saving the financial statements settings of ${year} returned no row`);
    }
    return row;
  }

  /**
   * Gives a year that has no settings its first ones, in one transaction: reads the year they are
   * copied from (`fromYear`, else the latest earlier year that has settings), has `prepare` turn
   * them into the new year's (it gets null when there is no year to copy), and stores the result.
   * Refuses a year that already has settings, and a `fromYear` that has none.
   */
  public async initializeSettings(params: {
    ownerId: string;
    year: number;
    fromYear?: number | null;
    prepare: (source: StatementsSettings | null) => StatementsSettings;
  }): Promise<FinancialStatementsRow> {
    const { ownerId, year, fromYear, prepare } = params;
    const alreadySet = () =>
      new GraphQLError(
        `The financial statements of ${year} already have settings; save changes to them instead of initializing the year again.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    return this.db.transaction(async client => {
      if (await this.getByYear(ownerId, year, client)) {
        throw alreadySet();
      }
      const source =
        fromYear == null
          ? await this.getLatestBefore(ownerId, year, client)
          : await this.getByYear(ownerId, fromYear, client);
      if (fromYear != null && !source) {
        throw new GraphQLError(
          `No financial statements settings are saved for ${fromYear}, so ${year} cannot start from them.`,
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      }
      const settings = prepare(source ? storedSettings(source) : null);
      // The unique key decides between two requests that both found the year empty.
      const [row] = await insertFinancialStatementsSettings.run(
        { ownerId, year, settings: JSON.stringify(settings) },
        client,
      );
      if (!row) {
        throw alreadySet();
      }
      return row;
    });
  }
}
