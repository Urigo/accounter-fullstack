import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { DocumentModel } from '../helpers/document-builder.helper.js';
import { parseStoredModel } from '../helpers/final-model.helper.js';
import type { DocumentSettings } from '../helpers/settings.helper.js';
import type {
  IGetLatestTaxAdjustmentDocumentBeforeQuery,
  IGetTaxAdjustmentDocumentFinalQuery,
  IGetTaxAdjustmentDocumentFinalResult,
  IGetTaxAdjustmentDocumentForUpdateQuery,
  IGetTaxAdjustmentDocumentQuery,
  IGetTaxAdjustmentDocumentResult,
  IInsertTaxAdjustmentDocumentFinalQuery,
  IInsertTaxAdjustmentDocumentSettingsQuery,
  IUpsertTaxAdjustmentDocumentSettingsQuery,
} from '../types.js';

const getTaxAdjustmentDocument = sql<IGetTaxAdjustmentDocumentQuery>`
  SELECT owner_id, year, settings, created_at, updated_at
  FROM accounter_schema.tax_adjustment_documents
  WHERE owner_id = $ownerId! AND year = $year!;`;

const getLatestTaxAdjustmentDocumentBefore = sql<IGetLatestTaxAdjustmentDocumentBeforeQuery>`
  SELECT owner_id, year, settings, created_at, updated_at
  FROM accounter_schema.tax_adjustment_documents
  WHERE owner_id = $ownerId! AND year < $year!
  ORDER BY year DESC
  LIMIT 1;`;

// Locks the row of the year until the transaction ends
const getTaxAdjustmentDocumentForUpdate = sql<IGetTaxAdjustmentDocumentForUpdateQuery>`
  SELECT owner_id, year, settings, created_at, updated_at
  FROM accounter_schema.tax_adjustment_documents
  WHERE owner_id = $ownerId! AND year = $year!
  FOR UPDATE;`;

const upsertTaxAdjustmentDocumentSettings = sql<IUpsertTaxAdjustmentDocumentSettingsQuery>`
  INSERT INTO accounter_schema.tax_adjustment_documents (owner_id, year, settings)
  VALUES ($ownerId!, $year!, $settings!::jsonb)
  ON CONFLICT (owner_id, year) DO UPDATE
    SET settings = EXCLUDED.settings
  RETURNING owner_id, year, settings, created_at, updated_at;`;

// Returns no row when the year already has one.
const insertTaxAdjustmentDocumentSettings = sql<IInsertTaxAdjustmentDocumentSettingsQuery>`
  INSERT INTO accounter_schema.tax_adjustment_documents (owner_id, year, settings)
  VALUES ($ownerId!, $year!, $settings!::jsonb)
  ON CONFLICT (owner_id, year) DO NOTHING
  RETURNING owner_id, year, settings, created_at, updated_at;`;

// The final copy of a year is the latest one stored for it
const getTaxAdjustmentDocumentFinal = sql<IGetTaxAdjustmentDocumentFinalQuery>`
  SELECT id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason
  FROM accounter_schema.tax_adjustment_document_finals
  WHERE owner_id = $ownerId! AND year = $year!
  ORDER BY finalized_at DESC, id DESC
  LIMIT 1;`;

const insertTaxAdjustmentDocumentFinal = sql<IInsertTaxAdjustmentDocumentFinalQuery>`
  INSERT INTO accounter_schema.tax_adjustment_document_finals
    (owner_id, year, final_model, finalized_by, finalize_reason)
  VALUES ($ownerId!, $year!, $finalModel!::jsonb, $finalizedBy, $reason)
  RETURNING id, owner_id, year, final_model, finalized_at, finalized_by, finalize_reason;`;

/** A year's row of `tax_adjustment_documents`. */
export type TaxAdjustmentDocumentRow = IGetTaxAdjustmentDocumentResult;

/** A final copy of a year: a row of `tax_adjustment_document_finals`. */
export type TaxAdjustmentDocumentFinalRow = IGetTaxAdjustmentDocumentFinalResult;

/** The settings a row stores. They were validated when they were saved. */
export function storedSettings(row: Pick<TaxAdjustmentDocumentRow, 'settings'>): DocumentSettings {
  return row.settings as unknown as DocumentSettings;
}

/**
 * The document a final row stores, read through the stored document's schema. A copy that cannot
 * be read is refused: printing part of it would pass for the document that was signed.
 */
export function storedFinalModel(
  row: Pick<TaxAdjustmentDocumentFinalRow, 'final_model' | 'year'>,
): DocumentModel {
  const model = parseStoredModel(row.final_model);
  if (!model) {
    throw new GraphQLError(
      `The finalized tax adjustment document of ${row.year} is stored in a form this version cannot read.`,
    );
  }
  return model;
}

/**
 * The stored tax adjustment document of a business and year: its settings and the copies that
 * were finalized. Access is the caller's to check (`resolveReportOwner`); row-level security
 * keeps every query within the request's businesses. Built like `FinancialStatementsProvider`.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TaxAdjustmentDocumentProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getByYear(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<TaxAdjustmentDocumentRow | undefined> {
    const [row] = await getTaxAdjustmentDocument.run({ ownerId, year }, client ?? this.db);
    return row;
  }

  /** The year's row, locked until the transaction of `client` ends. */
  public async getByYearForUpdate(
    ownerId: string,
    year: number,
    client: PoolClient,
  ): Promise<TaxAdjustmentDocumentRow | undefined> {
    const [row] = await getTaxAdjustmentDocumentForUpdate.run({ ownerId, year }, client);
    return row;
  }

  /** The latest year before `year` that has a row. */
  public async getLatestBefore(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<TaxAdjustmentDocumentRow | undefined> {
    const [row] = await getLatestTaxAdjustmentDocumentBefore.run(
      { ownerId, year },
      client ?? this.db,
    );
    return row;
  }

  /** The year's final copy: the latest one that was stored. Undefined when it was never finalized. */
  public async getFinal(
    ownerId: string,
    year: number,
    client?: PoolClient,
  ): Promise<TaxAdjustmentDocumentFinalRow | undefined> {
    const [row] = await getTaxAdjustmentDocumentFinal.run({ ownerId, year }, client ?? this.db);
    return row;
  }

  /**
   * Stores the document a year was finalized as, with who finalized it and why. It becomes the
   * year's final copy; the copies stored before it stay as they are.
   */
  public async storeFinal(
    params: {
      ownerId: string;
      year: number;
      model: DocumentModel;
      finalizedBy: string | null;
      reason: string | null;
    },
    client: PoolClient,
  ): Promise<TaxAdjustmentDocumentFinalRow> {
    const { ownerId, year, model, finalizedBy, reason } = params;
    const [row] = await insertTaxAdjustmentDocumentFinal.run(
      { ownerId, year, finalModel: JSON.stringify(model), finalizedBy, reason },
      client,
    );
    if (!row) {
      throw new Error(`Finalizing the tax adjustment document of ${year} returned no row`);
    }
    return row;
  }

  /**
   * Stores a year's settings in place of what it had, in one transaction that holds the year's
   * row: what `settings` is given (the row as stored, undefined for a year with none) is what
   * they replace. Final copies are not touched.
   *
   * With `expectedUpdatedAt` the save is refused unless the stored row was last changed at that
   * moment, so two saves that start from the same settings cannot both pass.
   */
  public async saveSettings(params: {
    ownerId: string;
    year: number;
    settings: (stored: TaxAdjustmentDocumentRow | undefined) => DocumentSettings;
    expectedUpdatedAt?: Date | null;
  }): Promise<TaxAdjustmentDocumentRow> {
    const { ownerId, year, expectedUpdatedAt } = params;
    return this.db.transaction(async client => {
      const stored = await this.getByYearForUpdate(ownerId, year, client);
      if (
        expectedUpdatedAt != null &&
        stored?.updated_at.getTime() !== expectedUpdatedAt.getTime()
      ) {
        throw new GraphQLError(
          `The settings of the tax adjustment document of ${year} were changed since they were read; read them again and make your change to what they are now.`,
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      }
      const [row] = await upsertTaxAdjustmentDocumentSettings.run(
        { ownerId, year, settings: JSON.stringify(params.settings(stored)) },
        client,
      );
      if (!row) {
        throw new Error(`Saving the tax adjustment document settings of ${year} returned no row`);
      }
      return row;
    });
  }

  /**
   * Gives a year that has no settings its first ones, in one transaction: reads the year they are
   * copied from (`fromYear`, else the latest earlier year that has settings), has `prepare` turn
   * them into the new year's (it gets null when there is no year to copy), and stores the result.
   * With `fromStandardText` no year is read. Refuses a year that already has settings, a
   * `fromYear` that has none, and `fromStandardText` together with a `fromYear`.
   */
  public async initializeSettings(params: {
    ownerId: string;
    year: number;
    fromYear?: number | null;
    fromStandardText?: boolean;
    prepare: (source: DocumentSettings | null) => DocumentSettings;
  }): Promise<TaxAdjustmentDocumentRow> {
    const { ownerId, year, fromYear, fromStandardText = false, prepare } = params;
    if (fromStandardText && fromYear != null) {
      throw new GraphQLError(
        `The tax adjustment document of ${year} can start from the settings of ${fromYear} or from the standard text, not from both; send fromYear or fromStandardText.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }
    const alreadySet = () =>
      new GraphQLError(
        `The tax adjustment document of ${year} already has settings; save changes to them instead of initializing the year again.`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    return this.db.transaction(async client => {
      if (await this.getByYear(ownerId, year, client)) {
        throw alreadySet();
      }
      let source: TaxAdjustmentDocumentRow | null | undefined = null;
      if (!fromStandardText) {
        source =
          fromYear == null
            ? await this.getLatestBefore(ownerId, year, client)
            : await this.getByYear(ownerId, fromYear, client);
      }
      if (fromYear != null && !source) {
        throw new GraphQLError(
          `No tax adjustment document settings are saved for ${fromYear}, so ${year} cannot start from them.`,
          { extensions: { code: 'BAD_USER_INPUT' } },
        );
      }
      const settings = prepare(source ? storedSettings(source) : null);
      // The unique key decides between two requests that both found the year empty.
      const [row] = await insertTaxAdjustmentDocumentSettings.run(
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
