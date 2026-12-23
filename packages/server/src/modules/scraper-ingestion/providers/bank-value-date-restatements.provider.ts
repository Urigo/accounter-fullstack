import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IDismissBankValueDateRestatementQuery,
  IGetOpenBankValueDateRestatementsByChargeIdsQuery,
  IInsertBankValueDateRestatementsQuery,
} from '../__generated__/bank-value-date-restatements.types.js';
import type { ChangedTransaction } from '../../../__generated__/types.js';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { LedgerProvider } from '../../ledger/providers/ledger.provider.js';
import { ScrapedRowChargesProvider } from './scraped-row-charges.provider.js';

const insertBankValueDateRestatements = sql<IInsertBankValueDateRestatementsQuery>`
  INSERT INTO accounter_schema.bank_value_date_restatements (
    owner_id, charge_id, source_row_id, old_value_date, new_value_date, ledger_built, in_locked_period
  )
  VALUES $$restatements(
    ownerId!, chargeId!, sourceRowId!, oldValueDate, newValueDate, ledgerBuilt!, inLockedPeriod!
  )
  ON CONFLICT (source_row_id, old_value_date, new_value_date) DO NOTHING;`;

/**
 * The restatements still open on each charge: not dismissed, and no ledger record of the charge
 * updated since the restatement was seen (a rebuilt ledger already uses the new date).
 */
const getOpenBankValueDateRestatementsByChargeIds = sql<IGetOpenBankValueDateRestatementsByChargeIdsQuery>`
  SELECT r.id, r.charge_id, r.source_row_id, r.old_value_date, r.new_value_date,
    r.ledger_built, r.in_locked_period, r.detected_at
  FROM accounter_schema.bank_value_date_restatements r
  WHERE r.charge_id = ANY($chargeIds!::UUID[])
    AND r.dismissed_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM accounter_schema.ledger_records lr
      WHERE lr.charge_id = r.charge_id AND lr.updated_at > r.detected_at
    )
  ORDER BY r.detected_at;`;

const dismissBankValueDateRestatement = sql<IDismissBankValueDateRestatementQuery>`
  UPDATE accounter_schema.bank_value_date_restatements
  SET dismissed_at = now()
  WHERE id = $id! AND dismissed_at IS NULL
  RETURNING id;`;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

/** The calendar day of a reported value, or null when it isn't one. */
function dayOf(value: string | null | undefined): TimelessDateString | null {
  if (!value || value === 'null') return null;
  return (DATE_PATTERN.exec(value)?.[0] as TimelessDateString | undefined) ?? null;
}

/** What a restated value date means for the ledger of the row's charge. */
export type ValueDateRestatement = {
  oldValueDate: TimelessDateString | null;
  newValueDate: TimelessDateString | null;
  /** The charge has ledger records, built with the old date */
  ledgerBuilt: boolean;
  /** The old or the new date is on or before the ledger lock */
  inLockedPeriod: boolean;
};

/** The value-date change in a row's changed fields, if it has one. */
export function valueDateChange(
  changed: Pick<ChangedTransaction, 'changedFields'>,
): { oldValueDate: TimelessDateString | null; newValueDate: TimelessDateString | null } | null {
  const field = changed.changedFields.find(f => f.field === 'value_date');
  if (!field) return null;
  const oldValueDate = dayOf(field.oldValue);
  const newValueDate = dayOf(field.newValue);
  return oldValueDate === newValueDate ? null : { oldValueDate, newValueDate };
}

/** True when either date is on or before the lock. Dates are `yyyy-mm-dd`, so they sort as text. */
export function isInLockedPeriod(
  dates: Array<string | null>,
  ledgerLock: string | null | undefined,
): boolean {
  if (!ledgerLock) return false;
  return dates.some(date => date !== null && date <= ledgerLock);
}

/**
 * Value dates the bank restated on rows that already reached a ledger: reported with the scrape,
 * and kept on the charge until its ledger is rebuilt or someone dismisses them.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BankValueDateRestatementsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private ledgerProvider: LedgerProvider,
    private scrapedRowChargesProvider: ScrapedRowChargesProvider,
  ) {}

  /**
   * What a changed row's value-date restatement means for its charge's ledger, or null when the
   * row's value date did not change or the row is in no charge.
   */
  public async assess(
    changed: Pick<ChangedTransaction, 'id' | 'changedFields'>,
  ): Promise<ValueDateRestatement | null> {
    const change = valueDateChange(changed);
    if (!change) return null;
    const chargeId = await this.scrapedRowChargesProvider.getChargeIdByScrapedRowIdLoader.load(
      changed.id,
    );
    if (!chargeId) return null;
    const [records, { ledgerLock }] = await Promise.all([
      this.ledgerProvider.getLedgerRecordsByChargesIdLoader.load(chargeId),
      this.adminContextProvider.getVerifiedAdminContext(),
    ]);
    return {
      ...change,
      ledgerBuilt: records.length > 0,
      inLockedPeriod: isInLockedPeriod([change.oldValueDate, change.newValueDate], ledgerLock),
    };
  }

  /**
   * Keeps the restatements an upload applied that reach a built or locked ledger, so the charge
   * shows them. The same restatement seen again is kept once.
   */
  public async record(
    changed: ReadonlyArray<Pick<ChangedTransaction, 'id' | 'changedFields'>>,
  ): Promise<void> {
    const assessed = await Promise.all(
      changed.map(async row => ({ row, restatement: await this.assess(row) })),
    );
    const toKeep = assessed.filter(
      ({ restatement }) => restatement && (restatement.ledgerBuilt || restatement.inLockedPeriod),
    );
    if (toKeep.length === 0) return;

    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const restatements = await Promise.all(
      toKeep.map(async ({ row, restatement }) => ({
        ownerId,
        chargeId: (await this.scrapedRowChargesProvider.getChargeIdByScrapedRowIdLoader.load(
          row.id,
        ))!,
        sourceRowId: row.id,
        oldValueDate: restatement!.oldValueDate,
        newValueDate: restatement!.newValueDate,
        ledgerBuilt: restatement!.ledgerBuilt,
        inLockedPeriod: restatement!.inLockedPeriod,
      })),
    );
    await insertBankValueDateRestatements.run({ restatements }, this.db);
  }

  private async batchOpenByChargeIds(chargeIds: readonly string[]) {
    const rows = await getOpenBankValueDateRestatementsByChargeIds.run(
      { chargeIds: [...chargeIds] },
      this.db,
    );
    return filterByKeys(chargeIds, rows, row => row.charge_id);
  }

  /** The restatements still open on a charge, oldest first. */
  public getOpenByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchOpenByChargeIds(chargeIds),
  );

  /** Hides a restatement from its charge. False when there is no open one with this id. */
  public async dismiss(id: string): Promise<boolean> {
    const rows = await dismissBankValueDateRestatement.run({ id }, this.db);
    return rows.length > 0;
  }
}
