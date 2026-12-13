type Numeric = string | number | null | undefined;

const num = (value: Numeric): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Differences up to this amount (rounding of bank transfers) count as matched. */
export const RECONCILIATION_TOLERANCE = 1;

export type ReconciliationKind =
  'NET_SALARY' | 'PENSION_FUND' | 'TRAINING_FUND' | 'SOCIAL_SECURITY' | 'INCOME_TAX' | 'UNEXPECTED';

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
}

export interface ReconciliationTransaction {
  amount: Numeric;
  business_id: string | null;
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
}

export interface Reconciliation {
  lines: ReconciliationLine[];
  mismatches: ReconciliationLine[];
  balanced: boolean;
}

/**
 * Compares a salary charge's salary records with its transactions: each employee's net with the
 * transfers to them, each fund's deposits with the transfers to it, and the Bituach Leumi and
 * income tax totals with the payments to those authorities.
 *
 * Authorities are often paid from a separate charge; their lines then show as unpaid here, which
 * is a mismatch of this charge, not necessarily a missing payment.
 */
export function reconcileSalaryCharge(params: {
  salaryRows: readonly ReconciliationSalaryRow[];
  transactions: readonly ReconciliationTransaction[];
  socialSecurityBusinessId: string | null;
  taxDeductionsBusinessId: string | null;
}): Reconciliation {
  const expected = new Map<
    string,
    { kind: ReconciliationKind; counterpartyId: string | null; amount: number }
  >();
  const add = (kind: ReconciliationKind, counterpartyId: string | null, amount: number) => {
    if (!amount) {
      return;
    }
    const key = `${kind}|${counterpartyId ?? ''}`;
    const entry = expected.get(key) ?? { kind, counterpartyId, amount: 0 };
    entry.amount += amount;
    expected.set(key, entry);
  };

  for (const row of params.salaryRows) {
    add('NET_SALARY', row.employee_id, num(row.direct_payment_amount));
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

  const paidByCounterparty = new Map<string, number>();
  for (const transaction of params.transactions) {
    const key = transaction.business_id ?? '';
    paidByCounterparty.set(key, (paidByCounterparty.get(key) ?? 0) - num(transaction.amount));
  }

  const lines: ReconciliationLine[] = [];
  const usedCounterparties = new Set<string>();
  for (const { kind, counterpartyId, amount } of expected.values()) {
    const key = counterpartyId ?? '';
    // A counterparty can be expected under two kinds (a fund that is both pension and training
    // fund); its payments are matched against the first kind only.
    const paid =
      usedCounterparties.has(key) || !counterpartyId ? 0 : (paidByCounterparty.get(key) ?? 0);
    if (counterpartyId) {
      usedCounterparties.add(key);
    }
    lines.push(line(kind, counterpartyId, amount, paid));
  }
  for (const [key, paid] of paidByCounterparty) {
    if (!usedCounterparties.has(key) && round2(paid) !== 0) {
      lines.push(line('UNEXPECTED', key || null, 0, paid));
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
): ReconciliationLine {
  const difference = round2(paid - expected);
  return {
    kind,
    counterpartyId,
    expected: round2(expected),
    paid: round2(paid),
    difference,
    matched: Math.abs(difference) <= RECONCILIATION_TOLERANCE,
  };
}
