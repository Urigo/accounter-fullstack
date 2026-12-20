import { netAmountsByFinancialEntity } from '../../reports/helpers/shaam6111-computation.helper.js';
import { hasReportBalance } from '../../reports/helpers/shaam6111.helper.js';

export type SortCodeEntityKind = 'BUSINESS' | 'TAX_CATEGORY';
export type SortCodeChecksStatus = 'COMPLETED' | 'PENDING';

/** The amounts and accounts of a ledger record, as `netAmountsByFinancialEntity` reads them */
export type SortCodeLedgerRecord = Parameters<typeof netAmountsByFinancialEntity>[0][number] & {
  charge_id: string | null;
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
  /** whether this account alone keeps the step from being completed */
  blocking: boolean;
}

export interface DefaultTaxCategoryCheck {
  taxCategoryId: string;
  name: string;
  /** ledger records of the year with the default category on either side */
  ledgerRecordCount: number;
  /** the charges of those records, each once, in ledger order */
  chargeIds: string[];
  /** debits minus credits of the ledger records of the year */
  yearBalance: number;
  /** a balance blocks the step; postings that net to zero only warn */
  blocking: boolean;
}

export interface SortCodeChecks {
  status: SortCodeChecksStatus;
  /** the accounts without a sort code; every one blocks */
  missingSortCode: SortCodeCheckEntity[];
  /** the accounts with a sort code that the report resolves no IRS code for */
  missingIrsCode: SortCodeCheckEntity[];
  /** postings to the admin context's default ("not categorised") category; null when none */
  defaultTaxCategory: DefaultTaxCategoryCheck | null;
}

const byName = (a: SortCodeCheckEntity, b: SortCodeCheckEntity): number =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);

/** Debits minus credits, from the report's credit-minus-debit net, without a negative zero */
const debitBalance = (net: number | undefined): number => (net ? -net : 0);

/**
 * The sort code check of the annual audit (step 5a), over the ledger records of the audited year.
 *
 * - An account without a sort code blocks the step: the reports cannot place it.
 * - An account with a sort code whose IRS code the 6111 report cannot resolve (`irsCodeByEntity`,
 *   from `resolveReportIrsCodes`) blocks the step when it has a year balance the report would file,
 *   and only warns when it has none.
 * - The admin context's default tax category means "not categorised yet", so it is never offered a
 *   sort code. Postings to it are their own check: a year balance blocks, a zero balance warns.
 */
export function buildSortCodeChecks({
  ledgerRecords,
  accountsById,
  irsCodeByEntity,
  defaultTaxCategoryId,
}: {
  ledgerRecords: readonly SortCodeLedgerRecord[];
  accountsById: ReadonlyMap<string, SortCodeAccount>;
  irsCodeByEntity: ReadonlyMap<string, number>;
  defaultTaxCategoryId?: string | null;
}): SortCodeChecks {
  const netByEntity = netAmountsByFinancialEntity(ledgerRecords);
  const missingSortCode: SortCodeCheckEntity[] = [];
  const missingIrsCode: SortCodeCheckEntity[] = [];

  for (const [entityId, net] of netByEntity) {
    if (entityId === defaultTaxCategoryId) continue;
    const account = accountsById.get(entityId);
    const yearBalance = debitBalance(net);
    const entity = {
      id: entityId,
      name: account?.name ?? entityId,
      kind: (account?.type === 'tax_category' ? 'TAX_CATEGORY' : 'BUSINESS') as SortCodeEntityKind,
      sortCode: account?.sort_code ?? null,
      yearBalance,
    };
    if (entity.sortCode == null) {
      missingSortCode.push({ ...entity, blocking: true });
    } else if (!irsCodeByEntity.has(entityId)) {
      missingIrsCode.push({ ...entity, blocking: hasReportBalance(yearBalance) });
    }
  }

  let defaultTaxCategory: DefaultTaxCategoryCheck | null = null;
  if (defaultTaxCategoryId && netByEntity.has(defaultTaxCategoryId)) {
    const records = ledgerRecords.filter(record =>
      [
        record.debit_entity1,
        record.debit_entity2,
        record.credit_entity1,
        record.credit_entity2,
      ].includes(defaultTaxCategoryId),
    );
    const yearBalance = debitBalance(netByEntity.get(defaultTaxCategoryId));
    defaultTaxCategory = {
      taxCategoryId: defaultTaxCategoryId,
      name: accountsById.get(defaultTaxCategoryId)?.name ?? defaultTaxCategoryId,
      ledgerRecordCount: records.length,
      chargeIds: [
        ...new Set(records.map(record => record.charge_id).filter((id): id is string => !!id)),
      ],
      yearBalance,
      blocking: hasReportBalance(yearBalance),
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
