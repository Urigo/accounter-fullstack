import type { TimelessDateString } from '../../../shared/types/index.js';

/**
 * The tax payable roll-forward of the annual audit (step 13): how the corporate tax payable moved
 * from the end of the year before to the end of the audited year, read from the ledger of the
 * accounts that make it up: every account on the tax authority's sort code (the balance-sheet
 * line), or the admin context's list when one is set.
 *
 * Every amount is signed as its effect on the payable: a credit to the accounts (tax booked, a
 * refund received) is positive, a debit (an advance paid, withholding credited) is negative. A
 * positive balance is still payable; a negative one is due back from the tax authority.
 *
 * Pure: the resolver loads the records, the charges and the settings, and this decides.
 */

/** The line of the roll-forward a movement is counted in */
export type TaxPayableMovementKind =
  | 'PRIOR_YEAR_BALANCE'
  | 'ADVANCES'
  | 'WITHHOLDING'
  | 'FOREIGN_WITHHOLDING'
  | 'TAX_FOR_YEAR'
  | 'OTHER';

export const TAX_PAYABLE_MOVEMENT_KINDS: readonly TaxPayableMovementKind[] = [
  'PRIOR_YEAR_BALANCE',
  'ADVANCES',
  'WITHHOLDING',
  'FOREIGN_WITHHOLDING',
  'TAX_FOR_YEAR',
  'OTHER',
];

export type TaxPayableCheckKind =
  | 'TAX_FOR_YEAR_MATCHES'
  | 'OTHER_MOVEMENTS_EXPLAINED'
  | 'NON_DEDUCTIBLE_ADDED_BACK'
  | 'REFUND_LINKAGE_EXCLUDED'
  | 'FOREIGN_TAX_CREDIT'
  | 'ADVANCE_PERIODS_CONFIRMED'
  | 'CLOSING_BALANCE_MATCHES_LEDGER';

/** Where the tax payable accounts come from */
export type TaxPayableAccountsSource = 'SORT_CODE' | 'ADMIN_CONTEXT';

/** An account of the balance-sheet line, with its ledger balance at the end of the year */
export interface TaxPayableLineAccount {
  entityId: string;
  name: string;
  /** Credit positive */
  balance: number;
}

/** The month an advance pays for */
export interface TaxPayableAdvancePeriod {
  year: number;
  month: number;
  /** True when read off the payment date, not named in the description nor set by the user */
  deduced: boolean;
  /**
   * True for a January payment that names no month: it is proposed as the advance for the
   * December before, which the user confirms (or sets to January), since late December advances
   * are paid in January too
   */
  needsConfirmation: boolean;
}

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
  accountsSource: TaxPayableAccountsSource;
  /** The tax authority's sort code: the balance-sheet line the closing balance must equal */
  sortCode: number | null;
  /**
   * The accounts of that balance-sheet line, other authorities (VAT, social security, withholding
   * on salaries and dividends) left out, with their ledger balances at the end of the year. Without
   * a sort code: the tax payable accounts themselves.
   */
  lineAccounts: readonly TaxPayableLineAccount[];
  /**
   * Every ledger record that names one of the accounts, up to the end of February of the year
   * after: the payment in January of the advance for December belongs to the year's advances
   */
  records: readonly RollForwardLedgerRecord[];
  charges: ReadonlyMap<string, RollForwardChargeInfo>;
  entities: ReadonlyMap<string, RollForwardEntityInfo>;
  /** The year's tax-expense charge (generated in step 4), when there is one */
  taxExpensesChargeId: string | null;
  /**
   * Accounts Israeli tax withheld at source is booked to before it is credited against the tax
   * payable (bank deposit interest, local dividends and bonds)
   */
  withholdingAccountIds: readonly string[];
  /** Accounts foreign tax withheld abroad is booked to: a foreign tax credit, not an Israeli advance */
  foreignWithholdingAccountIds: readonly string[];
  /** The months the user set or confirmed for advance payments, by charge ID */
  advancePeriods: ReadonlyMap<string, { year: number; month: number }>;
  /** The business's own bank, card and wallet accounts: a movement against one is a payment */
  internalWalletIds: readonly string[];
  /** The admin context's fines tax category: added back in the tax computation */
  fineTaxCategoryId: string | null;
  /** Sort codes that are lines of the profit and loss report */
  profitLossSortCodes: readonly number[];
  /** The current tax computed in step 13 for the year, or null when it could not be computed */
  computedTax: number | null;
  /** The accountant's notes on movements, by charge ID */
  notes: ReadonlyMap<string, string>;
}

export interface TaxPayableExpenseAccount {
  entityId: string;
  /** Booked to the profit and loss against the tax payable: positive for an expense, negative for income */
  amount: number;
  /**
   * Whether the tax computation treats it as it must: an expense (linkage, interest, fines paid)
   * is added back when on the fines tax category or a tax-excluded account on sort code 990, and
   * income (linkage and interest on a refund) is left out of taxable income when on a tax-excluded
   * account on sort code 990
   */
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
  /** For an advance, the month it pays for */
  advancePeriod: TaxPayableAdvancePeriod | null;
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
  accountsSource: TaxPayableAccountsSource;
  sortCode: number | null;
  /** Accounts of the balance-sheet line with a balance that are not tax payable accounts */
  missingAccountIds: string[];
  /** Tax payable accounts outside the balance-sheet line */
  outsideLineAccountIds: string[];
  openingBalance: number;
  lines: TaxPayableRollForwardLine[];
  closingBalance: number;
  /** The ledger balance of the balance-sheet line at the end of the year; credit positive */
  ledgerClosingBalance: number;
  /**
   * The advances paid for the year's months, as form 1214 reports them: those paid in the year for
   * February to December and the one paid in January of the year after for December. `amount` is
   * what was paid, positive.
   */
  advancesForYear: { amount: number; movements: TaxPayableMovement[] };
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
/** A month and year such as 12/2024, 12-2024 or 12.2024, and not the tail of a full date */
const PERIOD_IN_TEXT = /(?<![\d/.-])(0?[1-9]|1[0-2])\s*[/.-]\s*(20\d{2})(?!\d)/;

/**
 * The last day of a month on which a payment still counts as the advance for the month before.
 * Advances are due on the 15th of the following month, a little later when paid online.
 */
export const ADVANCE_LATEST_DAY_FOR_PREVIOUS_MONTH = 23;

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

function yearsInText(text: string | null | undefined): number[] {
  const years = new Set<number>();
  for (const match of (text ?? '').matchAll(YEAR_IN_TEXT)) {
    years.add(Number(match[1]));
  }
  return [...years].sort();
}

/**
 * The years the charge is tied to: its years of relevance, else the years its description names,
 * else the years its ledger records' descriptions name
 */
export function relatedYearsOfCharge(
  charge: RollForwardChargeInfo | undefined,
  records: readonly RollForwardLedgerRecord[] = [],
): number[] {
  if (charge && charge.yearsOfRelevance.length > 0) {
    return [...new Set(charge.yearsOfRelevance)].sort();
  }
  const fromDescription = yearsInText(charge?.userDescription);
  if (fromDescription.length > 0) {
    return fromDescription;
  }
  return yearsInText(records.map(record => record.description ?? '').join(' '));
}

/** The month a text names as MM/YYYY, if any */
export function periodInText(text: string): { year: number; month: number } | null {
  const match = text.match(PERIOD_IN_TEXT);
  return match ? { year: Number(match[2]), month: Number(match[1]) } : null;
}

/**
 * The month an advance paid on `date` is for, when nothing names it: a payment early in a month
 * (up to {@link ADVANCE_LATEST_DAY_FOR_PREVIOUS_MONTH}) pays the month before, a later one its own
 */
export function deducedAdvancePeriod(date: TimelessDateString): TaxPayableAdvancePeriod {
  const [year, month, day] = date.split('-').map(Number);
  if (month === 1) {
    // the December advance, or a January one paid early: proposed as December, for the user
    return { year: year - 1, month: 12, deduced: true, needsConfirmation: true };
  }
  if (day > ADVANCE_LATEST_DAY_FOR_PREVIOUS_MONTH) {
    return { year, month, deduced: true, needsConfirmation: false };
  }
  return { year, month: month - 1, deduced: true, needsConfirmation: false };
}

function formatPeriod(period: { year: number; month: number }) {
  return `${String(period.month).padStart(2, '0')}/${period.year}`;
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
  /** The latest invoice date of the charge's records */
  date: TimelessDateString;
  /** The tax payable accounts the charge moves */
  payableAccountIds: Set<string>;
  /** The month the user set or confirmed for this payment */
  confirmedPeriod?: { year: number; month: number } | null;
  foreignWithholdingAccountIds: ReadonlySet<string>;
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
  advancePeriod: TaxPayableAdvancePeriod | null;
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

  const isPayment = [...facts.counterAccountIds].some(id => facts.internalWalletIds.has(id));
  const namedPeriod = periodInText(facts.text);
  const advance = (reason: string, period: TaxPayableAdvancePeriod | null) => ({
    kind: 'ADVANCES' as const,
    relatedYear: period?.year ?? relatedYear,
    reason: period ? `${reason}, for ${formatPeriod(period)}` : reason,
    advancePeriod: period,
  });
  /** The deduced period, unless the years of relevance say otherwise */
  const deducedPeriod = () => {
    const period = deducedAdvancePeriod(facts.date);
    return relatedYears.length === 0 || relatedYears.includes(period.year) ? period : null;
  };

  if (facts.isTaxExpensesCharge) {
    return {
      kind: 'TAX_FOR_YEAR',
      relatedYear: year,
      reason: `the ${year} tax-expense charge`,
      advancePeriod: null,
    };
  }
  // tax withheld abroad or at source, booked to a withholding account that is itself part of the
  // tax payable line, or credited against the tax payable from one
  const onAccount = (ids: ReadonlySet<string>) =>
    [...facts.payableAccountIds].some(id => ids.has(id));
  const againstAccount = (ids: ReadonlySet<string>) =>
    [...facts.counterAccountIds].some(id => ids.has(id));
  if (
    onAccount(facts.foreignWithholdingAccountIds) ||
    againstAccount(facts.foreignWithholdingAccountIds)
  ) {
    return {
      kind: 'FOREIGN_WITHHOLDING',
      relatedYear,
      reason: onAccount(facts.foreignWithholdingAccountIds)
        ? 'tax withheld abroad, booked to a foreign withholding account'
        : 'credited against a foreign withholding account',
      advancePeriod: null,
    };
  }
  if (onAccount(facts.withholdingAccountIds) || againstAccount(facts.withholdingAccountIds)) {
    return {
      kind: 'WITHHOLDING',
      relatedYear,
      reason: onAccount(facts.withholdingAccountIds)
        ? 'tax withheld at source, booked to a withholding account'
        : 'credited against a withholding tax account',
      advancePeriod: null,
    };
  }
  if (WITHHOLDING_TEXT.test(facts.text)) {
    return {
      kind: 'WITHHOLDING',
      relatedYear,
      reason: 'its description or tags name withholding at source',
      advancePeriod: null,
    };
  }
  // an advance names itself, or the month it pays for: this comes before the year of relevance,
  // since the January payment of the December advance is tied to the year before and still an
  // advance
  if (isPayment && facts.amount < 0 && facts.confirmedPeriod) {
    return advance('a payment whose month was set in this step', {
      ...facts.confirmedPeriod,
      deduced: false,
      needsConfirmation: false,
    });
  }
  if (isPayment && facts.amount < 0 && (ADVANCE_TEXT.test(facts.text) || namedPeriod)) {
    if (namedPeriod) {
      return advance('a payment whose description names the month it pays', {
        ...namedPeriod,
        deduced: false,
        needsConfirmation: false,
      });
    }
    return advance('a payment whose description or tags name an advance', deducedPeriod());
  }
  if (relatedYears.length > 0 && earlierYears.length === relatedYears.length) {
    return {
      kind: 'PRIOR_YEAR_BALANCE',
      relatedYear,
      reason: `tied to ${earlierYears.join(', ')} by its year of relevance or description`,
      advancePeriod: null,
    };
  }
  if (relatedYears.length > 0 && laterYears.length === relatedYears.length) {
    return {
      kind: 'OTHER',
      relatedYear,
      reason: `tied to a later year (${laterYears.join(', ')})`,
      advancePeriod: null,
    };
  }
  if (isPayment && facts.amount < 0) {
    if (PRIOR_YEAR_TEXT.test(facts.text)) {
      return {
        kind: 'PRIOR_YEAR_BALANCE',
        relatedYear,
        reason: 'a payment whose description or tags name an assessment or an earlier year',
        advancePeriod: null,
      };
    }
    if (relatedYears.includes(year)) {
      return advance(`a payment tied to ${year}`, deducedPeriod());
    }
    return advance(
      'a payment with no year of relevance: counted as an advance, for the month its date implies. Set the year of relevance of a payment of an earlier year',
      deducedPeriod(),
    );
  }
  if (PRIOR_YEAR_TEXT.test(facts.text)) {
    return {
      kind: 'PRIOR_YEAR_BALANCE',
      relatedYear,
      reason: 'its description or tags name an assessment or an earlier year',
      advancePeriod: null,
    };
  }
  return {
    kind: 'OTHER',
    relatedYear,
    reason: isPayment
      ? 'money received from the tax authority with no year it relates to'
      : 'not a payment, a withholding credit or the tax-expense charge',
    advancePeriod: null,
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
  FOREIGN_WITHHOLDING: 'foreign tax withheld',
  TAX_FOR_YEAR: 'tax for the year',
  OTHER: 'other movements',
};

/** The movements of a set of charges on the accounts, classified as of `year` */
function buildMovements(
  input: TaxPayableRollForwardInput,
  recordsByCharge: ReadonlyMap<string, RollForwardLedgerRecord[]>,
  year: number,
): TaxPayableMovement[] {
  const accounts = new Set(input.accountIds);
  const withholdingAccountIds = new Set(input.withholdingAccountIds.filter(Boolean));
  const foreignWithholdingAccountIds = new Set(input.foreignWithholdingAccountIds.filter(Boolean));
  const internalWalletIds = new Set(input.internalWalletIds.filter(Boolean));
  const profitLossSortCodes = new Set(input.profitLossSortCodes);
  const isWithholdingAccount = (id: string) =>
    withholdingAccountIds.has(id) || foreignWithholdingAccountIds.has(id);

  const movements: TaxPayableMovement[] = [];
  for (const [chargeId, records] of recordsByCharge) {
    let amount = 0;
    const counterAccountIds = new Set<string>();
    const payableAccountIds = new Set<string>();
    const profitLossByEntity = new Map<string, number>();
    for (const record of records) {
      const slots = recordSlots(record);
      const payableSlots = slots.filter(slot => accounts.has(slot.entityId));
      if (payableSlots.length === 0) {
        continue;
      }
      // income or expense against a withholding account is the income the tax was withheld from
      // (a dividend, interest), not linkage or interest on tax
      const onTaxAuthoritySide = payableSlots.some(slot => !isWithholdingAccount(slot.entityId));
      for (const slot of slots) {
        if (accounts.has(slot.entityId)) {
          amount += slot.amount;
          payableAccountIds.add(slot.entityId);
          continue;
        }
        counterAccountIds.add(slot.entityId);
        const entity = input.entities.get(slot.entityId);
        if (
          onTaxAuthoritySide &&
          entity?.sortCode != null &&
          profitLossSortCodes.has(entity.sortCode)
        ) {
          // a debit to a profit and loss account is an expense, a credit is income
          profitLossByEntity.set(
            slot.entityId,
            (profitLossByEntity.get(slot.entityId) ?? 0) - slot.amount,
          );
        }
      }
    }
    amount = toCents(amount);
    const hasProfitLoss = [...profitLossByEntity.values()].some(value => Math.abs(value) >= 0.005);
    // a charge that nets to nil on the accounts is no movement, unless it books linkage or
    // interest against them (paid or refunded together with the balance), which a check must see
    if (Math.abs(amount) < 0.005 && !hasProfitLoss) {
      continue;
    }

    const charge = input.charges.get(chargeId);
    const date = records
      .map(record => record.invoice_date)
      .sort()
      .at(-1)!;
    const { kind, relatedYear, reason, advancePeriod } = classifyTaxPayableMovement({
      chargeId,
      year,
      amount,
      date,
      counterAccountIds,
      payableAccountIds,
      confirmedPeriod: input.advancePeriods.get(chargeId) ?? null,
      foreignWithholdingAccountIds,
      relatedYears: relatedYearsOfCharge(charge, records),
      text: chargeText(charge, records),
      isTaxExpensesCharge: chargeId === input.taxExpensesChargeId,
      withholdingAccountIds,
      internalWalletIds,
    });

    const expenseAccounts: TaxPayableExpenseAccount[] = [...profitLossByEntity]
      .map(([entityId, value]) => {
        const entity = input.entities.get(entityId);
        const nontaxableLinkage = entity?.sortCode === 990 && entity.taxExcluded;
        return {
          entityId,
          amount: toCents(value),
          addedBack:
            value > 0
              ? entityId === input.fineTaxCategoryId || nontaxableLinkage
              : nontaxableLinkage,
        };
      })
      .filter(account => Math.abs(account.amount) >= 0.005);

    movements.push({
      chargeId,
      kind,
      amount,
      date,
      description: charge?.userDescription ?? records[0]?.description ?? null,
      relatedYear,
      reason,
      advancePeriod,
      expenseAccounts,
      note: input.notes.get(chargeId)?.trim() || null,
      recordIds: records.map(record => record.id),
    });
  }
  return movements.sort(
    (a, b) => a.date.localeCompare(b.date) || a.chargeId.localeCompare(b.chargeId),
  );
}

export function buildTaxPayableRollForward(
  input: TaxPayableRollForwardInput,
): TaxPayableRollForwardResult {
  const { year } = input;
  const accounts = new Set(input.accountIds);
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;

  let openingBalance = 0;
  const recordsByCharge = new Map<string, RollForwardLedgerRecord[]>();
  const nextYearRecordsByCharge = new Map<string, RollForwardLedgerRecord[]>();
  for (const record of input.records) {
    if (record.invoice_date < yearStart) {
      openingBalance += recordSlots(record)
        .filter(slot => accounts.has(slot.entityId))
        .reduce((sum, slot) => sum + slot.amount, 0);
      continue;
    }
    const byCharge = record.invoice_date > yearEnd ? nextYearRecordsByCharge : recordsByCharge;
    const chargeRecords = byCharge.get(record.charge_id) ?? [];
    chargeRecords.push(record);
    byCharge.set(record.charge_id, chargeRecords);
  }
  openingBalance = toCents(openingBalance);

  const movements = buildMovements(input, recordsByCharge, year);

  const lines = TAX_PAYABLE_MOVEMENT_KINDS.map(kind => {
    const lineMovements = movements.filter(movement => movement.kind === kind);
    return {
      kind,
      amount: toCents(lineMovements.reduce((sum, movement) => sum + movement.amount, 0)),
      movements: lineMovements,
    };
  });
  const lineOf = (kind: TaxPayableMovementKind) => lines.find(line => line.kind === kind)!;

  // the advances for the year's months: paid in the year, and in the start of the year after
  const advancesForYearMovements = [
    ...movements,
    ...buildMovements(input, nextYearRecordsByCharge, year + 1),
  ].filter(movement => movement.kind === 'ADVANCES' && movement.advancePeriod?.year === year);
  const advancesForYear = {
    amount: toCents(-advancesForYearMovements.reduce((sum, movement) => sum + movement.amount, 0)),
    movements: advancesForYearMovements,
  };

  const closingBalance = toCents(
    openingBalance + lines.reduce((sum, line) => sum + line.amount, 0),
  );
  const ledgerClosingBalance = toCents(
    input.lineAccounts.reduce((sum, account) => sum + account.balance, 0),
  );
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

  const flagged = (wrong: (account: TaxPayableExpenseAccount) => boolean) =>
    movements.filter(movement => movement.expenseAccounts.some(wrong) && !movement.note);
  const notAddedBack = flagged(account => account.amount > 0 && !account.addedBack);
  checks.push({
    kind: 'NON_DEDUCTIBLE_ADDED_BACK',
    passed: notAddedBack.length === 0,
    message:
      notAddedBack.length === 0
        ? 'Linkage, interest and fines paid on tax are booked to accounts the tax computation adds back'
        : `${notAddedBack.length} movements book an expense against the tax payable to an account the tax computation does not add back (neither the fines tax category nor a tax-excluded account on sort code 990)`,
  });
  const refundIncomeTaxed = flagged(account => account.amount < 0 && !account.addedBack);
  checks.push({
    kind: 'REFUND_LINKAGE_EXCLUDED',
    passed: refundIncomeTaxed.length === 0,
    message:
      refundIncomeTaxed.length === 0
        ? 'Linkage and interest received on tax refunds are booked to accounts left out of taxable income'
        : `${refundIncomeTaxed.length} movements book income against the tax payable to an account the tax computation does not leave out of taxable income (a tax-excluded account on sort code 990)`,
  });

  // foreign tax withheld is a credit against the Israeli tax, which the tax computation does not
  // give yet (#5877): an open balance needs the accountant's note
  const foreignIds = new Set(input.foreignWithholdingAccountIds);
  const openForeignWithholding = toCents(
    input.lineAccounts
      .filter(account => foreignIds.has(account.entityId) && accounts.has(account.entityId))
      .reduce((sum, account) => sum + account.balance, 0),
  );
  const foreignMovements = lineOf('FOREIGN_WITHHOLDING').movements;
  const foreignNoted =
    foreignMovements.length > 0 && foreignMovements.every(movement => !!movement.note);
  checks.push({
    kind: 'FOREIGN_TAX_CREDIT',
    passed: Math.abs(openForeignWithholding) < 0.01 || foreignNoted,
    message:
      Math.abs(openForeignWithholding) < 0.01
        ? 'No foreign tax withheld is left open at the end of the year'
        : foreignNoted
          ? `Foreign tax withheld of ${(-openForeignWithholding).toFixed(2)} is open at the end of the year, and each foreign withholding movement is explained with a note`
          : `Foreign tax withheld of ${(-openForeignWithholding).toFixed(2)} is open at the end of the year. The tax computation gives no foreign tax credit: note on each foreign withholding movement how it is credited, or override the step with a note`,
  });

  const unconfirmed = [
    ...new Map(
      [...movements, ...advancesForYearMovements]
        .filter(movement => movement.advancePeriod?.needsConfirmation)
        .map(movement => [movement.chargeId, movement]),
    ).values(),
  ];
  checks.push({
    kind: 'ADVANCE_PERIODS_CONFIRMED',
    passed: unconfirmed.length === 0,
    message:
      unconfirmed.length === 0
        ? 'Every advance has the month it pays'
        : `${unconfirmed.length} January payments name no month: confirm each is the advance for December, or set it to January`,
  });

  const lineAccountIds = new Set(input.lineAccounts.map(account => account.entityId));
  const missing = input.lineAccounts.filter(
    account => !accounts.has(account.entityId) && Math.abs(account.balance) >= 0.01,
  );
  const outsideLineAccountIds =
    input.sortCode == null ? [] : input.accountIds.filter(id => !lineAccountIds.has(id));
  const ledgerDifference = toCents(closingBalance - ledgerClosingBalance);
  const line = input.sortCode == null ? 'the tax payable accounts' : `sort code ${input.sortCode}`;
  const problems = [
    Math.abs(ledgerDifference) >= 0.01
      ? `The closing balance differs from the ledger balance of ${line} by ${ledgerDifference.toFixed(2)}`
      : null,
    missing.length > 0
      ? `on ${line} with a balance but not counted as tax payable: ${missing
          .map(account => `${account.name} (${account.balance.toFixed(2)})`)
          .join(', ')}`
      : null,
    outsideLineAccountIds.length > 0
      ? `${outsideLineAccountIds.length} tax payable accounts are not on ${line}`
      : null,
  ].filter(Boolean);
  checks.push({
    kind: 'CLOSING_BALANCE_MATCHES_LEDGER',
    passed: problems.length === 0,
    message:
      problems.length === 0
        ? `The closing balance equals the ledger balance of ${line}${input.sortCode == null ? '' : ', the balance-sheet line'}`
        : problems.join('; '),
  });

  return {
    year,
    accountIds: [...input.accountIds],
    accountsSource: input.accountsSource,
    sortCode: input.sortCode,
    missingAccountIds: missing.map(account => account.entityId),
    outsideLineAccountIds,
    openingBalance,
    lines,
    closingBalance,
    ledgerClosingBalance,
    advancesForYear,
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
