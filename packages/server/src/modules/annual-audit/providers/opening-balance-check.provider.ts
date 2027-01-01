import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IGetStepEvidenceQuery,
  IUpsertDifferenceExplanationQuery,
} from '../__generated__/opening-balance-check.types.js';
import { addDaysToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { LedgerYearEndBalancesProvider } from '../../ledger/providers/ledger-year-end-balances.provider.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { recordToSnapshotValues } from '../../reports/helpers/dynamic-report.helper.js';
import { DynamicReportProvider } from '../../reports/providers/dynamic-report.provider.js';
import {
  compareOpeningBalances,
  DIFFERENCE_EXPLANATIONS_KEY,
  readDifferenceExplanations,
  toDebitPositive,
  type OpeningBalanceComparison,
  type OpeningBalanceSignedOffSource,
} from '../helpers/opening-balance-check.helper.js';
import { readTemplateSlots } from '../helpers/template-slots.helper.js';

const getStepEvidence = sql<IGetStepEvidenceQuery>`
  SELECT step_id, evidence_json
  FROM accounter_schema.annual_audit_step_status
  WHERE owner_id = $ownerId! AND year = $year! AND step_id = $stepId!;
`;

// Sets or removes one account explanation in the step 3 evidence and leaves the rest of the row
// (status, notes, other keys) as it is. The row is created as PENDING when missing.
const upsertDifferenceExplanation = sql<IUpsertDifferenceExplanationQuery>`
  INSERT INTO accounter_schema.annual_audit_step_status
    (owner_id, year, step_id, status, evidence_json)
  VALUES ($ownerId!, $year!, '3', 'PENDING',
          jsonb_build_object($key!::text, $patch!::jsonb - $removedKeys!::text[]))
  ON CONFLICT (owner_id, year, step_id) DO UPDATE
    SET evidence_json = COALESCE(annual_audit_step_status.evidence_json, '{}'::jsonb)
      || jsonb_build_object(
           $key!::text,
           (COALESCE(annual_audit_step_status.evidence_json -> $key!::text, '{}'::jsonb)
             - $removedKeys!::text[])
           || $patch!::jsonb
         );
`;

/** The previous year end checked, where its signed-off figures come from, and the comparison. */
export interface OpeningBalanceCheckResult extends OpeningBalanceComparison {
  ownerId: string;
  /** the audited year: its opening balances are the previous year's closing ones */
  year: number;
  closingDate: TimelessDateString;
  source: OpeningBalanceSignedOffSource;
  /** the final Balance Sheet template, for FINAL_BALANCE_SHEET */
  templateName: string | null;
  /** when the signed-off figures were captured (the baseline, or the lock) */
  capturedAt: Date | null;
}

type SignedOffFigures = {
  source: Exclude<OpeningBalanceSignedOffSource, 'NONE'>;
  /** debit positive, by entity id */
  balances: Map<string, number>;
  /** the period the figures sum; the books are summed over the same one */
  fromDate: TimelessDateString | null;
  templateName: string | null;
  capturedAt: Date;
};

/**
 * Step 3 of the annual audit for a business whose previous year is already in Accounter: the
 * previous year's closing balances in the books, compared with the figures the accountant signed
 * off, so approving the step means "no differences, or each one explained".
 *
 * The signed-off figures are, in this order:
 * 1. the previous year's final Balance Sheet (step 9): the newest baseline of its dynamic report
 *    template that ends on the closing date, for the business's own books;
 * 2. the balances frozen when the ledger lock reached the closing date
 *    (`LedgerYearEndBalancesProvider`).
 * With neither, there is nothing to compare: source NONE, and the step is reviewed by hand.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class OpeningBalanceCheckProvider {
  constructor(
    private db: TenantAwareDBClient,
    private dynamicReportProvider: DynamicReportProvider,
    private ledgerProvider: LedgerProvider,
    private ledgerYearEndBalancesProvider: LedgerYearEndBalancesProvider,
  ) {}

  public async getCheck(ownerId: string, year: number): Promise<OpeningBalanceCheckResult> {
    const closingDate = `${year - 1}-12-31` as TimelessDateString;
    const [signedOff, explanations] = await Promise.all([
      this.getSignedOffFigures(ownerId, year - 1, closingDate),
      this.getExplanations(ownerId, year),
    ]);

    if (!signedOff) {
      return {
        ownerId,
        year,
        closingDate,
        source: 'NONE',
        templateName: null,
        capturedAt: null,
        comparedCount: 0,
        differences: [],
        unexplainedCount: 0,
      };
    }

    const books = await this.getBookBalances(ownerId, signedOff.fromDate, closingDate);
    return {
      ownerId,
      year,
      closingDate,
      source: signedOff.source,
      templateName: signedOff.templateName,
      capturedAt: signedOff.capturedAt,
      ...compareOpeningBalances({ books, signedOff: signedOff.balances, explanations }),
    };
  }

  /**
   * Saves what the accountant wrote about one account's difference, with the difference it is
   * about; an empty text removes it. Fails when the account has no difference.
   */
  public async setExplanation({
    ownerId,
    year,
    entityId,
    explanation,
  }: {
    ownerId: string;
    year: number;
    entityId: string;
    explanation?: string | null;
  }): Promise<OpeningBalanceCheckResult> {
    const text = explanation?.trim() ?? '';
    const check = await this.getCheck(ownerId, year);
    const difference = check.differences.find(d => d.entityId === entityId);
    if (text && !difference) {
      throw new GraphQLError(
        check.source === 'NONE'
          ? `There are no signed-off figures for ${check.closingDate} to compare the opening balances with`
          : `Account ${entityId} has no opening balance difference to explain`,
      );
    }

    await upsertDifferenceExplanation.run(
      {
        ownerId,
        year,
        key: DIFFERENCE_EXPLANATIONS_KEY,
        patch: JSON.stringify(
          text && difference ? { [entityId]: { text, difference: difference.difference } } : {},
        ),
        removedKeys: text ? [] : [entityId],
      },
      this.db,
    );

    return this.getCheck(ownerId, year);
  }

  /**
   * Refuses to complete step 3 while a difference has no explanation. A business with no
   * signed-off figures passes: there is nothing to check, and the accountant reviews by hand.
   */
  public async assertApprovable(ownerId: string, year: number): Promise<void> {
    const check = await this.getCheck(ownerId, year);
    if (check.unexplainedCount > 0) {
      throw new GraphQLError(
        `${check.unexplainedCount} of the ${check.differences.length} differences between the books and the signed-off balances of ${check.closingDate} have no explanation. Explain each one (setAnnualAuditOpeningBalanceExplanation) before completing the step.`,
      );
    }
  }

  private async getExplanations(ownerId: string, year: number) {
    const [row] = await getStepEvidence.run({ ownerId, year, stepId: '3' }, this.db);
    return readDifferenceExplanations(row?.evidence_json);
  }

  private async getSignedOffFigures(
    ownerId: string,
    closingYear: number,
    closingDate: TimelessDateString,
  ): Promise<SignedOffFigures | null> {
    const finalBalanceSheet = await this.getFinalBalanceSheetFigures(
      ownerId,
      closingYear,
      closingDate,
    );
    if (finalBalanceSheet) {
      return finalBalanceSheet;
    }

    const frozen = await this.ledgerYearEndBalancesProvider.getYearEnd({
      ownerId,
      year: closingYear,
    });
    if (!frozen) {
      return null;
    }
    const balances = new Map<string, number>();
    for (const [entityId, balance] of frozen.balances) {
      balances.set(entityId, toDebitPositive(balance));
    }
    return {
      source: 'YEAR_END_LOCK',
      balances,
      fromDate: null,
      templateName: null,
      capturedAt: frozen.captured_at,
    };
  }

  private async getFinalBalanceSheetFigures(
    ownerId: string,
    closingYear: number,
    closingDate: TimelessDateString,
  ): Promise<SignedOffFigures | null> {
    const [step9] = await getStepEvidence.run({ ownerId, year: closingYear, stepId: '9' }, this.db);
    const templateName = readTemplateSlots(step9?.evidence_json).balanceSheet;
    if (!templateName) {
      return null;
    }

    const snapshots =
      await this.dynamicReportProvider.getSnapshotsMetaByOwnerIdLoader.load(ownerId);
    const [latest] = snapshots
      .filter(
        snapshot =>
          snapshot.template_name === templateName &&
          snapshot.to_date === closingDate &&
          snapshot.scope_owner_id === ownerId,
      )
      .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
    if (!latest) {
      return null;
    }
    const snapshot = await this.dynamicReportProvider.getSnapshotById({ id: latest.id });
    if (!snapshot) {
      return null;
    }

    // The baseline holds what the report showed: debit positive already.
    const balances = new Map<string, number>();
    for (const { entityId, value } of recordToSnapshotValues(snapshot.leaf_values)) {
      balances.set(entityId, value);
    }
    return {
      source: 'FINAL_BALANCE_SHEET',
      balances,
      fromDate: snapshot.from_date,
      templateName,
      capturedAt: snapshot.created_at,
    };
  }

  /**
   * Each account's balance in the books, debit positive, over the records with an invoice date
   * from `fromDate` (from the first record when null) through `closingDate`: the same records the
   * dynamic report and the year-end freeze sum.
   */
  private async getBookBalances(
    ownerId: string,
    fromDate: TimelessDateString | null,
    closingDate: TimelessDateString,
  ): Promise<Map<string, number>> {
    const [untilClosing, beforeFrom] = await Promise.all([
      this.ledgerProvider.getLedgerBalancesBeforeDate({
        beforeDate: addDaysToTimelessDate(closingDate, 1),
        ownerId,
      }),
      fromDate
        ? this.ledgerProvider.getLedgerBalancesBeforeDate({ beforeDate: fromDate, ownerId })
        : Promise.resolve([]),
    ]);

    const creditPositive = new Map<string, number>();
    for (const { entity_id, sum } of untilClosing) {
      if (entity_id) creditPositive.set(entity_id, Number(sum ?? 0));
    }
    for (const { entity_id, sum } of beforeFrom) {
      if (entity_id) {
        creditPositive.set(entity_id, (creditPositive.get(entity_id) ?? 0) - Number(sum ?? 0));
      }
    }

    const balances = new Map<string, number>();
    for (const [entityId, balance] of creditPositive) {
      balances.set(entityId, toDebitPositive(balance));
    }
    return balances;
  }
}
