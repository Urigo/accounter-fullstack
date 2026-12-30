import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { parseStoredModel } from '../helpers/final-model.helper.js';
import type { StatementsSettings } from '../helpers/settings.helper.js';
import type { StatementsModel } from '../helpers/statements-model.helper.js';
import type {
  IFinalizeFinancialStatementsQuery,
  IGetFinancialStatementsForUpdateQuery,
  IGetFinancialStatementsQuery,
  IGetFinancialStatementsResult,
  IGetLatestFinancialStatementsBeforeQuery,
  IGetReplacedFinancialStatementsFinalsQuery,
  IInsertFinancialStatementsSettingsQuery,
  IKeepReplacedFinancialStatementsFinalQuery,
  IUpdateFinancialStatementsSettingsQuery,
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
const updateFinancialStatementsSettings = sql<IUpdateFinancialStatementsSettingsQuery>`
  UPDATE accounter_schema.financial_statements
  SET settings = $settings!::jsonb
  WHERE owner_id = $ownerId! AND year = $year!
  RETURNING owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
            created_at, updated_at;`;

// Returns no row when the year already has one.
const insertFinancialStatementsSettings = sql<IInsertFinancialStatementsSettingsQuery>`
  INSERT INTO accounter_schema.financial_statements (owner_id, year, settings)
  VALUES ($ownerId!, $year!, $settings!::jsonb)
  ON CONFLICT (owner_id, year) DO NOTHING
  RETURNING owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
            created_at, updated_at;`;

// Locks the row of the year until the transaction ends
const getFinancialStatementsForUpdate = sql<IGetFinancialStatementsForUpdateQuery>`
  SELECT owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
         created_at, updated_at
  FROM accounter_schema.financial_statements
  WHERE owner_id = $ownerId! AND year = $year!
  FOR UPDATE;`;

const finalizeFinancialStatements = sql<IFinalizeFinancialStatementsQuery>`
  UPDATE accounter_schema.financial_statements
  SET final_model = $finalModel!::jsonb,
      finalized_at = now(),
      finalized_by = $finalizedBy,
      finalize_reason = $reason
  WHERE owner_id = $ownerId! AND year = $year!
  RETURNING owner_id, year, settings, final_model, finalized_at, finalized_by, finalize_reason,
            created_at, updated_at;`;

// Before a year is finalized again: the copy it has is kept, as it is, with who replaces it.
// Inserts nothing for a year that is not finalized.
const keepReplacedFinancialStatementsFinal = sql<IKeepReplacedFinancialStatementsFinalQuery>`
  INSERT INTO accounter_schema.financial_statements_replaced_finals
    (owner_id, year, final_model, finalized_at, finalized_by, finalize_reason, replaced_by)
  SELECT owner_id, year, final_model, finalized_at, finalized_by, finalize_reason, $replacedBy
  FROM accounter_schema.financial_statements
  WHERE owner_id = $ownerId! AND year = $year! AND final_model IS NOT NULL
  RETURNING id;`;

const getReplacedFinancialStatementsFinals = sql<IGetReplacedFinancialStatementsFinalsQuery>`
  SELECT id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason,
         replaced_at, replaced_by
  FROM accounter_schema.financial_statements_replaced_finals
  WHERE owner_id = $ownerId! AND year = $year!
  ORDER BY replaced_at DESC, id;`;

/** A finalized copy of a year that a later finalizing replaced. */
export type ReplacedFinal = {
  id: string;
  ownerId: string;
  year: number;
  /** the document as it was stored */
  model: StatementsModel;
  finalizedAt: Date | null;
  finalizedBy: string | null;
  finalizeReason: string | null;
  replacedAt: Date;
  replacedBy: string | null;
};

/** A year's row of `financial_statements`. */
export type FinancialStatementsRow = IGetFinancialStatementsResult;

/** The settings a row stores. They were validated when they were saved. */
export function storedSettings(row: Pick<FinancialStatementsRow, 'settings'>): StatementsSettings {
  return row.settings as unknown as StatementsSettings;
}

/**
 * The finalized copy a row stores, read through the stored document's schema; null for a year that
 * is not finalized. A copy that cannot be read is refused: printing part of it would pass for the
 * statements that were signed.
 */
export function storedFinalModel(
  row: Pick<FinancialStatementsRow, 'final_model' | 'year'>,
): StatementsModel | null {
  if (row.final_model == null) {
    return null;
  }
  const model = parseStoredModel(row.final_model);
  if (!model) {
    throw new GraphQLError(
      `The finalized financial statements of ${row.year} are stored in a form this version cannot read.`,
    );
  }
  return model;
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

  /** The year's row, locked until the transaction of `client` ends. */
  public async getByYearForUpdate(
    ownerId: string,
    year: number,
    client: PoolClient,
  ): Promise<FinancialStatementsRow | undefined> {
    const [row] = await getFinancialStatementsForUpdate.run({ ownerId, year }, client);
    return row;
  }

  /**
   * Stores the document a year was finalized as, with who finalized it and why, in place of the
   * copy the year had. That copy is kept first (`getReplacedFinals`), in the same transaction.
   * The caller holds the row's lock (`getByYearForUpdate`) in the transaction of `client`.
   */
  public async storeFinalModel(
    params: {
      ownerId: string;
      year: number;
      model: StatementsModel;
      finalizedBy: string | null;
      reason: string | null;
    },
    client: PoolClient,
  ): Promise<FinancialStatementsRow> {
    const { ownerId, year, model, finalizedBy, reason } = params;
    await keepReplacedFinancialStatementsFinal.run(
      { ownerId, year, replacedBy: finalizedBy },
      client,
    );
    const [row] = await finalizeFinancialStatements.run(
      { ownerId, year, finalModel: JSON.stringify(model), finalizedBy, reason },
      client,
    );
    if (!row) {
      throw new Error(`Finalizing the financial statements of ${year} returned no row`);
    }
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

  /**
   * The finalized copies of a year that were replaced when the year was finalized again, the
   * latest replacement first. Empty for a year that was finalized once, or never.
   */
  public async getReplacedFinals(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<ReplacedFinal[]> {
    const rows = await getReplacedFinancialStatementsFinals.run(
      { ownerId, year },
      client ?? this.db,
    );
    return rows.map(row => ({
      id: row.id,
      ownerId: row.owner_id,
      year: row.year,
      // a copy that is kept was a final copy, which is refused when it cannot be read
      model: storedFinalModel(row)!,
      finalizedAt: row.finalized_at,
      finalizedBy: row.finalized_by,
      finalizeReason: row.finalize_reason,
      replacedAt: row.replaced_at,
      replacedBy: row.replaced_by,
    }));
  }

  /**
   * Stores a year's settings in place of what it had, in one transaction that holds the year's
   * row: what `settings` is given (the row as stored, undefined for a year with none) is what
   * they replace. The finalized copy is not touched.
   *
   * A year that has settings is saved only with `expectedUpdatedAt`, so that no save replaces a
   * change its sender has not seen. With it the save is refused unless the stored row was last changed at that
   * moment, to the millisecond a client reads it with: two saves that start from the same
   * settings cannot both pass, since the second waits for the first and then finds its change.
   */
  public async saveSettings(params: {
    ownerId: string;
    year: number;
    settings: (stored: FinancialStatementsRow | undefined) => StatementsSettings;
    expectedUpdatedAt?: Date | null;
  }): Promise<FinancialStatementsRow> {
    const { ownerId, year, expectedUpdatedAt } = params;
    return this.db.transaction(async client => {
      const stored = await this.getByYearForUpdate(ownerId, year, client);
      const versionNeeded = () =>
        new GraphQLError(
          `The financial statements of ${year} already have settings, so a save must say which ones it changes; read them, make your change to what they are now, and send their updatedAt as expectedUpdatedAt.`,
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      if (stored && expectedUpdatedAt == null) {
        throw versionNeeded();
      }
      if (
        expectedUpdatedAt != null &&
        stored?.updated_at.getTime() !== expectedUpdatedAt.getTime()
      ) {
        throw new GraphQLError(
          `The settings of the financial statements of ${year} were changed since they were read; read them again and make your change to what they are now.`,
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      }
      const values = { ownerId, year, settings: JSON.stringify(params.settings(stored)) };
      if (!stored) {
        // A year with no row has nothing to lock: the unique key decides between two first saves,
        // and the one that comes second must not replace the other.
        const [first] = await insertFinancialStatementsSettings.run(values, client);
        if (!first) {
          throw versionNeeded();
        }
        return first;
      }
      const [row] = await updateFinancialStatementsSettings.run(values, client);
      if (!row) {
        throw new Error(`Saving the financial statements settings of ${year} returned no row`);
      }
      return row;
    });
  }

  /**
   * Gives a year that has no settings its first ones, in one transaction: reads the year they are
   * copied from (`fromYear`, else the latest earlier year that has settings), has `prepare` turn
   * them into the new year's (it gets null when there is no year to copy), and stores the result.
   * With `fromStandardLayout` no year is read, and `prepare` gets null even when an earlier year
   * has settings. Refuses a year that already has settings, a `fromYear` that has none, and
   * `fromStandardLayout` together with a `fromYear`.
   */
  public async initializeSettings(params: {
    ownerId: string;
    year: number;
    fromYear?: number | null;
    fromStandardLayout?: boolean;
    prepare: (source: StatementsSettings | null) => StatementsSettings;
  }): Promise<FinancialStatementsRow> {
    const { ownerId, year, fromYear, fromStandardLayout = false, prepare } = params;
    if (fromStandardLayout && fromYear != null) {
      throw new GraphQLError(
        `The financial statements of ${year} can start from the settings of ${fromYear} or from the standard layout, not from both; send fromYear or fromStandardLayout.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }
    const alreadySet = () =>
      new GraphQLError(
        `The financial statements of ${year} already have settings; save changes to them instead of initializing the year again.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    return this.db.transaction(async client => {
      if (await this.getByYear(ownerId, year, client)) {
        throw alreadySet();
      }
      let source: FinancialStatementsRow | null | undefined = null;
      if (!fromStandardLayout) {
        source =
          fromYear == null
            ? await this.getLatestBefore(ownerId, year, client)
            : await this.getByYear(ownerId, fromYear, client);
      }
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
