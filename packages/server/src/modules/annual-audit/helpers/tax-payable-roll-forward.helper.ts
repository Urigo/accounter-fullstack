import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * The tax payable roll-forward of the annual audit (step 13): how the corporate tax payable moved
 * from the end of the year before to the end of the audited year, read from the ledger of the
 * accounts that make it up (the admin context's tax payable accounts).
 *
 * Every amount is signed as its effect on the payable: a credit to the accounts (tax booked, a
 * refund received) is positive, a debit (an advance paid, withholding credited) is negative. A
 * positive balance is still payable; a negative one is due back from the tax authority.
 *
 * Pure: the resolver loads the records, the charges and the settings, and this decides.
 */

/** The line of the roll-forward a movement is counted in */
export type TaxPayableMovementKind =
  'PRIOR_YEAR_BALANCE' | 'ADVANCES' | 'WITHHOLDING' | 'TAX_FOR_YEAR' | 'OTHER';

export const TAX_PAYABLE_MOVEMENT_KINDS: readonly TaxPayableMovementKind[] = [
  'PRIOR_YEAR_BALANCE',
  'ADVANCES',
  'WITHHOLDING',
  'TAX_FOR_YEAR',
  'OTHER',
];

export type TaxPayableCheckKind =
  | 'TAX_FOR_YEAR_MATCHES'
  | 'OTHER_MOVEMENTS_EXPLAINED'
  | 'NON_DEDUCTIBLE_ADDED_BACK'
  | 'CLOSING_BALANCE_MATCHES_LEDGER';

/** Whether the closing balance is owed to the tax authority, due back from it, or nil */
export type TaxPayableBalanceMeaning = 'PAYABLE' | 'REFUNDABLE' | 'SETTLED';

export interface RollForwardLedgerRecord {
  id: string;
  charge_id: string;
  invoice_date: TimelessDateString;
  description: string | null;
  debit_entity1: string | null;
  debit_local_amount1: string | null;
  debit_entity2: string | null;
  debit_local_amount2: string | null;
  credit_entity1: string | null;
  credit_local_amount1: string | null;
  credit_entity2: string | null;
  credit_local_amount2: string | null;
}

/** What the data says about a charge that moves the tax payable */
export interface RollForwardChargeInfo {
  id: string;
  type: string | null;
  userDescription: string | null;
  /** The years of relevance set on the charge (its spread), as years */
  yearsOfRelevance: number[];
  tagNames: string[];
}

export interface RollForwardEntityInfo {
  sortCode: number | null;
  taxExcluded: boolean;
}

export interface TaxPayableRollForwardInput {
  year: number;
  /** The tax payable accounts; the records of other accounts are only read as counter-accounts */
  accountIds: readonly string[];
  /** Every ledger record that names one of the accounts, up to the end of the year */
  records: readonly RollForwardLedgerRecord[];
  charges: ReadonlyMap<string, RollForwardChargeInfo>;
  entities: ReadonlyMap<string, RollForwardEntityInfo>;
  /** The year's tax-expense charge (generated in step 4), when there is one */
  taxExpensesChargeId: string | null;
  /** Accounts withheld tax is booked to before it is credited against the tax payable */
  withholdingAccountIds: readonly string[];
  /** The business's own bank, card and wallet accounts: a movement against one is a payment */
  internalWalletIds: readonly string[];
  /** The admin context's fines tax category: added back in the tax computation */
  fineTaxCategoryId: string | null;
  /** Sort codes that are lines of the profit and loss report */
  profitLossSortCodes: readonly number[];
  /** The current tax computed in step 13 for the year, or null when it could not be computed */
  computedTax: number | null;
  /** The ledger balance of the accounts at the end of the year, read on its own; credit positive */
  ledgerClosingBalance: number;
  /** The accountant's notes on movements, by charge ID */
  notes: ReadonlyMap<string, string>;
}

export interface TaxPayableExpenseAccount {
  entityId: string;
  /** The expense booked against the tax payable, positive for an expense */
  amount: number;
  addedBack: boolean;
}

export interface TaxPayableMovement {
  chargeId: string;
  kind: TaxPayableMovementKind;
  amount: number;
  /** The latest invoice date of the charge's records in the year */
  date: TimelessDateString;
  description: string | null;
  /** The tax year the data ties the charge to, when it does */
  relatedYear: number | null;
  /** Why the movement is counted in its line */
  reason: string;
  /**
   * Linkage, interest and fines booked to the profit and loss against the tax payable, in this
   * charge. In Israel these are not deductible, so each must be an add-back of the tax computation.
   */
  expenseAccounts: TaxPayableExpenseAccount[];
  note: string | null;
  recordIds: string[];
}

export interface TaxPayableRollForwardLine {
  kind: TaxPayableMovementKind;
  amount: number;
  movements: TaxPayableMovement[];
}

export interface TaxPayableCheck {
  kind: TaxPayableCheckKind;
  passed: boolean;
  message: string;
}

export interface TaxPayableRollForwardResult {
  year: number;
  accountIds: string[];
  openingBalance: number;
  lines: TaxPayableRollForwardLine[];
  closingBalance: number;
  ledgerClosingBalance: number;
  closingBalanceMeaning: TaxPayableBalanceMeaning;
  computedTax: number | null;
  /** Tax for the year as booked less the tax computed; null when the tax could not be computed */
  taxForYearDifference: number | null;
  checks: TaxPayableCheck[];
  /** True when every check passed */
  checksPassed: boolean;
}

/** Differences under this many units of the local currency are rounding */
export const TAX_PAYABLE_TOLERANCE = 1;

const WITHHOLDING_TEXT = /withholding|ניכוי\s*(מס\s*)?במקור/i;
const ADVANCE_TEXT = /advance|מקדמ/i;
const PRIOR_YEAR_TEXT = /assessment|prior[\s-]*year|שומ[הת]|שנים\s*קודמות|שנה\s*קודמת/i;
const YEAR_IN_TEXT = /\b(20\d{2})\b/g;

function toCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Each slot of a record as an entity and its signed amount, credit positive */
function recordSlots(record: RollForwardLedgerRecord): Array<{ entityId: string; amount: number }> {
  const slots: Array<{ entityId: string; amount: number }> = [];
  const push = (entityId: string | null, amount: string | null, sign: 1 | -1) => {
    if (entityId) {
      slots.push({ entityId, amount: sign * Number(amount ?? 0) });
    }
  };
  push(record.credit_entity1, record.credit_local_amount1, 1);
  push(record.credit_entity2, record.credit_local_amount2, 1);
  push(record.debit_entity1, record.debit_local_amount1, -1);
  push(record.debit_entity2, record.debit_local_amount2, -1);
  return slots;
}

/** The years the charge is tied to: its years of relevance, else the years its description names */
export function relatedYearsOfCharge(charge: RollForwardChargeInfo | undefined): number[] {
  if (!charge) {
    return [];
  }
  if (charge.yearsOfRelevance.length > 0) {
    return [...new Set(charge.yearsOfRelevance)].sort();
  }
  const years = new Set<number>();
  for (const match of (charge.userDescription ?? '').matchAll(YEAR_IN_TEXT)) {
    years.add(Number(match[1]));
  }
  return [...years].sort();
}

function chargeText(charge: RollForwardChargeInfo | undefined, records: RollForwardLedgerRecord[]) {
  return [
    charge?.userDescription ?? '',
    ...(charge?.tagNames ?? []),
    ...records.map(record => record.description ?? ''),
  ].join(' ');
}

interface ChargeFacts {
  chargeId: string;
  year: number;
  amount: number;
  counterAccountIds: Set<string>;
  relatedYears: number[];
  text: string;
  isTaxExpensesCharge: boolean;
  withholdingAccountIds: ReadonlySet<string>;
  internalWalletIds: ReadonlySet<string>;
}

/** Decides the line of a charge's movement, from what the data already says about it */
export function classifyTaxPayableMovement(facts: ChargeFacts): {
  kind: TaxPayableMovementKind;
  relatedYear: number | null;
  reason: string;
} {
  const { year, relatedYears } = facts;
  const earlierYears = relatedYears.filter(relatedYear => relatedYear < year);
  const laterYears = relatedYears.filter(relatedYear => relatedYear > year);
  const relatedYear =
    relatedYears.length === 0
      ? null
      : relatedYears.includes(year)
        ? year
        : (earlierYears.at(-1) ?? laterYears[0] ?? null);

  if (facts.isTaxExpensesCharge) {
    return { kind: 'TAX_FOR_YEAR', relatedYear: year, reason: `the ${year} tax-expense charge` };
  }
  if ([...facts.counterAccountIds].some(id => facts.withholdingAccountIds.has(id))) {
    return {
      kind: 'WITHHOLDING',
      relatedYear,
      reason: 'booked against a withholding tax account',
    };
  }
  if (WITHHOLDING_TEXT.test(facts.text)) {
    return {
      kind: 'WITHHOLDING',
      relatedYear,
      reason: 'its description or tags name withholding at source',
    };
  }
  if (relatedYears.length > 0 && earlierYears.length === relatedYears.length) {
    return {
      kind: 'PRIOR_YEAR_BALANCE',
      relatedYear,
      reason: `tied to ${earlierYears.join(', ')} by its year of relevance or description`,
    };
  }
  if (relatedYears.length > 0 && laterYears.length === relatedYears.length) {
    return {
      kind: 'OTHER',
      relatedYear,
      reason: `tied to a later year (${laterYears.join(', ')})`,
    };
  }
  const isPayment = [...facts.counterAccountIds].some(id => facts.internalWalletIds.has(id));
  if (isPayment && facts.amount < 0) {
    if (relatedYears.includes(year)) {
      return { kind: 'ADVANCES', relatedYear, reason: `a payment tied to ${year}` };
    }
    if (ADVANCE_TEXT.test(facts.text)) {
      return {
        kind: 'ADVANCES',
        relatedYear,
        reason: 'a payment whose description or tags name an advance',
      };
    }
    if (PRIOR_YEAR_TEXT.test(facts.text)) {
      return {
        kind: 'PRIOR_YEAR_BALANCE',
        relatedYear,
        reason: 'a payment whose description or tags name an assessment or an earlier year',
      };
    }
    return {
      kind: 'ADVANCES',
      relatedYear,
      reason:
        'a payment in the year with no year of relevance: counted as an advance. Set the year of relevance of a payment of an earlier year',
    };
  }
  if (PRIOR_YEAR_TEXT.test(facts.text)) {
    return {
      kind: 'PRIOR_YEAR_BALANCE',
      relatedYear,
      reason: 'its description or tags name an assessment or an earlier year',
    };
  }
  return {
    kind: 'OTHER',
    relatedYear,
    reason: isPayment
      ? 'money received from the tax authority with no year it relates to'
      : 'not a payment, a withholding credit or the tax-expense charge',
  };
}

function balanceMeaning(balance: number): TaxPayableBalanceMeaning {
  if (Math.abs(balance) < 0.005) {
    return 'SETTLED';
  }
  return balance > 0 ? 'PAYABLE' : 'REFUNDABLE';
}

const LINE_LABELS: Record<TaxPayableMovementKind, string> = {
  PRIOR_YEAR_BALANCE: 'prior-year balance paid',
  ADVANCES: 'advances paid',
  WITHHOLDING: 'withholding credited',
  TAX_FOR_YEAR: 'tax for the year',
  OTHER: 'other movements',
};

export function buildTaxPayableRollForward(
  input: TaxPayableRollForwardInput,
): TaxPayableRollForwardResult {
  const { year } = input;
  const accounts = new Set(input.accountIds);
  const withholdingAccountIds = new Set(input.withholdingAccountIds.filter(Boolean));
  const internalWalletIds = new Set(input.internalWalletIds.filter(Boolean));
  const profitLossSortCodes = new Set(input.profitLossSortCodes);
  const yearStart = `${year}-01-01`;

  let openingBalance = 0;
  const recordsByCharge = new Map<string, RollForwardLedgerRecord[]>();
  for (const record of input.records) {
    if (record.invoice_date > `${year}-12-31`) {
      continue;
    }
    const movement = recordSlots(record)
      .filter(slot => accounts.has(slot.entityId))
      .reduce((sum, slot) => sum + slot.amount, 0);
    if (record.invoice_date < yearStart) {
      openingBalance += movement;
      continue;
    }
    const chargeRecords = recordsByCharge.get(record.charge_id) ?? [];
    chargeRecords.push(record);
    recordsByCharge.set(record.charge_id, chargeRecords);
  }
  openingBalance = toCents(openingBalance);

  const movements: TaxPayableMovement[] = [];
  for (const [chargeId, records] of recordsByCharge) {
    let amount = 0;
    const counterAccountIds = new Set<string>();
    const expenseByEntity = new Map<string, number>();
    for (const record of records) {
      const slots = recordSlots(record);
      const touchesAccounts = slots.some(slot => accounts.has(slot.entityId));
      if (!touchesAccounts) {
        continue;
      }
      for (const slot of slots) {
        if (accounts.has(slot.entityId)) {
          amount += slot.amount;
          continue;
        }
        counterAccountIds.add(slot.entityId);
        const entity = input.entities.get(slot.entityId);
        if (entity?.sortCode != null && profitLossSortCodes.has(entity.sortCode)) {
          // a debit to a profit and loss account is an expense
          expenseByEntity.set(
            slot.entityId,
            (expenseByEntity.get(slot.entityId) ?? 0) - slot.amount,
          );
        }
      }
    }
    amount = toCents(amount);
    const hasExpense = [...expenseByEntity.values()].some(expense => Math.abs(expense) >= 0.005);
    // a charge that nets to nil on the accounts is no movement, unless it books an expense
    // against them (linkage paid together with it), which the add-back check must see
    if (Math.abs(amount) < 0.005 && !hasExpense) {
      continue;
    }

    const charge = input.charges.get(chargeId);
    const { kind, relatedYear, reason } = classifyTaxPayableMovement({
      chargeId,
      year,
      amount,
      counterAccountIds,
      relatedYears: relatedYearsOfCharge(charge),
      text: chargeText(charge, records),
      isTaxExpensesCharge: chargeId === input.taxExpensesChargeId,
      withholdingAccountIds,
      internalWalletIds,
    });

    const expenseAccounts: TaxPayableExpenseAccount[] = [...expenseByEntity]
      .map(([entityId, expense]) => {
        const entity = input.entities.get(entityId);
        return {
          entityId,
          amount: toCents(expense),
          addedBack:
            entityId === input.fineTaxCategoryId ||
            (entity?.sortCode === 990 && entity.taxExcluded),
        };
      })
      .filter(account => Math.abs(account.amount) >= 0.005);

    const note = input.notes.get(chargeId)?.trim() || null;
    movements.push({
      chargeId,
      kind,
      amount,
      date: records
        .map(record => record.invoice_date)
        .sort()
        .at(-1)!,
      description: charge?.userDescription ?? records[0]?.description ?? null,
      relatedYear,
      reason,
      expenseAccounts,
      note,
      recordIds: records.map(record => record.id),
    });
  }
  movements.sort((a, b) => a.date.localeCompare(b.date) || a.chargeId.localeCompare(b.chargeId));

  const lines = TAX_PAYABLE_MOVEMENT_KINDS.map(kind => {
    const lineMovements = movements.filter(movement => movement.kind === kind);
    return {
      kind,
      amount: toCents(lineMovements.reduce((sum, movement) => sum + movement.amount, 0)),
      movements: lineMovements,
    };
  });
  const lineOf = (kind: TaxPayableMovementKind) => lines.find(line => line.kind === kind)!;

  const closingBalance = toCents(
    openingBalance + lines.reduce((sum, line) => sum + line.amount, 0),
  );
  const ledgerClosingBalance = toCents(input.ledgerClosingBalance);
  const taxForYear = lineOf('TAX_FOR_YEAR');
  const taxForYearDifference =
    input.computedTax == null ? null : toCents(taxForYear.amount - input.computedTax);

  const checks: TaxPayableCheck[] = [];

  if (input.computedTax == null) {
    checks.push({
      kind: 'TAX_FOR_YEAR_MATCHES',
      passed: false,
      message: `The ${year} tax could not be computed, so the tax booked cannot be checked against it`,
    });
  } else if (Math.abs(taxForYearDifference!) < TAX_PAYABLE_TOLERANCE) {
    checks.push({
      kind: 'TAX_FOR_YEAR_MATCHES',
      passed: true,
      message: `The tax booked for ${year} matches the tax computed in the tax report`,
    });
  } else {
    checks.push({
      kind: 'TAX_FOR_YEAR_MATCHES',
      passed: false,
      message:
        taxForYear.movements.length === 0
          ? `No ${year} tax-expense charge moves the tax payable accounts: generate it in step 4`
          : `The tax booked for ${year} differs from the tax computed in the tax report by ${taxForYearDifference!.toFixed(2)}`,
    });
  }

  const other = lineOf('OTHER');
  const unexplained = other.movements.filter(movement => !movement.note);
  checks.push({
    kind: 'OTHER_MOVEMENTS_EXPLAINED',
    passed: unexplained.length === 0,
    message:
      other.movements.length === 0
        ? 'Every movement is classified'
        : unexplained.length === 0
          ? `Each of the ${other.movements.length} other movements is explained with a note`
          : `${unexplained.length} of the ${other.movements.length} other movements have no note`,
  });

  const notAddedBack = movements.filter(
    movement =>
      movement.expenseAccounts.some(account => !account.addedBack && account.amount > 0) &&
      !movement.note,
  );
  checks.push({
    kind: 'NON_DEDUCTIBLE_ADDED_BACK',
    passed: notAddedBack.length === 0,
    message:
      notAddedBack.length === 0
        ? 'Linkage, interest and fines on tax are booked to accounts the tax computation adds back'
        : `${notAddedBack.length} movements book an expense against the tax payable to an account the tax computation does not add back (neither the fines tax category nor a tax-excluded account on sort code 990)`,
  });

  const ledgerDifference = toCents(closingBalance - ledgerClosingBalance);
  checks.push({
    kind: 'CLOSING_BALANCE_MATCHES_LEDGER',
    passed: Math.abs(ledgerDifference) < 0.01,
    message:
      Math.abs(ledgerDifference) < 0.01
        ? 'The closing balance equals the ledger balance of the tax payable accounts'
        : `The closing balance differs from the ledger balance of the tax payable accounts by ${ledgerDifference.toFixed(2)}`,
  });

  return {
    year,
    accountIds: [...input.accountIds],
    openingBalance,
    lines,
    closingBalance,
    ledgerClosingBalance,
    closingBalanceMeaning: balanceMeaning(closingBalance),
    computedTax: input.computedTax,
    taxForYearDifference,
    checks,
    checksPassed: checks.every(check => check.passed),
  };
}

/** A line's name in messages, e.g. "advances paid" */
export function taxPayableLineLabel(kind: TaxPayableMovementKind): string {
  return LINE_LABELS[kind];
}
