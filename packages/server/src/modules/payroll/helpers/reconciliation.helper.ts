type Numeric = string | number | null | undefined;

const num = (value: Numeric): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Differences up to this amount per salary record behind a line (rounding of each record to whole
 * shekels) count as matched: one shekel for a line of one employee or one fund, up to one shekel
 * per employee for a batch transfer or an authority's total.
 */
export const RECONCILIATION_TOLERANCE = 1;

export type ReconciliationKind =
  | 'NET_SALARY'
  | 'PENSION_FUND'
  | 'TRAINING_FUND'
  | 'FUNDS'
  | 'SOCIAL_SECURITY'
  | 'INCOME_TAX'
  | 'UNEXPECTED';

export interface ReconciliationSalaryRow {
  employee_id: string;
  direct_payment_amount: Numeric;
  tax_amount: Numeric;
  social_security_amount_employee: Numeric;
  social_security_amount_employer: Numeric;
  health_payment_amount: Numeric;
  pension_employee_amount: Numeric;
  pension_employer_amount: Numeric;
  compensations_employer_amount: Numeric;
  training_fund_employee_amount: Numeric;
  training_fund_employer_amount: Numeric;
  pension_fund_id: string | null;
  training_fund_id: string | null;
  /** deducted from the net to settle a debt of the employee (an advance repaid); not transferred */
  voluntary_deductions?: Numeric;
  /**
   * paid to the employee with the salary but not salary: the expenses refunded with it. The
   * transfer is the net salary less the voluntary deductions plus this
   */
  net_adjustment?: Numeric;
}

export interface ReconciliationTransaction {
  amount: Numeric;
  business_id: string | null;
  /** a bank fee: not a payment of the payroll, left out */
  is_fee?: boolean | null;
}

export interface ReconciliationLine {
  kind: ReconciliationKind;
  /** the business the money goes to: the employee, a fund or an authority; null when unknown */
  counterpartyId: string | null;
  /** what the salary records say should be paid */
  expected: number;
  /** what the charge's transactions paid to that counterparty (outgoing amounts as positive) */
  paid: number;
  /** paid less expected */
  difference: number;
  matched: boolean;
  /**
   * The month's income tax, not paid in this charge: an employer that reports every two months
   * pays it with the next month's payroll. Counts as matched.
   */
  deferred: boolean;
}

export interface Reconciliation {
  lines: ReconciliationLine[];
  mismatches: ReconciliationLine[];
  balanced: boolean;
}

export interface ReconcileSalaryChargeParams {
  salaryRows: readonly ReconciliationSalaryRow[];
  transactions: readonly ReconciliationTransaction[];
  socialSecurityBusinessId: string | null;
  taxDeductionsBusinessId: string | null;
  /** the business of one transfer that pays the nets of several employees (a salary batch) */
  batchedEmployeesBusinessId?: string | null;
  /** the business of one transfer that pays the deposits of several funds (a funds batch) */
  batchedFundsBusinessId?: string | null;
  /**
   * Income tax of the previous month that its own charge did not pay: an employer that reports
   * every two months pays it with this month's.
   */
  carriedIncomeTax?: number;
}

interface Expected {
  kind: ReconciliationKind;
  counterpartyId: string | null;
  amount: number;
  /** how many salary records add up to it */
  records: number;
}

/**
 * Compares a salary charge's salary records with its transactions: each employee's net with the
 * transfers to them, each fund's deposits with the transfers to it, and the Bituach Leumi and
 * income tax totals with the payments to those authorities.
 *
 * - A salary batch transfer pays the nets of the employees that got no transfer of their own,
 *   and a funds batch the deposits of the funds that got none: each batch is one line.
 * - A net below zero (a month on unpaid leave whose deposits went on) is not transferred, so it has
 *   no line and does not lower the batch.
 * - Income tax may be paid every two months: a charge with no tax payment defers the month's tax
 *   to the next charge, and the charge that pays it expects the previous month's as well.
 * - Bank fees are left out.
 *
 * Authorities paid from another charge show as unpaid here: a mismatch of this charge, not
 * necessarily a missing payment.
 */
export function reconcileSalaryCharge(params: ReconcileSalaryChargeParams): Reconciliation {
  const expected = new Map<string, Expected>();
  const add = (
    kind: ReconciliationKind,
    counterpartyId: string | null,
    amount: number,
    records = 1,
  ) => {
    if (!amount) {
      return;
    }
    const key = `${kind}|${counterpartyId ?? ''}`;
    const entry = expected.get(key) ?? { kind, counterpartyId, amount: 0, records: 0 };
    entry.amount += amount;
    entry.records += records;
    expected.set(key, entry);
  };

  for (const row of params.salaryRows) {
    add(
      'NET_SALARY',
      row.employee_id,
      num(row.direct_payment_amount) -
        num(row.voluntary_deductions ?? 0) +
        num(row.net_adjustment ?? 0),
    );
    add(
      'PENSION_FUND',
      row.pension_fund_id,
      num(row.pension_employee_amount) +
        num(row.pension_employer_amount) +
        num(row.compensations_employer_amount),
    );
    add(
      'TRAINING_FUND',
      row.training_fund_id,
      num(row.training_fund_employee_amount) + num(row.training_fund_employer_amount),
    );
    add(
      'SOCIAL_SECURITY',
      params.socialSecurityBusinessId,
      num(row.social_security_amount_employee) +
        num(row.social_security_amount_employer) +
        num(row.health_payment_amount),
    );
    add('INCOME_TAX', params.taxDeductionsBusinessId, num(row.tax_amount));
  }
  const carried = params.carriedIncomeTax ?? 0;
  if (params.taxDeductionsBusinessId) {
    add('INCOME_TAX', params.taxDeductionsBusinessId, carried, 0);
  }
  // Nobody is transferred a net below zero: the employee owes it, until a later salary deducts it.
  for (const [key, entry] of expected) {
    if (entry.kind === 'NET_SALARY' && entry.amount < 0) {
      expected.delete(key);
    }
  }

  const paidByCounterparty = new Map<string, number>();
  for (const transaction of params.transactions) {
    if (transaction.is_fee) {
      continue;
    }
    const key = transaction.business_id ?? '';
    paidByCounterparty.set(key, (paidByCounterparty.get(key) ?? 0) - num(transaction.amount));
  }

  // Fold the lines a batch transfer pays into one line of the batch.
  const fold = (
    batchId: string | null | undefined,
    kinds: readonly ReconciliationKind[],
    batchKind: ReconciliationKind,
  ) => {
    if (!batchId || !paidByCounterparty.has(batchId)) {
      return;
    }
    const batch: Expected = { kind: batchKind, counterpartyId: batchId, amount: 0, records: 0 };
    for (const [key, entry] of expected) {
      const paidOwn = !!entry.counterpartyId && paidByCounterparty.has(entry.counterpartyId);
      if (kinds.includes(entry.kind) && !paidOwn) {
        batch.amount += entry.amount;
        batch.records += entry.records;
        expected.delete(key);
      }
    }
    expected.set(`${batchKind}|${batchId}`, batch);
  };
  fold(params.batchedEmployeesBusinessId, ['NET_SALARY'], 'NET_SALARY');
  fold(params.batchedFundsBusinessId, ['PENSION_FUND', 'TRAINING_FUND'], 'FUNDS');

  const lines: ReconciliationLine[] = [];
  const usedCounterparties = new Set<string>();
  for (const { kind, counterpartyId, amount, records } of expected.values()) {
    const key = counterpartyId ?? '';
    // A counterparty can be expected under two kinds (a fund that is both pension and training
    // fund); its payments are matched against the first kind only.
    const paid =
      usedCounterparties.has(key) || !counterpartyId ? 0 : (paidByCounterparty.get(key) ?? 0);
    const hasPayment = !!counterpartyId && paidByCounterparty.has(key);
    if (counterpartyId) {
      usedCounterparties.add(key);
    }
    const deferred = kind === 'INCOME_TAX' && !hasPayment && !carried;
    lines.push(line(kind, counterpartyId, amount, paid, Math.max(records, 1), deferred));
  }
  for (const [key, paid] of paidByCounterparty) {
    if (!usedCounterparties.has(key) && round2(paid) !== 0) {
      lines.push(line('UNEXPECTED', key || null, 0, paid, 1, false));
    }
  }

  const mismatches = lines.filter(entry => !entry.matched);
  return { lines, mismatches, balanced: mismatches.length === 0 };
}

function line(
  kind: ReconciliationKind,
  counterpartyId: string | null,
  expected: number,
  paid: number,
  records: number,
  deferred: boolean,
): ReconciliationLine {
  const difference = round2(paid - expected);
  return {
    kind,
    counterpartyId,
    expected: round2(expected),
    paid: round2(paid),
    difference,
    matched: deferred || Math.abs(difference) <= RECONCILIATION_TOLERANCE * records,
    deferred,
  };
}

/**
 * Income tax of a month that its charges did not pay: the tax its salary records withheld less
 * the payments to the tax authority in the charges holding those records. Zero when paid, within
 * rounding, and never negative.
 */
export function unpaidIncomeTax(params: {
  salaryRows: readonly Pick<ReconciliationSalaryRow, 'tax_amount'>[];
  transactions: readonly ReconciliationTransaction[];
  taxDeductionsBusinessId: string | null;
}): number {
  if (!params.taxDeductionsBusinessId) {
    return 0;
  }
  const withheld = params.salaryRows.reduce((sum, row) => sum + num(row.tax_amount), 0);
  const paid = params.transactions
    .filter(
      transaction =>
        !transaction.is_fee && transaction.business_id === params.taxDeductionsBusinessId,
    )
    .reduce((sum, transaction) => sum - num(transaction.amount), 0);
  const unpaid = round2(withheld - paid);
  return unpaid > RECONCILIATION_TOLERANCE * Math.max(params.salaryRows.length, 1) ? unpaid : 0;
}
