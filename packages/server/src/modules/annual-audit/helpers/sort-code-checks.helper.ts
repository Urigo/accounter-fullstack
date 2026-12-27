import type { TimelessDateString } from '../../../shared/types/index.js';
import { netAmountsByFinancialEntity } from '../../reports/helpers/shaam6111-computation.helper.js';
import {
  hasReportBalance,
  reportPlacementProblem,
  unplacedReportBalances,
  type ReportPlacementProblem,
} from '../../reports/helpers/shaam6111.helper.js';

export type SortCodeEntityKind = 'BUSINESS' | 'TAX_CATEGORY';
export type SortCodeChecksStatus = 'COMPLETED' | 'PENDING';

/** The amounts and accounts of a ledger record, as `netAmountsByFinancialEntity` reads them */
export type SortCodeLedgerRecord = Parameters<typeof netAmountsByFinancialEntity>[0][number] & {
  charge_id: string | null;
  invoice_date: TimelessDateString;
};

export interface SortCodeAccount {
  id: string;
  name: string;
  type: string | null;
  sort_code: number | null;
}

export interface SortCodeCheckEntity {
  id: string;
  name: string;
  kind: SortCodeEntityKind;
  sortCode: number | null;
  /** debits minus credits of the ledger records of the year */
  yearBalance: number;
  /** debits minus credits of every ledger record up to the end of the year: what form 6111 files */
  closingBalance: number;
  /** whether this account alone keeps the step from being completed */
  blocking: boolean;
}

/** An account with a sort code whose balance form 6111 cannot place */
export interface IrsCodeCheckEntity extends SortCodeCheckEntity {
  /** the IRS code the report resolves for it (its own, or its sort code's default); null for none */
  irsCode: number | null;
  /** why the report cannot place it: no IRS code, or one that is not a 6111 line */
  irsCodeProblem: ReportPlacementProblem;
}

/** A charge with ledger records of the year on the default tax category */
export interface DefaultTaxCategoryCharge {
  chargeId: string;
  /** the earliest invoice date of its records on the default category in the year */
  invoiceDate: TimelessDateString;
  /** debits minus credits of those records on the default category */
  yearBalance: number;
}

export interface DefaultTaxCategoryCheck {
  taxCategoryId: string;
  name: string;
  /** ledger records of the year with the default category on either side */
  ledgerRecordCount: number;
  /** the charges of those records, each once, by date and then id */
  charges: DefaultTaxCategoryCharge[];
  /** debits minus credits of the ledger records of the year */
  yearBalance: number;
  /** debits minus credits of every ledger record up to the end of the year */
  closingBalance: number;
  /** a year or closing balance blocks the step; postings that net to zero only warn */
  blocking: boolean;
}

export interface SortCodeChecks {
  status: SortCodeChecksStatus;
  /** the accounts without a sort code; every one blocks */
  missingSortCode: SortCodeCheckEntity[];
  /** the accounts with a sort code whose balance the report cannot place on a 6111 line */
  missingIrsCode: IrsCodeCheckEntity[];
  /** postings to the admin context's default ("not categorised") category; null when none */
  defaultTaxCategory: DefaultTaxCategoryCheck | null;
}

const byName = (a: SortCodeCheckEntity, b: SortCodeCheckEntity): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/** Debits minus credits, from the report's credit-minus-debit net, without a negative zero */
const debitBalance = (net: number | undefined): number => (net ? -net : 0);

/**
 * The sort code check of the annual audit (step 5a). The accounts checked are those with postings in
 * the audited year, and those whose balance up to year end the 6111 report would leave out
 * (`unplacedReportBalances`, which the report's own mapping warnings use), postings in the year or
 * not.
 *
 * - An account without a sort code blocks the step: the reports cannot place it.
 * - An account with a sort code that the report cannot place (`reportPlacementProblem`: no IRS
 *   code, or one that is not a 6111 line) blocks the step when it has a balance the report would
 *   file: its closing balance (the balance sheet, and retained earnings) or its year balance (the
 *   year's profit and loss). It only warns when both round to zero.
 * - The admin context's default tax category means "not categorised yet", so it is never offered a
 *   sort code. Postings to it are their own check: a year or closing balance blocks, postings that
 *   net to zero warn.
 *
 * Every "has a balance" test runs on the report's own credit − debit nets, with its own rounding
 * (`hasReportBalance`); the debits-minus-credits figures returned are for display.
 */
export function buildSortCodeChecks({
  yearLedgerRecords,
  cumulativeNetByEntity,
  accountsById,
  irsCodeByEntity,
  defaultTaxCategoryId,
}: {
  /** the ledger records of the audited year */
  yearLedgerRecords: readonly SortCodeLedgerRecord[];
  /** credit − debit of every ledger record up to the end of the year, as the 6111 report nets it */
  cumulativeNetByEntity: ReadonlyMap<string, number>;
  accountsById: ReadonlyMap<string, SortCodeAccount>;
  irsCodeByEntity: ReadonlyMap<string, number>;
  defaultTaxCategoryId?: string | null;
}): SortCodeChecks {
  const yearNetByEntity = netAmountsByFinancialEntity(yearLedgerRecords);
  const unplaced = unplacedReportBalances(
    { yearNetByEntity, cumulativeNetByEntity },
    irsCodeByEntity,
  );
  const missingSortCode: SortCodeCheckEntity[] = [];
  const missingIrsCode: IrsCodeCheckEntity[] = [];

  for (const entityId of new Set([...yearNetByEntity.keys(), ...unplaced.keys()])) {
    if (entityId === defaultTaxCategoryId) continue;
    const account = accountsById.get(entityId);
    const entity = {
      id: entityId,
      name: account?.name ?? entityId,
      kind: (account?.type === 'tax_category' ? 'TAX_CATEGORY' : 'BUSINESS') as SortCodeEntityKind,
      sortCode: account?.sort_code ?? null,
      yearBalance: debitBalance(yearNetByEntity.get(entityId)),
      closingBalance: debitBalance(cumulativeNetByEntity.get(entityId)),
    };
    if (entity.sortCode == null) {
      missingSortCode.push({ ...entity, blocking: true });
      continue;
    }
    const irsCode = irsCodeByEntity.get(entityId);
    const irsCodeProblem = reportPlacementProblem(irsCode);
    if (irsCodeProblem) {
      missingIrsCode.push({
        ...entity,
        irsCode: irsCode ?? null,
        irsCodeProblem,
        blocking: unplaced.has(entityId),
      });
    }
  }

  let defaultTaxCategory: DefaultTaxCategoryCheck | null = null;
  const defaultClosingNet = defaultTaxCategoryId
    ? cumulativeNetByEntity.get(defaultTaxCategoryId)
    : undefined;
  if (
    defaultTaxCategoryId &&
    (yearNetByEntity.has(defaultTaxCategoryId) || hasReportBalance(defaultClosingNet ?? 0))
  ) {
    const records = yearLedgerRecords.filter(record =>
      [
        record.debit_entity1,
        record.debit_entity2,
        record.credit_entity1,
        record.credit_entity2,
      ].includes(defaultTaxCategoryId),
    );
    const yearNet = yearNetByEntity.get(defaultTaxCategoryId);
    const recordsByCharge = new Map<string, SortCodeLedgerRecord[]>();
    for (const record of records) {
      if (!record.charge_id) continue;
      recordsByCharge.set(record.charge_id, [
        ...(recordsByCharge.get(record.charge_id) ?? []),
        record,
      ]);
    }
    const charges = [...recordsByCharge].map(([chargeId, chargeRecords]) => ({
      chargeId,
      invoiceDate: chargeRecords.map(record => record.invoice_date).sort()[0],
      yearBalance: debitBalance(
        netAmountsByFinancialEntity(chargeRecords).get(defaultTaxCategoryId),
      ),
    }));
    charges.sort(
      (a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.chargeId.localeCompare(b.chargeId),
    );
    defaultTaxCategory = {
      taxCategoryId: defaultTaxCategoryId,
      name: accountsById.get(defaultTaxCategoryId)?.name ?? defaultTaxCategoryId,
      ledgerRecordCount: records.length,
      charges,
      yearBalance: debitBalance(yearNet),
      closingBalance: debitBalance(defaultClosingNet),
      blocking: hasReportBalance(yearNet ?? 0) || hasReportBalance(defaultClosingNet ?? 0),
    };
  }

  missingSortCode.sort(byName);
  missingIrsCode.sort(byName);
  const blocked =
    missingSortCode.length > 0 ||
    missingIrsCode.some(entity => entity.blocking) ||
    !!defaultTaxCategory?.blocking;

  return {
    status: blocked ? 'PENDING' : 'COMPLETED',
    missingSortCode,
    missingIrsCode,
    defaultTaxCategory,
  };
}
