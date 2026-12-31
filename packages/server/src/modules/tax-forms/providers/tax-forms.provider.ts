import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { TaxFormSignatory } from '../../reports/helpers/tax-form-signature.helper.js';
import type { StoredTaxFormCells } from '../helpers/tax-form-cells.helper.js';
import type {
  FilledTaxForm,
  IGetTaxFormDraftQuery,
  IGetTaxFormFinalDocumentsQuery,
  IGetTaxFormFinalQuery,
  IInsertTaxFormFinalQuery,
  ILockTaxFormQuery,
  ISaveTaxFormDraftQuery,
  TaxFormDraftRow,
  TaxFormFile,
  TaxFormFileStamp,
  TaxFormFinalRow,
  TaxFormKey,
} from '../types.js';

const lockTaxForm = sql<ILockTaxFormQuery>`
  SELECT pg_advisory_xact_lock(
    hashtextextended(format('tax-form:%s:%s:%s', $ownerId!::uuid, $form!::text, $year!::int), 0)
  ) AS locked;`;

const getTaxFormDraft = sql<IGetTaxFormDraftQuery>`
  SELECT cells, file_date::text AS file_date, file_hash, saved_at
  FROM accounter_schema.tax_form_drafts
  WHERE owner_id = $ownerId! AND form = $form! AND year = $year!;`;

const saveTaxFormDraft = sql<ISaveTaxFormDraftQuery>`
  INSERT INTO accounter_schema.tax_form_drafts
    (owner_id, form, year, cells, file_date, file_hash, saved_by)
  VALUES
    ($ownerId!, $form!, $year!, $cells!::jsonb, $fileDate::text::date, $fileHash, $savedBy)
  ON CONFLICT (owner_id, form, year) DO UPDATE
    SET cells = EXCLUDED.cells,
        file_date = EXCLUDED.file_date,
        file_hash = EXCLUDED.file_hash,
        saved_at = now(),
        saved_by = EXCLUDED.saved_by
  RETURNING saved_at;`;

const getTaxFormFinal = sql<IGetTaxFormFinalQuery>`
  SELECT id, owner_id, year, final_model, file_name, file_date::text AS file_date, file_hash,
    form_name, form_pages, finalized_at, finalize_reason
  FROM accounter_schema.tax_form_finals
  WHERE owner_id = $ownerId! AND form = $form! AND year = $year!;`;

const getTaxFormFinalDocuments = sql<IGetTaxFormFinalDocumentsQuery>`
  SELECT file_content, form_content
  FROM accounter_schema.tax_form_finals
  WHERE id = $id!;`;

const insertTaxFormFinal = sql<IInsertTaxFormFinalQuery>`
  INSERT INTO accounter_schema.tax_form_finals (
    owner_id, form, year, final_model, file_name, file_date, file_content, file_hash,
    form_name, form_content, form_hash, form_pages, template_year, template_hash,
    signatories, finalized_at, finalized_by, finalize_reason
  )
  VALUES (
    $ownerId!, $form!, $year!, $finalModel!::jsonb, $fileName!, $fileDate!::text::date,
    $fileContent!, $fileHash!, $formName!, $formContent!, $formHash!, $formPages!,
    $templateYear!, $templateHash!, $signatories!::jsonb, $finalizedAt!, $finalizedBy, $reason
  )
  RETURNING id;`;

const stampOf = (date: string | null, hash: string | null): TaxFormFileStamp | null =>
  date && hash ? { date: date as TimelessDateString, hash } : null;

/** The refusal of whatever would change a form that is final */
export function taxFormIsFinal({ form, year }: Pick<TaxFormKey, 'form' | 'year'>): GraphQLError {
  return new GraphQLError(`The form ${form} of ${year} is final, so it can't be changed`, {
    extensions: { code: 'REPORT_FINALIZED' },
  });
}

/**
 * The drafts and the final copies of the tax forms. Access is the caller's to check
 * (`resolveReportOwner`); row-level security keeps every query within the request's businesses.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TaxFormsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /**
   * Opens a form for a change until `client`'s transaction ends: refused when the form is final,
   * and nobody else saves its values, its draft or its final copy meanwhile. Every write of a value
   * the form prints from its own tables calls this first.
   */
  public async lockForChange(key: TaxFormKey, client: PoolClient): Promise<void> {
    await lockTaxForm.run(key, client);
    if (await this.getFinal(key, client)) {
      throw taxFormIsFinal(key);
    }
  }

  /** The form as it was last saved; null when it never was */
  public async getDraft(key: TaxFormKey): Promise<TaxFormDraftRow | null> {
    const [row] = await getTaxFormDraft.run(key, this.db);
    return row
      ? {
          cells: row.cells as StoredTaxFormCells,
          file: stampOf(row.file_date, row.file_hash),
          savedAt: row.saved_at,
        }
      : null;
  }

  /** Replaces the draft of the form. Call `lockForChange` first, in the same transaction */
  public async saveDraft(
    params: TaxFormKey & {
      cells: StoredTaxFormCells;
      file: TaxFormFileStamp | null;
      savedBy: string | null;
    },
    client: PoolClient,
  ): Promise<{ savedAt: Date }> {
    const { cells, file, ...rest } = params;
    const [row] = await saveTaxFormDraft.run(
      { ...rest, cells: JSON.stringify(cells), fileDate: file?.date, fileHash: file?.hash },
      client,
    );
    if (!row) {
      throw new Error(`Saving the draft of form ${params.form} of ${params.year} returned no row`);
    }
    return { savedAt: row.saved_at };
  }

  /** The final copy of the form; null when it was not finalized */
  public async getFinal(key: TaxFormKey, client?: PoolClient): Promise<TaxFormFinalRow | null> {
    const [row] = await getTaxFormFinal.run(key, client ?? this.db);
    return row
      ? {
          id: row.id,
          ownerId: row.owner_id,
          year: row.year,
          model: row.final_model,
          fileName: row.file_name,
          file: { date: row.file_date as TimelessDateString, hash: row.file_hash },
          formName: row.form_name,
          formPages: row.form_pages,
          finalizedAt: row.finalized_at,
          reason: row.finalize_reason,
        }
      : null;
  }

  /** The two documents of a final copy, byte for byte */
  public async getFinalDocuments(id: string): Promise<{ file: Uint8Array; form: Uint8Array }> {
    const [row] = await getTaxFormFinalDocuments.run({ id }, this.db);
    if (!row) {
      throw new GraphQLError('The final copy of the form was not found', {
        extensions: { code: 'NOT_FOUND' },
      });
    }
    return { file: row.file_content, form: row.form_content };
  }

  /** Stores the final copy of the form. Call `lockForChange` first, in the same transaction */
  public async storeFinal(
    params: TaxFormKey & {
      model: unknown;
      file: TaxFormFile;
      filledForm: FilledTaxForm;
      filledFormHash: string;
      signatories: readonly TaxFormSignatory[];
      finalizedAt: Date;
      finalizedBy: string | null;
      reason: string | null;
    },
    client: PoolClient,
  ): Promise<{ id: string }> {
    const { file, filledForm } = params;
    const [row] = await insertTaxFormFinal.run(
      {
        ownerId: params.ownerId,
        form: params.form,
        year: params.year,
        finalModel: JSON.stringify(params.model),
        fileName: file.fileName,
        fileDate: file.stamp.date,
        fileContent: Buffer.from(file.bytes),
        fileHash: file.stamp.hash,
        formName: filledForm.fileName,
        formContent: Buffer.from(filledForm.pdf),
        formHash: params.filledFormHash,
        formPages: filledForm.pages,
        templateYear: filledForm.template.year,
        templateHash: filledForm.template.hash,
        signatories: JSON.stringify(params.signatories),
        finalizedAt: params.finalizedAt,
        finalizedBy: params.finalizedBy,
        reason: params.reason,
      },
      client,
    );
    if (!row) {
      throw new Error(`Finalizing form ${params.form} of ${params.year} returned no row`);
    }
    return row;
  }
}
