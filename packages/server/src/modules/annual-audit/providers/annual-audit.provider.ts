import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { getTimelessDateYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { DynamicReportProvider } from '../../reports/providers/dynamic-report.provider.js';
import {
  assignTemplateSlot,
  readTemplateSlots,
  templateSlotsToEvidence,
} from '../helpers/template-slots.helper.js';
import type {
  AnnualAuditOpeningBalanceStatusResult,
  AnnualAuditOpeningBalanceUserType,
  AnnualAuditReportType,
  AnnualAuditStepStatus,
  AnnualAuditStepStatusResult,
  ICompleteStepQuery,
  IGetBalanceChargeQuery,
  IGetStepStatusesQuery,
  IGetStepStatusQuery,
  IRemoveWorkingTemplateQuery,
  IRenameWorkingTemplateQuery,
  IResetStep09ForTemplateQuery,
  IUpsertStep05EvidenceQuery,
  IUpsertStep09StatusQuery,
  IUpsertStepStatusQuery,
  IUpsertTaxPayableEvidenceEntryQuery,
  SetAnnualAuditStep09StatusInput,
  SetAnnualAuditStepStatusInput,
  SetAnnualAuditWorkingTemplateInput,
} from '../types.js';

const getStepStatuses = sql<IGetStepStatusesQuery>`
  SELECT owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at
  FROM accounter_schema.annual_audit_step_status
  WHERE owner_id = $ownerId AND year = $year;
`;

const getStepStatus = sql<IGetStepStatusQuery>`
  SELECT owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at
  FROM accounter_schema.annual_audit_step_status
  WHERE owner_id = $ownerId AND year = $year AND step_id = $stepId;
`;

const upsertStepStatus = sql<IUpsertStepStatusQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, notes, completed_at)
  VALUES ($ownerId!, $year!, $stepId!, $status!, $notes, CASE WHEN $status! = 'COMPLETED' THEN now() ELSE NULL END)
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET status       = EXCLUDED.status,
        notes        = EXCLUDED.notes,
        completed_at = CASE
          WHEN EXCLUDED.status = 'COMPLETED' AND annual_audit_step_status.completed_at IS NULL
            THEN now()
          WHEN EXCLUDED.status != 'COMPLETED'
            THEN NULL
          ELSE annual_audit_step_status.completed_at
        END
  RETURNING owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at;
`;

// Marks a step as done and keeps its notes, its evidence and the time it was first completed
const completeStep = sql<ICompleteStepQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, completed_at)
  VALUES ($ownerId!, $year!, $stepId!, 'COMPLETED', now())
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET status       = 'COMPLETED',
        completed_at = COALESCE(annual_audit_step_status.completed_at, now())
  RETURNING owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at;
`;

const upsertStep09Status = sql<IUpsertStep09StatusQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, notes, evidence_json, completed_at)
  VALUES (
    $ownerId!, $year!, '9', $status!, NULL, $evidenceJson::jsonb,
    CASE WHEN $status! = 'COMPLETED' THEN now() ELSE NULL END
  )
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET status        = EXCLUDED.status,
        notes         = EXCLUDED.notes,
        evidence_json = EXCLUDED.evidence_json,
        completed_at  = CASE
          WHEN EXCLUDED.status = 'COMPLETED'
            THEN COALESCE(annual_audit_step_status.completed_at, now())
          ELSE NULL
        END
  RETURNING owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at;
`;

/**
 * Drops every step 09 evidence key (balanceSheetTemplateName, profitAndLossTemplateName or the
 * legacy lockedTemplateName) that points at the given template, across all years. Keys pointing at
 * other templates are kept. A row left with the other report's template goes to IN_PROGRESS (as
 * setStep09Status would mark it); a row left with nothing goes to PENDING.
 */
const resetStep09ForTemplate = sql<IResetStep09ForTemplateQuery>`
  UPDATE accounter_schema.annual_audit_step_status
  SET (evidence_json, status) = (
        SELECT remaining.evidence,
               CASE WHEN remaining.evidence = '{}'::jsonb THEN 'PENDING' ELSE 'IN_PROGRESS' END
        FROM (
          SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) AS evidence
          FROM jsonb_each(evidence_json) AS e
          WHERE e.value <> to_jsonb($templateName::text)
        ) AS remaining
      ),
      completed_at  = NULL
  WHERE owner_id = $ownerId
    AND step_id   = '9'
    AND (
      evidence_json->>'lockedTemplateName' = $templateName
      OR evidence_json->>'balanceSheetTemplateName' = $templateName
      OR evidence_json->>'profitAndLossTemplateName' = $templateName
    );
`;

/**
 * Merges working-template changes into step 05 evidence in one statement: drops the cleared keys,
 * then sets the patched ones. Other keys, the status and the notes are left as they are, and two
 * overlapping calls for different reports can't overwrite each other.
 */
const upsertStep05Evidence = sql<IUpsertStep05EvidenceQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, evidence_json)
  VALUES ($ownerId!, $year!, '5', 'PENDING', $patch::jsonb)
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET evidence_json =
      (COALESCE(annual_audit_step_status.evidence_json, '{}'::jsonb) - $removedKeys::text[])
      || EXCLUDED.evidence_json
  RETURNING owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at;
`;

/** Points step 05 working-template evidence at a renamed template, across all years. */
const renameWorkingTemplate = sql<IRenameWorkingTemplateQuery>`
  UPDATE accounter_schema.annual_audit_step_status
  SET evidence_json = (
    SELECT jsonb_object_agg(
      e.key,
      CASE WHEN e.value = to_jsonb($prevName::text) THEN to_jsonb($newName::text) ELSE e.value END
    )
    FROM jsonb_each(evidence_json) AS e
  )
  WHERE owner_id = $ownerId
    AND step_id   = '5'
    AND (
      evidence_json->>'balanceSheetTemplateName' = $prevName
      OR evidence_json->>'profitAndLossTemplateName' = $prevName
    );
`;

/** Drops step 05 working-template evidence keys that point at a deleted template. */
const removeWorkingTemplate = sql<IRemoveWorkingTemplateQuery>`
  UPDATE accounter_schema.annual_audit_step_status
  SET evidence_json = (
    SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    FROM jsonb_each(evidence_json) AS e
    WHERE e.value <> to_jsonb($templateName::text)
  )
  WHERE owner_id = $ownerId
    AND step_id   = '5'
    AND (
      evidence_json->>'balanceSheetTemplateName' = $templateName
      OR evidence_json->>'profitAndLossTemplateName' = $templateName
    );
`;

const getBalanceCharge = sql<IGetBalanceChargeQuery>`
  WITH ledger_by_charge AS (
    SELECT count(DISTINCT x.id) AS ledger_count,
           array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities,
           min(x.value_date) AS min_value_date,
           max(x.value_date) AS max_value_date,
           min(x.invoice_date) AS min_invoice_date,
           max(x.invoice_date) AS max_invoice_date,
           x.charge_id
    FROM (
      SELECT lr.charge_id,
             lr.id,
             lr.value_date,
             lr.invoice_date,
             unnest(
               ARRAY[
                 lr.credit_entity1,
                 lr.credit_entity2,
                 lr.debit_entity1,
                 lr.debit_entity2
               ]
             ) AS financial_entity
      FROM accounter_schema.ledger_records lr
      WHERE lr.charge_id IS NOT NULL
      AND lr.owner_id = $ownerId
    ) x
    GROUP BY x.charge_id
  )
  SELECT c.id
  FROM accounter_schema.charges c
  LEFT JOIN ledger_by_charge l ON l.charge_id = c.id
  WHERE c.owner_id = $ownerId
    AND type = 'FINANCIAL'
    AND l.min_value_date <= make_date($year, 12, 31)
    AND l.max_value_date >= make_date($year, 12, 31)
    AND user_description ILIKE '%balance%'`;

/**
 * Sets, or with a null value drops, one entry of a step 13 evidence map (the notes on tax payable
 * movements, or the months of advance payments), keyed by charge, in one statement: the other
 * entries, the other evidence keys, the status and the step notes are left as they are, and two
 * entries saved at once cannot overwrite each other.
 */
const upsertTaxPayableEvidenceEntry = sql<IUpsertTaxPayableEvidenceEntryQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, evidence_json)
  VALUES (
    $ownerId!, $year!, '13', 'PENDING',
    CASE WHEN $value::text IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object($key!::text, jsonb_build_object($chargeId!::text, $value::text))
    END
  )
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET evidence_json = jsonb_set(
      COALESCE(annual_audit_step_status.evidence_json, '{}'::jsonb),
      ARRAY[$key!::text],
      CASE WHEN $value::text IS NULL
        THEN COALESCE(annual_audit_step_status.evidence_json->$key!::text, '{}'::jsonb)
          - $chargeId!::text
        ELSE COALESCE(annual_audit_step_status.evidence_json->$key!::text, '{}'::jsonb)
          || jsonb_build_object($chargeId!::text, $value::text)
      END
    )
  RETURNING owner_id, year, step_id, status, notes, evidence_json, updated_at, completed_at;
`;

/** The step 13 evidence key holding the notes on tax payable movements, by charge ID */
const TAX_PAYABLE_NOTES_KEY = 'taxPayableNotes';
/** The step 13 evidence key holding the months of advance payments set by the user, by charge ID */
const TAX_PAYABLE_ADVANCE_PERIODS_KEY = 'taxPayableAdvancePeriods';

/** Step 05 evidence keys holding each report's working template. */
const WORKING_TEMPLATE_KEYS: ReadonlyArray<{ reportType: AnnualAuditReportType; key: string }> = [
  { reportType: 'BALANCE_SHEET', key: 'balanceSheetTemplateName' },
  { reportType: 'PROFIT_AND_LOSS', key: 'profitAndLossTemplateName' },
];

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AnnualAuditProvider {
  constructor(
    private adminContextProvider: AdminContextProvider,
    private dynamicReportProvider: DynamicReportProvider,
    private db: TenantAwareDBClient,
  ) {}

  public async getOpeningBalanceStatus(
    ownerId: string,
    year: number,
  ): Promise<AnnualAuditOpeningBalanceStatusResult> {
    const adminContext = await this.adminContextProvider.getVerifiedAdminContext();
    const { initialAccounterYear, dateEstablished } = adminContext;

    // Guard: missing configuration
    if (initialAccounterYear == null || dateEstablished == null) {
      return {
        id: `${ownerId}:${year}`,
        userType: 'BLOCKED' as AnnualAuditOpeningBalanceUserType,
        balanceChargeId: null,
        derivedStatus: 'BLOCKED',
        errorMessage:
          "Business configuration is incomplete. Set the admin context's initialAccounterYear, and the business's registration date on its Admin tab.",
      };
    }

    const establishedYear = getTimelessDateYear(dateEstablished);
    const userType = this.classifyUserType(year, initialAccounterYear, establishedYear);

    if (userType === 'ERROR') {
      return {
        id: `${ownerId}:${year}`,
        userType: 'ERROR',
        balanceChargeId: null,
        derivedStatus: 'BLOCKED',
        errorMessage: `Report year ${year} precedes the first year tracked in Accounter (${initialAccounterYear}). Verify the business configuration (initialAccounterYear, dateEstablished) and try again.`,
      };
    }

    if (userType === 'NEW') {
      return {
        id: `${ownerId}:${year}`,
        userType: 'NEW',
        balanceChargeId: null,
        derivedStatus: 'COMPLETED',
      };
    }

    if (userType === 'CONTINUING') {
      // Prior-year data is already in-system; no DB checks needed.
      // derivedStatus is always PENDING — accountant approval is required.
      return {
        id: `${ownerId}:${year}`,
        userType: 'CONTINUING',
        balanceChargeId: null,
        derivedStatus: 'PENDING',
      };
    }

    // MIGRATING: check for balance charge
    const balanceChargeId = await this.checkBalanceChargeExists(ownerId, year - 1);

    const derivedStatus = this.computeMigratingDerivedStatus(balanceChargeId);

    return {
      id: `${ownerId}:${year}`,
      userType,
      balanceChargeId,
      derivedStatus,
    };
  }

  private classifyUserType(
    reportYear: number,
    initialAccounterYear: number,
    establishedYear: number,
  ): AnnualAuditOpeningBalanceUserType {
    if (reportYear < initialAccounterYear) {
      return 'ERROR';
    }
    if (reportYear === initialAccounterYear && establishedYear === initialAccounterYear) {
      return 'NEW';
    }
    if (reportYear === initialAccounterYear && establishedYear < initialAccounterYear) {
      return 'MIGRATING';
    }
    return 'CONTINUING';
  }

  private computeMigratingDerivedStatus(balanceChargeId: string | null): AnnualAuditStepStatus {
    // COMPLETED is never set automatically; accountant approval is required.
    if (balanceChargeId) {
      return 'IN_PROGRESS';
    }
    return 'PENDING';
  }

  private async checkBalanceChargeExists(ownerId: string, year: number): Promise<string | null> {
    const result = await getBalanceCharge.run({ ownerId, year }, this.db);
    return result[0]?.id || null;
  }

  // ─── Persistence: manual step statuses ───────────────────────────────────

  public async getStepStatuses(
    ownerId: string,
    year: number,
  ): Promise<AnnualAuditStepStatusResult[]> {
    const rows = await getStepStatuses.run({ ownerId, year }, this.db);
    return rows.map(r => this.mapStepStatusRow(r));
  }

  public async upsertStepStatus(
    input: SetAnnualAuditStepStatusInput,
  ): Promise<AnnualAuditStepStatusResult> {
    const { ownerId, year, stepId, status, notes } = input;

    const [row] = await upsertStepStatus.run(
      { ownerId, year, stepId, status, notes: notes ?? null },
      this.db,
    );

    if (!row) {
      throw new Error(`Failed to upsert annual audit step status for step ${stepId}`);
    }
    return this.mapStepStatusRow(row);
  }

  /**
   * Marks a step COMPLETED because the action it stands for was done, such as step 12 when the
   * financial statements are finalized. Its notes and evidence stay, and so does the time it was
   * first completed. Pass the `client` of the transaction the action writes in.
   */
  public async completeStep(
    params: { ownerId: string; year: number; stepId: string },
    client?: PoolClient,
  ): Promise<AnnualAuditStepStatusResult> {
    const [row] = await completeStep.run(params, client ?? this.db);
    if (!row) {
      throw new Error(`Failed to complete annual audit step ${params.stepId}`);
    }
    return this.mapStepStatusRow(row);
  }

  public async setStep09Status(
    input: SetAnnualAuditStep09StatusInput,
  ): Promise<AnnualAuditStepStatusResult> {
    const { ownerId, year, templateName, reportType } = input;

    const [existing] = await getStepStatus.run({ ownerId, year, stepId: '9' }, this.db);
    const prev = readTemplateSlots(existing?.evidence_json);
    const next = assignTemplateSlot(prev, templateName, reportType);

    // A locked template that isn't already one of this year's is another year's final template:
    // locking it here would let this year unlock it later, out from under that year.
    if (templateName !== prev.balanceSheet && templateName !== prev.profitAndLoss) {
      const template = await this.dynamicReportProvider.getTemplate({
        name: templateName,
        ownerId,
      });
      if (template?.is_locked) {
        throw new GraphQLError(
          `Report template "${templateName}" is locked as another year's final template`,
        );
      }
    }

    // Unlock templates this year no longer references (best-effort; they may be gone already),
    // and drop them from any other audit year still pointing at them.
    const stillUsed = new Set([next.balanceSheet, next.profitAndLoss]);
    const released = new Set(
      [prev.balanceSheet, prev.profitAndLoss].filter(
        (name): name is string => !!name && !stillUsed.has(name),
      ),
    );
    for (const name of released) {
      try {
        await this.dynamicReportProvider.unlockTemplate({ name, ownerId });
      } catch {
        // Template may have been deleted; ignore
      }
      await this.resetStep09ForTemplate(ownerId, name);
    }

    await this.dynamicReportProvider.lockTemplate({ name: templateName, ownerId });

    const status: AnnualAuditStepStatus =
      next.balanceSheet && next.profitAndLoss ? 'COMPLETED' : 'IN_PROGRESS';
    const evidenceJson = JSON.stringify(templateSlotsToEvidence(next));
    const [row] = await upsertStep09Status.run({ ownerId, year, status, evidenceJson }, this.db);

    if (!row) {
      throw new Error('Failed to upsert annual audit step 09 status');
    }
    return this.mapStepStatusRow(row);
  }

  public async resetStep09ForTemplate(ownerId: string, templateName: string): Promise<void> {
    await resetStep09ForTemplate.run({ ownerId, templateName }, this.db);
  }

  // ─── Step 05: working templates ──────────────────────────────────────────

  public async setWorkingTemplate(
    input: SetAnnualAuditWorkingTemplateInput,
  ): Promise<AnnualAuditStepStatusResult> {
    const { ownerId, year, reportType } = input;
    const templateName = input.templateName || null;

    if (templateName) {
      const template = await this.dynamicReportProvider.getTemplate({
        name: templateName,
        ownerId,
      });
      if (!template) {
        throw new Error(`Report template "${templateName}" not found`);
      }
    }

    // Set the chosen report(s) to the template, or clear them, without reading the row first
    const keys = WORKING_TEMPLATE_KEYS.filter(
      ({ reportType: keyReportType }) => !reportType || keyReportType === reportType,
    ).map(({ key }) => key);
    const patch = templateName ? Object.fromEntries(keys.map(key => [key, templateName])) : {};
    const removedKeys = templateName ? [] : keys;

    const [row] = await upsertStep05Evidence.run(
      { ownerId, year, patch: JSON.stringify(patch), removedKeys },
      this.db,
    );
    if (!row) {
      throw new Error('Failed to save annual audit working template');
    }
    return this.mapStepStatusRow(row);
  }

  /** Follows a dynamic report template rename in every year's working templates. */
  public async renameWorkingTemplate(
    ownerId: string,
    prevName: string,
    newName: string,
  ): Promise<void> {
    await renameWorkingTemplate.run({ ownerId, prevName, newName }, this.db);
  }

  /** Forgets a deleted dynamic report template in every year's working templates. */
  public async removeWorkingTemplate(ownerId: string, templateName: string): Promise<void> {
    await removeWorkingTemplate.run({ ownerId, templateName }, this.db);
  }

  // ─── Step 13: notes on tax payable movements ─────────────────────────────

  /** The accountant's notes on the tax payable movements of a year, by charge ID */
  public async getTaxPayableNotes(ownerId: string, year: number): Promise<Map<string, string>> {
    const [row] = await getStepStatus.run({ ownerId, year, stepId: '13' }, this.db);
    return readTaxPayableNotes(row?.evidence_json);
  }

  /** Saves, or with an empty note removes, the note on one tax payable movement of a year */
  public async setTaxPayableNote(input: {
    ownerId: string;
    year: number;
    chargeId: string;
    note?: string | null;
  }): Promise<AnnualAuditStepStatusResult> {
    const note = input.note?.trim() || null;
    const [row] = await upsertTaxPayableEvidenceEntry.run(
      {
        ownerId: input.ownerId,
        year: input.year,
        chargeId: input.chargeId,
        key: TAX_PAYABLE_NOTES_KEY,
        value: note,
      },
      this.db,
    );
    if (!row) {
      throw new Error('Failed to save the tax payable movement note');
    }
    return this.mapStepStatusRow(row);
  }

  /**
   * The months set for advance payments, by charge ID, from the step 13 evidence of the given years
   * (a payment's month is stored with the year it was paid in)
   */
  public async getTaxPayableAdvancePeriods(
    ownerId: string,
    years: readonly number[],
  ): Promise<Map<string, { year: number; month: number }>> {
    const periods = new Map<string, { year: number; month: number }>();
    for (const year of years) {
      const [row] = await getStepStatus.run({ ownerId, year, stepId: '13' }, this.db);
      for (const [chargeId, value] of readEvidenceMap(
        row?.evidence_json,
        TAX_PAYABLE_ADVANCE_PERIODS_KEY,
      )) {
        const period = parseAdvancePeriod(value);
        if (period) {
          periods.set(chargeId, period);
        }
      }
    }
    return periods;
  }

  /**
   * Sets, or with a null period removes, the month an advance payment pays for (YYYY-MM). It is
   * stored with the year the payment was made in, `paymentYear`
   */
  public async setTaxPayableAdvancePeriod(input: {
    ownerId: string;
    paymentYear: number;
    chargeId: string;
    period?: string | null;
  }): Promise<AnnualAuditStepStatusResult> {
    const period = input.period?.trim() || null;
    if (period && !parseAdvancePeriod(period)) {
      throw new GraphQLError(`Invalid advance period "${period}": expected YYYY-MM`);
    }
    const [row] = await upsertTaxPayableEvidenceEntry.run(
      {
        ownerId: input.ownerId,
        year: input.paymentYear,
        chargeId: input.chargeId,
        key: TAX_PAYABLE_ADVANCE_PERIODS_KEY,
        value: period,
      },
      this.db,
    );
    if (!row) {
      throw new Error('Failed to save the advance period');
    }
    return this.mapStepStatusRow(row);
  }

  private mapStepStatusRow(r: {
    owner_id: string;
    year: number;
    step_id: string;
    status: string;
    notes?: string | null;
    evidence_json?: unknown;
    updated_at: Date;
    completed_at?: Date | null;
  }): AnnualAuditStepStatusResult {
    return {
      id: `${r.owner_id}:${r.year}:${r.step_id}`,
      ownerId: r.owner_id,
      year: r.year,
      stepId: r.step_id,
      status: r.status as AnnualAuditStepStatus,
      notes: r.notes ?? null,
      evidence: r.evidence_json == null ? null : JSON.stringify(r.evidence_json),
      updatedAt: r.updated_at,
      completedAt: r.completed_at ?? null,
    };
  }
}

/** Reads one map of step 13 evidence (charge ID to text), ignoring anything malformed */
function readEvidenceMap(evidence: unknown, key: string): Map<string, string> {
  const entries = new Map<string, string>();
  if (!evidence || typeof evidence !== 'object') {
    return entries;
  }
  const stored = (evidence as Record<string, unknown>)[key];
  if (!stored || typeof stored !== 'object') {
    return entries;
  }
  for (const [chargeId, value] of Object.entries(stored)) {
    if (typeof value === 'string' && value.trim()) {
      entries.set(chargeId, value.trim());
    }
  }
  return entries;
}

/** Reads the notes on tax payable movements out of step 13 evidence, ignoring anything malformed */
export function readTaxPayableNotes(evidence: unknown): Map<string, string> {
  return readEvidenceMap(evidence, TAX_PAYABLE_NOTES_KEY);
}

/** A YYYY-MM month, or null when it is not one */
export function parseAdvancePeriod(value: string): { year: number; month: number } | null {
  const match = value.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return null;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}
