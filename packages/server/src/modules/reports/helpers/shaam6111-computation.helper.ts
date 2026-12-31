/**
 * Pure computations behind the SHAAM 6111 report (נספח 6111: רווח והפסד, דוח התאמה למס, מאזן).
 *
 * Everything here works on plain numbers so it can be unit-tested without the DI container:
 * `shaam6111.helper.ts` loads the ledger, the financial entities and the tax amounts, and hands
 * them over.
 *
 * Sign convention of the inputs: ledger amounts are netted per financial entity as
 * credit − debit (so income and liabilities are positive, expenses and assets negative). Each
 * 6111 code is then oriented to its natural side, so that every line comes out positive in the
 * normal case, as the form expects.
 */
import {
  BALANCE_SHEET_CODE_NAMES,
  isValidIsraeliID,
  NEGATIVE_ALLOWED_PROFIT_LOSS_CODES,
  PROFIT_LOSS_CODE_NAMES,
  SECTION_1_1,
  SECTION_1_4,
  SECTION_1_9,
  SECTION_1_10,
  SECTION_1_11,
  SECTION_1_12,
  SECTION_1_14,
  SECTION_1_15,
  SECTION_1_16,
  SECTION_1_21,
  SECTION_1_27,
  SECTION_1_28,
  SECTION_1_30,
  SECTION_1_32,
  SECTION_1_33,
  SECTION_1_36,
  SECTION_1_37,
  SECTION_1_38,
  SECTION_1_39,
  SECTION_1_40,
  SECTION_1_41,
  SECTION_1_43,
  SECTION_1_44,
  SECTION_1_45,
  SECTION_1_46,
  SECTION_1_48,
  SECTION_1_50,
  SECTION_1_51,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '@accounter/shaam6111-generator';
import { wholeProfitOfShekels } from '../../financial-statements/helpers/statements-text.helper.js';
import { balanceSide } from './dynamic-report-sign-split.helper.js';

export type Shaam6111Entry = {
  code: number;
  amount: number;
  label: string;
};

export type Shaam6111IssueSeverity = 'ERROR' | 'WARNING' | 'INFO';

export type Shaam6111Issue = {
  severity: Shaam6111IssueSeverity;
  message: string;
  path?: string | null;
  /** Stable rule ID, for the issues that have one (`accounter.*`). */
  ruleId?: string | null;
};

/** A P&L line whose net amount was on the other side, and the line it is reported on instead. */
export type Shaam6111ProfitLossMove = {
  from: number;
  to: number;
  /** the amount as the receiving line carries it: positive */
  amount: number;
};

type LedgerRecordAmounts = {
  credit_entity1: string | null;
  credit_entity2: string | null;
  debit_entity1: string | null;
  debit_entity2: string | null;
  credit_local_amount1: string | number | null;
  credit_local_amount2: string | number | null;
  debit_local_amount1: string | number | null;
  debit_local_amount2: string | number | null;
};

type CodeAmounts = Map<number, number>;

/* ------------------------------------------------------------------------------------------------
 * Code orientation
 * ---------------------------------------------------------------------------------------------- */

/**
 * P&L lines that sit inside an expense section but carry a credit balance, and are subtracted
 * in the section total: closing inventory (1450, 2095) and fuel excise refunds (2068, 3068, 3568).
 */
const PROFIT_LOSS_CREDIT_CONTRA_CODES: ReadonlySet<number> = new Set([
  1450, 2068, 2095, 3068, 3568,
]);

/** Whether a P&L code is an expense line (debit balance) rather than an income line. */
export function isDebitNaturedProfitLossCode(code: number): boolean {
  if (PROFIT_LOSS_CREDIT_CONTRA_CODES.has(code)) {
    return false;
  }
  return (
    // cost of sales, production, R&D, selling, G&A and financial expenses
    (code >= 1300 && code < 5100) ||
    // other expenses
    (code >= 5300 && code < 5400) ||
    // taxes on income, appropriation of profits (dividends)
    (code >= 5600 && code < 5800)
  );
}

/**
 * P&L lines that are the two outcomes of one thing, and the line a net amount moves to when it
 * falls on the other side. The form names each pair as a gain and a loss of the same subject:
 * - exchange rate differences: financing expenses in foreign currency (5030) and financing income
 *   from exchange rate differences (5130)
 * - revaluation of financial assets and liabilities: the same name under financing expenses (5050)
 *   and financing income (5150)
 * - capital gain (5210) and capital loss (5310) on the sale of fixed assets
 * - other capital gain (5220) and other capital loss (5320)
 *
 * Lines that only share a counterparty or a catch-all name are left out on purpose: banking
 * corporations (5010, 5110), related parties (5020, 5121; 5025, 5122), other financing (5090, 5190)
 * and miscellaneous (5290, 5390). Interest paid and interest received are different things, so a
 * net amount on the other side of such a line is more likely a wrong IRS code or booking than
 * income, and validation should show it.
 *
 * Unlike the balance sheet, the move is decided per line, on the net of its accounts: a line whose
 * accounts net to its own side is reported as it is, whatever side each account is on.
 */
const PROFIT_LOSS_GAIN_OR_LOSS_PAIRS: ReadonlyArray<readonly [expense: number, income: number]> = [
  [5030, 5130],
  [5050, 5150],
  [5310, 5210],
  [5320, 5220],
];

const PROFIT_LOSS_OPPOSITE_SIDE_CODES: ReadonlyMap<number, number> = new Map(
  PROFIT_LOSS_GAIN_OR_LOSS_PAIRS.flatMap(([expense, income]) => [
    [expense, income],
    [income, expense],
  ]),
);

/**
 * The line the net amount of P&L line `code` moves to when it falls on the other side. A line the
 * form accepts a negative amount on has none: its amount is reported as it is.
 */
export function profitLossOppositeSideCode(code: number): number | undefined {
  return (NEGATIVE_ALLOWED_PROFIT_LOSS_CODES as readonly number[]).includes(code)
    ? undefined
    : PROFIT_LOSS_OPPOSITE_SIDE_CODES.get(code);
}

/**
 * Asset-side contra accounts (credit balance, subtracted in their section total): allowance for
 * doubtful accounts (7380), accumulated depreciation and impairment (8110-8160, 8180, 8190).
 */
const BALANCE_SHEET_CREDIT_CONTRA_ASSET_CODES: ReadonlySet<number> = new Set([
  7380, 8110, 8120, 8130, 8140, 8150, 8160, 8180, 8190,
]);

/** Liability-side contra accounts (debit balance): severance pay funds (9720). */
const BALANCE_SHEET_DEBIT_CONTRA_LIABILITY_CODES: ReadonlySet<number> = new Set([9720]);

/**
 * Balance sheet lines whose accounts can end the year on either side, and the line a balance moves
 * to when it is on the other side: an overdrawn bank account is a bank liability, a supplier the
 * company paid ahead is an advance to suppliers, a tax account the company is owed is a receivable.
 *
 * The move is decided per account: each supplier, customer, shareholder or bank account is reported
 * on the side of its own balance, as the audited statements present them. Only the lines of one
 * position are netted together (see `BALANCE_SHEET_NETTED_GROUPS`).
 */
const BALANCE_SHEET_OPPOSITE_SIDE_CODES: ReadonlyMap<number, number> = new Map([
  // cash ↔ banks and overdrafts
  [7110, 9110],
  [7120, 9110],
  [9110, 7110],
  // customers → advances from customers
  [7310, 9370],
  [7320, 9370],
  // suppliers → advances to suppliers; advances from customers (9370) go by who the
  // counterparty is, see `balanceSheetLine`
  [9210, 7410],
  [9220, 7410],
  [9290, 7410],
  // income tax: advances net of provisions ↔ provisions net of advances
  [7430, 9340],
  [9340, 7430],
  // other government institutions (VAT and the like)
  [7440, 9350],
  [9350, 7440],
  // shareholders
  [7450, 9435],
  [9435, 7450],
  // related parties
  [7461, 9431],
  [9431, 7461],
  [7462, 9432],
  [9432, 7462],
  // employees
  [7470, 9310],
  [9310, 7470],
  // other debtors ↔ other creditors
  [7490, 9490],
  [9490, 7490],
]);

/** The line an account on balance sheet line `code` moves to when its balance is on the other side. */
export function balanceSheetOppositeSideCode(code: number): number | undefined {
  return BALANCE_SHEET_OPPOSITE_SIDE_CODES.get(code);
}

/**
 * What the balance sheet needs to know about a counterparty to place its balance. Only a business
 * has these: a tax category has no country and is nobody's customer.
 */
export type Shaam6111Counterparty = {
  /** located in the country of the reporting business */
  isLocal: boolean;
  /** a customer of the reporting business (it has a client record) */
  isClient: boolean;
};

/** The lines of the suppliers the company owes, by where the supplier is: local, then abroad. */
const LOCAL_SUPPLIERS_CODE = 9210;
const FOREIGN_SUPPLIERS_CODE = 9220;
const ADVANCES_TO_SUPPLIERS_CODE = 7410;
const LOCAL_CUSTOMERS_CODE = 7310;
const FOREIGN_CUSTOMERS_CODE = 7320;
const ADVANCES_FROM_CUSTOMERS_CODE = 9370;

/**
 * The balance sheet line an account mapped to `code` is reported on, by the side of its balance
 * and by who the counterparty is. The account stays mapped where the user mapped it.
 *
 * - A supplier the company owes is a liability on the line of where it is: local suppliers (9210)
 *   or suppliers abroad (9220), whichever of the two it is mapped to. Other suppliers (9290) keep
 *   their line.
 * - A supplier with a debit balance is an advance to suppliers (7410), and no part of it stays in
 *   the liabilities. An account mapped to 7410 that the company owes goes back to 9210 or 9220.
 * - A debit balance mapped to advances from customers (9370) is a receivable: of a customer on
 *   local customers (7310) or customers abroad (7320), of anyone else on advances to suppliers
 *   (7410). A business with a client record is a customer.
 * - Any other line follows `BALANCE_SHEET_OPPOSITE_SIDE_CODES`.
 *
 * Without the counterparty's facts (a tax category, or a caller that has none) nothing says where
 * it is or what it is: a supplier keeps the line it is mapped to, and a debit balance on 9370 goes
 * to local customers (7310), the line 9370 is the other side of. `isAssumed` says the line of a
 * balance on the other side was chosen that way.
 *
 * @param onOtherSide whether the balance is on the other side of line `code`
 */
export function balanceSheetLine(
  code: number,
  onOtherSide: boolean,
  counterparty?: Shaam6111Counterparty,
): { line: number; isAssumed: boolean } {
  const suppliersLine = counterparty?.isLocal ? LOCAL_SUPPLIERS_CODE : FOREIGN_SUPPLIERS_CODE;
  if (!onOtherSide) {
    const isSuppliersLine = code === LOCAL_SUPPLIERS_CODE || code === FOREIGN_SUPPLIERS_CODE;
    return { line: counterparty && isSuppliersLine ? suppliersLine : code, isAssumed: false };
  }
  if (code === ADVANCES_FROM_CUSTOMERS_CODE) {
    if (!counterparty) {
      return { line: LOCAL_CUSTOMERS_CODE, isAssumed: true };
    }
    if (!counterparty.isClient) {
      return { line: ADVANCES_TO_SUPPLIERS_CODE, isAssumed: false };
    }
    return {
      line: counterparty.isLocal ? LOCAL_CUSTOMERS_CODE : FOREIGN_CUSTOMERS_CODE,
      isAssumed: false,
    };
  }
  if (code === ADVANCES_TO_SUPPLIERS_CODE) {
    return { line: counterparty ? suppliersLine : code, isAssumed: false };
  }
  return { line: BALANCE_SHEET_OPPOSITE_SIDE_CODES.get(code) ?? code, isAssumed: false };
}

/**
 * The pairs of lines that are one position, so their accounts are netted together and only the
 * side of the net balance carries an amount: income tax advances and the provision for it (7430,
 * 9340), and the balances with other government institutions, such as input and output VAT (7440,
 * 9350). Each is one balance with the state, however many accounts the books keep it in.
 *
 * Counterparties are not netted: a supplier the company paid ahead is an asset (7410) while the
 * suppliers it owes are a liability (9210-9290), and the same goes for customers, shareholders,
 * related parties, employees, other debtors and creditors, and bank accounts.
 */
const BALANCE_SHEET_NETTED_GROUPS: ReadonlyArray<readonly number[]> = [
  [7430, 9340],
  [7440, 9350],
];

/** Whether a balance sheet code is presented on its debit side (assets) rather than credit side. */
export function isDebitNaturedBalanceSheetCode(code: number): boolean {
  if (BALANCE_SHEET_CREDIT_CONTRA_ASSET_CODES.has(code)) {
    return false;
  }
  if (BALANCE_SHEET_DEBIT_CONTRA_LIABILITY_CODES.has(code)) {
    return true;
  }
  return code >= 7000 && code < 9000;
}

/* ------------------------------------------------------------------------------------------------
 * Summary codes
 * ---------------------------------------------------------------------------------------------- */

function sumCodes(map: CodeAmounts, codes: readonly number[], exclude?: number): number {
  return codes
    .filter(code => code !== exclude)
    .map(code => map.get(code) ?? 0)
    .reduce((a, b) => a + b, 0);
}

function formula(code: number, add: readonly number[], subtract: readonly number[] = []) {
  return {
    code,
    rule: (map: CodeAmounts) => sumCodes(map, add, code) - sumCodes(map, subtract, code),
  };
}

/** P&L summary codes, per spec section 2 (special formulas) and 3.1. */
const PROFIT_LOSS_SUMMARY_RULES = [
  formula(1000, SECTION_1_1),
  formula(
    1300,
    [1306, 1308, 1307, 1310, 1320, 1330, 1340, 1350, 1360, 1371, 1372, 1390, 1400],
    [1450],
  ),
  formula(
    2000,
    [
      2005, 2006, 2011, 2012, 2015, 2020, 2025, 2030, 2035, 2040, 2045, 2050, 2060, 2066, 2067,
      2070, 2075, 2080, 2085, 2090,
    ],
    [2068, 2095],
  ),
  formula(2500, SECTION_1_4),
  formula(
    3000,
    [
      3011, 3013, 3012, 3015, 3020, 3025, 3030, 3040, 3045, 3050, 3060, 3066, 3067, 3070, 3075,
      3080, 3085, 3090, 3100, 3120, 3190,
    ],
    [3068],
  ),
  formula(
    3500,
    [
      3511, 3513, 3512, 3515, 3520, 3530, 3535, 3540, 3545, 3550, 3560, 3566, 3567, 3570, 3575,
      3580, 3590, 3595, 3600, 3610, 3620, 3625, 3631, 3632, 3640, 3650, 3660, 3665, 3680, 3685,
      3690,
    ],
    [3568],
  ),
  formula(5000, SECTION_1_9),
  formula(5100, SECTION_1_10),
  formula(5200, SECTION_1_11),
  formula(5300, SECTION_1_12),
  formula(5600, SECTION_1_14),
  formula(5700, SECTION_1_15),
  formula(5800, SECTION_1_16),
  // 3.1: 6666 = 1000 - 1300 - 2000 - 2500 - 3000 - 3500 - 5000 + 5100 + 5200 - 5300
  formula(6666, [1000, 5100, 5200], [1300, 2000, 2500, 3000, 3500, 5000, 5300]),
];

/** Balance sheet summary codes. Order matters: totals depend on section subtotals. */
const BALANCE_SHEET_SUMMARY_RULES = [
  formula(7100, SECTION_1_27),
  formula(7200, SECTION_1_28),
  formula(7300, [7310, 7320, 7330, 7350, 7360, 7390], [7380]),
  formula(7400, SECTION_1_30),
  formula(7600, SECTION_1_21),
  formula(7700, SECTION_1_32),
  formula(7800, SECTION_1_33),
  // 3.2
  formula(7000, [7100, 7200, 7300, 7400, 7600, 7700, 7800]),
  formula(
    8000,
    [8010, 8020, 8025, 8030, 8040, 8050, 8060, 8080, 8090, 8095, 8100, 8105, 8170],
    [8110, 8120, 8130, 8140, 8150, 8160, 8180, 8190],
  ),
  formula(8200, SECTION_1_37),
  formula(8300, SECTION_1_38),
  formula(8400, SECTION_1_39),
  formula(8500, SECTION_1_40),
  formula(8600, SECTION_1_41),
  formula(8700, SECTION_1_36),
  // 3.3
  formula(8888, [7000, 8000, 8200, 8300, 8400, 8500, 8600, 8700]),
  formula(9100, SECTION_1_43),
  formula(9200, SECTION_1_44),
  formula(9400, SECTION_1_45),
  formula(9500, SECTION_1_46),
  // 3.4
  formula(9000, [9100, 9200, 9400, 9500]),
  formula(9600, SECTION_1_48),
  formula(9700, [9710, 9790], [9720]),
  formula(9800, SECTION_1_50),
  formula(9900, SECTION_1_51),
  // 3.5
  formula(9999, [9000, 9600, 9700, 9800, 9900]),
];

const TAX_ADJUSTMENT_SUMMARY_RULES = [
  // 2.5: 370 = 110+120-130-135+140+150+160-170-180+181+182+183-184+190-200-300+310-320+330+350+360
  formula(
    370,
    [110, 120, 140, 150, 160, 181, 182, 183, 190, 310, 330, 350, 360],
    [130, 135, 170, 180, 184, 200, 300, 320],
  ),
  // 2.7 (no IFRS / option 1): 400 = 100 + 370
  formula(400, [100, 370]),
  // 2.8: 500 = 400 - 430 - 480 + 490
  formula(500, [400, 490], [430, 480]),
];

export const PROFIT_LOSS_SUMMARY_CODES: ReadonlySet<number> = new Set(
  PROFIT_LOSS_SUMMARY_RULES.map(({ code }) => code),
);
export const BALANCE_SHEET_SUMMARY_CODES: ReadonlySet<number> = new Set(
  BALANCE_SHEET_SUMMARY_RULES.map(({ code }) => code),
);

function applyRules(
  map: CodeAmounts,
  rules: ReadonlyArray<{ code: number; rule: (map: CodeAmounts) => number }>,
) {
  for (const { code, rule } of rules) {
    map.set(code, rule(map));
  }
}

function toEntries(map: CodeAmounts, labels: Record<number, string>): Shaam6111Entry[] {
  return Object.entries(labels)
    .map(([code, label]) => {
      const codeInt = Number.parseInt(code, 10);
      return { code: codeInt, label, amount: map.get(codeInt) ?? 0 };
    })
    .sort((a, b) => a.code - b.code);
}

/* ------------------------------------------------------------------------------------------------
 * Ledger aggregation
 * ---------------------------------------------------------------------------------------------- */

/**
 * Book depreciation of a year (6111 line 120): what the ledger carries on the business's
 * depreciation expense tax categories in that year, as a positive expense. The books decide, not
 * the depreciation report: a correction of an earlier year's depreciation booked in this year is
 * part of this year's expense, and the report does not show it.
 *
 * @param yearNetByEntity the year's net per entity, credit − debit (`netAmountsByFinancialEntity`)
 * @param depreciationExpenseTaxCategoryIds the admin context's depreciation expense categories
 *   (R&D, general and management, marketing); unset ones are skipped
 * @returns null when no category is configured: the books then have no depreciation account to read
 */
export function bookDepreciationOfYear(
  yearNetByEntity: ReadonlyMap<string, number>,
  depreciationExpenseTaxCategoryIds: readonly (string | null | undefined)[],
): number | null {
  const ids = new Set(depreciationExpenseTaxCategoryIds.filter(id => id != null));
  if (ids.size === 0) {
    return null;
  }
  let expense = 0;
  for (const id of ids) {
    expense -= yearNetByEntity.get(id) ?? 0;
  }
  return expense;
}

/** Nets ledger records per financial entity, as credit − debit in local currency. */
export function netAmountsByFinancialEntity(
  records: readonly LedgerRecordAmounts[],
): Map<string, number> {
  const net = new Map<string, number>();
  const add = (entityId: string | null, amount: string | number | null, sign: 1 | -1) => {
    if (!entityId) {
      return;
    }
    const value = Number(amount ?? 0);
    if (!Number.isFinite(value) || value === 0) {
      net.set(entityId, net.get(entityId) ?? 0);
      return;
    }
    net.set(entityId, (net.get(entityId) ?? 0) + sign * value);
  };
  for (const record of records) {
    add(record.credit_entity1, record.credit_local_amount1, 1);
    add(record.credit_entity2, record.credit_local_amount2, 1);
    add(record.debit_entity1, record.debit_local_amount1, -1);
    add(record.debit_entity2, record.debit_local_amount2, -1);
  }
  return net;
}

/**
 * Nets the lines of one group in place: the side with the smaller total is zeroed, and its total
 * is taken off the lines of the other side. It comes first off the line a zeroed line names as its
 * opposite, then off the rest in code order, and no line is taken below zero.
 */
function netGroup(
  raw: Map<number, number>,
  group: readonly number[],
  isDebitNatured: (code: number) => boolean,
  oppositeSideCode?: (code: number) => number | undefined,
) {
  const present = group.filter(code => raw.has(code));
  const debitLines = present.filter(code => isDebitNatured(code));
  const creditLines = present.filter(code => !isDebitNatured(code));
  if (debitLines.length === 0 || creditLines.length === 0) {
    return;
  }
  const total = (codes: readonly number[]) =>
    codes.map(code => raw.get(code) ?? 0).reduce((a, b) => a + b, 0);
  const [kept, zeroed] =
    total(debitLines) >= total(creditLines) ? [debitLines, creditLines] : [creditLines, debitLines];

  let remaining = total(zeroed);
  const named = zeroed
    .filter(code => raw.get(code) !== 0)
    .map(code => oppositeSideCode?.(code))
    .filter(code => code != null && kept.includes(code)) as number[];
  const order = [...new Set([...named, ...kept])];
  for (const code of zeroed) {
    raw.set(code, 0);
  }
  for (const code of order) {
    const amount = raw.get(code) ?? 0;
    const taken = Math.min(Math.max(amount, 0), Math.max(remaining, 0));
    raw.set(code, amount - taken);
    remaining -= taken;
  }
  if (remaining !== 0) {
    // only when a line was already negative: keep the group's net balance intact
    raw.set(order[0], (raw.get(order[0]) ?? 0) - remaining);
  }
}

/** Whether a balance (credit − debit) is on the other side of line `code`. */
function isOnOtherSide(
  code: number,
  amount: number,
  isDebitNatured: (code: number) => boolean,
): boolean {
  return (isDebitNatured(code) ? -amount : amount) < 0;
}

/**
 * Sums entity balances into the leaf codes of a section, each code oriented to its natural side.
 * Entities mapped to a summary code are left out: summary codes are always computed.
 *
 * With `lineOf`, an entity is reported on the line it names, by the side of its balance and by who
 * the counterparty is (see `balanceSheetLine`). `oppositeSideCode` names the line a netted group
 * takes its smaller side off first.
 *
 * With `nettedGroups`, the lines of each group are netted before rounding, so only the side of
 * the group's net balance carries an amount (see `BALANCE_SHEET_NETTED_GROUPS`).
 */
function leafAmounts(
  netByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
  sectionCodes: ReadonlySet<number>,
  summaryCodes: ReadonlySet<number>,
  isDebitNatured: (code: number) => boolean,
  lineOf?: (entityId: string, code: number, onOtherSide: boolean) => number,
  oppositeSideCode?: (code: number) => number | undefined,
  nettedGroups: ReadonlyArray<readonly number[]> = [],
): CodeAmounts {
  const raw = new Map<number, number>();
  for (const [entityId, amount] of netByEntity) {
    let code = irsCodeByEntity.get(entityId);
    if (code == null || !sectionCodes.has(code) || summaryCodes.has(code)) {
      continue;
    }
    code = lineOf?.(entityId, code, isOnOtherSide(code, amount, isDebitNatured)) ?? code;
    raw.set(code, (raw.get(code) ?? 0) + (isDebitNatured(code) ? -amount : amount));
  }
  for (const group of nettedGroups) {
    netGroup(raw, group, isDebitNatured, oppositeSideCode);
  }
  const rounded: CodeAmounts = new Map();
  for (const [code, amount] of raw) {
    rounded.set(code, wholeProfitOfShekels(amount));
  }
  return rounded;
}

/**
 * Moves, in place, the amount of every P&L line that came out on the other side of the line to the
 * line `profitLossOppositeSideCode` names, where it is positive. The amounts are the rounded ones,
 * each oriented to its line's natural side, so a move only changes which line carries an amount:
 * expenses less income is the same before and after, to the shekel. An amount that rounds to zero
 * has no side and stays.
 *
 * Every move is read from the amounts as they were, so two lines of a pair that are both on the
 * other side swap, and no amount moves twice.
 */
function moveProfitLossLinesToTheirSide(map: CodeAmounts): Shaam6111ProfitLossMove[] {
  const moves: Shaam6111ProfitLossMove[] = [];
  for (const [code, amount] of map) {
    const to = profitLossOppositeSideCode(code);
    if (to == null) {
      continue;
    }
    const isDebitNatured = isDebitNaturedProfitLossCode(code);
    const side = balanceSide(isDebitNatured ? amount : -amount);
    if (side && side !== (isDebitNatured ? 'debit' : 'credit')) {
      moves.push({ from: code, to, amount: -amount });
    }
  }
  for (const { from, to, amount } of moves) {
    map.set(from, (map.get(from) ?? 0) + amount);
    map.set(to, (map.get(to) ?? 0) + amount);
  }
  return moves.sort((a, b) => a.from - b.from);
}

/** The message of the error `getShaam6111Data` throws for a business without a VAT number. */
export const SHAAM6111_MISSING_VAT_NUMBER_MESSAGE = 'Business does not have a VAT number';
export const SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE =
  'Business has no admin settings, so its tax categories are unknown. Set them up in the admin business settings before generating the 6111 report.';

/**
 * The most a total can differ from the rounded total of its unrounded parts when it is summed from
 * `lineCount` lines that were each rounded to the shekel: half a shekel per line, plus the half
 * shekel of rounding the total itself.
 */
export function roundingTolerance(lineCount: number): number {
  return lineCount / 2 + 0.5;
}

/** How many lines of a section were rounded on their own (non-zero lines that are not totals). */
export function countRoundedLines(
  entries: readonly Shaam6111Entry[],
  section: 'profitAndLoss' | 'balanceSheet',
): number {
  const summaryCodes =
    section === 'profitAndLoss' ? PROFIT_LOSS_SUMMARY_CODES : BALANCE_SHEET_SUMMARY_CODES;
  return entries.filter(entry => entry.amount !== 0 && !summaryCodes.has(entry.code)).length;
}

/**
 * Whether profit before tax per the 6111 lines (6666) differs from the books only by the
 * rounding of its lines, as opposed to a P&L entity that is unmapped or mapped elsewhere.
 */
export function profitAndLossMatchesBooks(
  profitAndLoss: readonly Shaam6111Entry[],
  booksProfitBeforeTax: number,
  /** `roundedLineCount` of `buildProfitAndLoss`, when the entries come from it */
  roundedLineCount = countRoundedLines(profitAndLoss, 'profitAndLoss'),
): boolean {
  const profitAndLossTotal = profitAndLoss.find(entry => entry.code === 6666)?.amount ?? 0;
  return Math.abs(profitAndLossTotal - booksProfitBeforeTax) <= roundingTolerance(roundedLineCount);
}

const PROFIT_LOSS_CODES: ReadonlySet<number> = new Set(
  Object.keys(PROFIT_LOSS_CODE_NAMES).map(Number),
);
const BALANCE_SHEET_CODES: ReadonlySet<number> = new Set(
  Object.keys(BALANCE_SHEET_CODE_NAMES).map(Number),
);

export function isProfitLossCode(code: number): boolean {
  return PROFIT_LOSS_CODES.has(code);
}

export function isBalanceSheetCode(code: number): boolean {
  return BALANCE_SHEET_CODES.has(code);
}

/* ------------------------------------------------------------------------------------------------
 * Report sections
 * ---------------------------------------------------------------------------------------------- */

/**
 * Profit and loss section (חלק א), from entity balances for the period. A line whose accounts net
 * to the other side of it is reported on its opposite line (see
 * `PROFIT_LOSS_GAIN_OR_LOSS_PAIRS`), so a year of net exchange rate gains or of net capital
 * losses still gives the form positive amounts.
 *
 * `roundedLineCount` is how many lines were rounded on their own, counted before any move: a move
 * can put two rounded amounts on one line, and the rounding tolerance of 6666 (see
 * `profitAndLossMatchesBooks`) and of the retained earnings goes by the lines that were rounded,
 * not by the lines that carry an amount afterwards.
 */
export function buildProfitAndLoss(
  netByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
): { entries: Shaam6111Entry[]; roundedLineCount: number; moves: Shaam6111ProfitLossMove[] } {
  const map = leafAmounts(
    netByEntity,
    irsCodeByEntity,
    PROFIT_LOSS_CODES,
    PROFIT_LOSS_SUMMARY_CODES,
    isDebitNaturedProfitLossCode,
  );
  const roundedLineCount = [...map.values()].filter(amount => amount !== 0).length;
  const moves = moveProfitLossLinesToTheirSide(map);
  applyRules(map, PROFIT_LOSS_SUMMARY_RULES);
  return { entries: toEntries(map, PROFIT_LOSS_CODE_NAMES), roundedLineCount, moves };
}

/** The entries of `buildProfitAndLoss`. */
export function buildProfitAndLossEntries(
  netByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
): Shaam6111Entry[] {
  return buildProfitAndLoss(netByEntity, irsCodeByEntity).entries;
}

/**
 * Net profit after tax that belongs in retained earnings, from P&L entries:
 * 6666 (profit before tax) − 5600 (taxes on income) + 5800 (equity-method results)
 * − 5700 (appropriation of profits, i.e. dividends).
 */
export function retainedProfitFromProfitAndLoss(entries: readonly Shaam6111Entry[]): number {
  const get = (code: number) => entries.find(entry => entry.code === code)?.amount ?? 0;
  return get(6666) - get(5600) + get(5800) - get(5700);
}

/**
 * Balance sheet section (חלק ג), from cumulative entity balances up to the end of the tax year.
 *
 * There are no closing entries in the ledger, so the year's profit never reaches an equity
 * account. Retained earnings (9980) are therefore the balance of entities mapped to 9980
 * (opening balances, dividends booked against equity) plus the cumulative retained profit of the
 * P&L.
 *
 * Every line is rounded to the shekel on its own, so with agorot in the books the two sides can
 * differ by a few shekels even when every entity is mapped. A difference that rounding can explain
 * (see `roundingTolerance`) is absorbed in 9980; a larger one is left visible, since it means a
 * balance is missing from one side.
 *
 * @param retainedProfitRoundedLines how many rounded P&L lines `cumulativeRetainedProfit` was
 *   summed from, so their rounding counts toward the tolerance too
 */
export function buildBalanceSheetEntries(
  netByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
  cumulativeRetainedProfit: number,
  retainedProfitRoundedLines = 0,
  counterpartyOf?: (entityKey: string) => Shaam6111Counterparty | undefined,
): Shaam6111Entry[] {
  const map = leafAmounts(
    netByEntity,
    irsCodeByEntity,
    BALANCE_SHEET_CODES,
    BALANCE_SHEET_SUMMARY_CODES,
    isDebitNaturedBalanceSheetCode,
    (entityKey, code, onOtherSide) =>
      balanceSheetLine(code, onOtherSide, counterpartyOf?.(entityKey)).line,
    balanceSheetOppositeSideCode,
    BALANCE_SHEET_NETTED_GROUPS,
  );
  map.set(9980, (map.get(9980) ?? 0) + wholeProfitOfShekels(cumulativeRetainedProfit));
  applyRules(map, BALANCE_SHEET_SUMMARY_RULES);

  const roundingResidue = (map.get(8888) ?? 0) - (map.get(9999) ?? 0);
  if (roundingResidue !== 0) {
    const roundedLines =
      countRoundedLines(toEntries(map, BALANCE_SHEET_CODE_NAMES), 'balanceSheet') +
      retainedProfitRoundedLines;
    if (Math.abs(roundingResidue) <= roundingTolerance(roundedLines)) {
      map.set(9980, (map.get(9980) ?? 0) + roundingResidue);
      applyRules(map, BALANCE_SHEET_SUMMARY_RULES);
    }
  }
  return toEntries(map, BALANCE_SHEET_CODE_NAMES);
}

/** Where the balance sheet reports one account: the line it is mapped to and the line it is on. */
export type Shaam6111BalanceSheetPlacement = {
  /** the key of the balance, as in the maps given: an entity, or an entity and a code */
  entityKey: string;
  /** the line the account is mapped to */
  code: number;
  /** the line its balance is reported on */
  line: number;
  /** whether the two lines are on different sides of the balance sheet */
  isOnOtherSide: boolean;
  /** whether the line was chosen without knowing who the counterparty is (see `balanceSheetLine`) */
  isAssumed: boolean;
  /** whether the balance is on the other side of the line it is reported on: a negative amount */
  isNegative: boolean;
};

/**
 * The line of every account the balance sheet reports, as `buildBalanceSheetEntries` places it.
 * Accounts with a balance of under half a shekel are left out: the form is in whole shekels, so
 * they are on no side. The lines of one position (`BALANCE_SHEET_NETTED_GROUPS`) are placed here
 * account by account, before they are netted.
 */
export function balanceSheetPlacements(
  netByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
  counterpartyOf?: (entityKey: string) => Shaam6111Counterparty | undefined,
): Shaam6111BalanceSheetPlacement[] {
  const placements: Shaam6111BalanceSheetPlacement[] = [];
  for (const [entityKey, amount] of netByEntity) {
    const code = irsCodeByEntity.get(entityKey);
    if (
      code == null ||
      !BALANCE_SHEET_CODES.has(code) ||
      BALANCE_SHEET_SUMMARY_CODES.has(code) ||
      Math.abs(amount) < 0.5
    ) {
      continue;
    }
    const { line, isAssumed } = balanceSheetLine(
      code,
      isOnOtherSide(code, amount, isDebitNaturedBalanceSheetCode),
      counterpartyOf?.(entityKey),
    );
    placements.push({
      entityKey,
      code,
      line,
      isOnOtherSide: isDebitNaturedBalanceSheetCode(line) !== isDebitNaturedBalanceSheetCode(code),
      isAssumed,
      isNegative: isOnOtherSide(line, amount, isDebitNaturedBalanceSheetCode),
    });
  }
  return placements;
}

/** Whether the accounts of a balance sheet line are netted with those of another line. */
export function isNettedBalanceSheetCode(code: number): boolean {
  return BALANCE_SHEET_NETTED_GROUPS.some(group => group.includes(code));
}

export type Shaam6111TaxAdjustmentInputs = {
  /** Accounting profit before tax, per the books. */
  profitBeforeTax: number;
  /**
   * Profit before tax per the 6111 P&L lines (6666), when it differs from the books only by
   * rounding (see `profitAndLossMatchesBooks`). Rule 3.7 requires 100 to equal 6666, so 100 takes
   * it, and the rounding difference joins the other adjustments (190 / 200) so that 400 and 500
   * still match the books. Without it, 100 is the books' profit.
   */
  profitAndLossTotal?: number;
  /**
   * Current-year R&D expense booked in the P&L, excluding reserves (931), which line 150 adjusts,
   * as a positive add-back.
   */
  researchAndDevelopmentAddBack: number;
  /**
   * Section 20A R&D deduction for the year (negative): a third of the last three years' R&D,
   * plus the add-back of R&D that is not deductible at all.
   */
  researchAndDevelopmentForTax: number;
  fines: number;
  untaxableGifts: number;
  businessTripsExcessExpenses: number;
  salaryExcessExpenses: number;
  /** Increase (decrease) in the vacation and recovery-pay provisions. */
  reserves: number;
  /** Non-deductible linkage and financing expenses (financing expenses on tax debts). */
  nontaxableLinkage: number;
  /**
   * The unrealized securities fair value result, and the currency revaluation of the securities
   * holding accounts, taken out of taxable income: a gain as a negative amount (a deduction), a
   * loss as a positive one. Optional: 0 when absent.
   */
  securitiesFairValue?: number;
  /**
   * Book depreciation for the year: the ledger's depreciation expense (`bookDepreciationOfYear`).
   * Tax depreciation is taken as equal to it. A negative total is reported as 0.
   */
  depreciation?: number;
  /** Donations booked as expenses (positive add-back). */
  donations?: number;
  /**
   * Income and expenses booked in the year that belong to an earlier tax year: an expense as a
   * positive amount, an income as a negative one. Optional: 0 when absent.
   */
  priorPeriodAdjustments?: number;
  /** Manual amounts per line, which replace the computed ones; totals are recomputed. */
  overrides?: ReadonlyMap<number, number>;
  /** Taxable income at the company's own (possibly preferred) rate. */
  taxableIncome: number;
  /** Whether the company's rate differs from the regular corporate tax rate. */
  hasPreferredTaxRate: boolean;
  /**
   * Dividends the company declared in the tax year, gross (before withholding), as a positive
   * amount. Optional: 0 when absent.
   */
  dividendsDistributed?: number;
};

/** Tax-adjustment lines that are always computed, and so can't take a manual amount. */
const NON_OVERRIDABLE_TAX_ADJUSTMENT_CODES: ReadonlySet<number> = new Set([
  100,
  104,
  ...TAX_ADJUSTMENT_SUMMARY_RULES.map(({ code }) => code),
]);

/** Whether a tax-adjustment line accepts a manual amount. */
export function isOverridableTaxAdjustmentCode(code: number): boolean {
  return code in TAX_ADJUSTMENT_CODE_NAMES && !NON_OVERRIDABLE_TAX_ADJUSTMENT_CODES.has(code);
}

/**
 * Excess expenses (הוצאות עודפות, section 181ב) of the tax adjustment report, in whole shekels: the
 * business trips' and the salary excess expenses the tax computation adds back. Form 6111 reports
 * them in line 110 and form 1214 in code 072. Never negative: a net refund is not an excess
 * expense (form 6111 reports it with the deductions, in 200).
 */
export function excessExpensesAddBack(amounts: {
  businessTripsExcessExpenses: number;
  salaryExcessExpenses: number;
}): number {
  return Math.max(
    wholeProfitOfShekels(amounts.businessTripsExcessExpenses + amounts.salaryExcessExpenses),
    0,
  );
}

/**
 * Tax adjustment section (חלק ב), in the same amounts the tax report (annual workflow step 13)
 * uses, spread over the form's lines the way the annual tax adjustment report (דוח התאמה למס)
 * presents them, each item gross:
 * - 110 הוצאות עודפות: the business trips' and the salary excess expenses, when they add to taxable
 *   income (a net refund is a deduction in 200); form 1214 reports the same amount in code 072
 * - 120 / 130 פחת בספרים / פחת לצרכי מס: the year's depreciation; equal while the book rates
 *   follow the tax regulations
 * - 150 עלייה/ירידה בהפרשה לחופשה והבראה: the year's change in those provisions
 * - 182 הוצאות מימון בגין חוב מס: non-deductible linkage and financing expenses, when they add to
 *   taxable income (a net credit is a deduction in 200)
 * - 183 הוצאות בגין תרומות: donations (a net refund is a deduction in 200)
 * - 190 הוצאות אחרות לתיאום: every other addition: the R&D expenses of the books, fines,
 *   non-deductible gifts, an unrealized securities loss, expenses of earlier tax years
 * - 200 הכנסות אחרות לתיאום: every deduction: the section 20A R&D deduction, non-taxable linkage
 *   income, an unrealized securities gain, a refund of excess expenses, income of earlier tax years
 * - 100 = 6666 when that only differs from the books by rounding; the difference joins 190 / 200
 * - 400 = 100 + 370, 500 = 400 − 430 − 480 + 490
 * - 510 הכנסה חייבת במס בשיעור מיוחד: taxable income at the preferred rate, when there is one
 * - 585 סה"כ דיבידנד שחולק: dividends declared in the year (a data line, outside the totals)
 * - manual amounts (`overrides`) replace any line but 100, 104 and the totals, and the totals follow;
 *   510 moves with 500 unless it has a manual amount of its own
 * - 130 follows a manual 120 unless it has a manual amount of its own; neither line goes below 0
 */
export function buildTaxAdjustmentEntries(inputs: Shaam6111TaxAdjustmentInputs): Shaam6111Entry[] {
  // 110, 182 and 183 take their additions on lines of their own. A net credit (a deduction), and what
  // rounding leaves of 182 and 183, stay with the other adjustments
  const taxDebtFinancing = Math.max(wholeProfitOfShekels(inputs.nontaxableLinkage), 0);
  const donations = Math.max(wholeProfitOfShekels(inputs.donations ?? 0), 0);
  const excessExpenses = excessExpensesAddBack(inputs);
  // What line 110 leaves of the excess expenses: a net refund (a deduction), or what rounding 110
  // left (under a shekel, of either sign)
  const excessExpensesRemainder =
    inputs.businessTripsExcessExpenses + inputs.salaryExcessExpenses - excessExpenses;
  // SHAAM takes no negative amount on 120 / 130: a year whose reversals exceed its charge reports 0
  const depreciation = Math.max(wholeProfitOfShekels(inputs.depreciation ?? 0), 0);
  const accountingProfit =
    inputs.profitAndLossTotal ?? wholeProfitOfShekels(inputs.profitBeforeTax);
  /** Each adjustment with its sign: positive adds to taxable income, negative deducts from it. */
  const adjustmentsBeforeExcessExpenses = [
    inputs.researchAndDevelopmentAddBack,
    inputs.researchAndDevelopmentForTax,
    inputs.fines,
    inputs.untaxableGifts,
  ];
  const adjustments = [
    ...adjustmentsBeforeExcessExpenses,
    excessExpensesRemainder,
    inputs.nontaxableLinkage - taxDebtFinancing,
    (inputs.donations ?? 0) - donations,
    inputs.securitiesFairValue ?? 0,
    inputs.priorPeriodAdjustments ?? 0,
    // the books' profit is what the tax is computed on: carry the rounding difference along
    inputs.profitBeforeTax - accountingProfit,
  ];
  // What rounding 110 left is no adjustment of its own: when it is negative it still joins the
  // additions (never below 0), so that 110 + 190 is what 190 alone was and rounding 110 adds no
  // deduction. Each term stays in its place in both sums, so the totals do not depend on it.
  const excessExpensesIndex = adjustmentsBeforeExcessExpenses.length;
  const joinsAdditions = (amount: number, index: number) =>
    amount > 0 || (index === excessExpensesIndex && excessExpenses > 0);
  const additions = Math.max(
    adjustments.filter(joinsAdditions).reduce((a, b) => a + b, 0),
    0,
  );
  const net = adjustments.reduce((a, b) => a + b, 0);
  // Rounded so that 190 − 200 is the rounded net: 400 and 500 stay on the books' taxable income.
  // Rounding never decreases with its argument, so 200 can't go negative.
  const additionsRounded = wholeProfitOfShekels(additions);
  const deductionsRounded = additionsRounded - wholeProfitOfShekels(net);

  const map: CodeAmounts = new Map([
    [100, accountingProfit],
    [110, excessExpenses],
    [120, depreciation],
    [130, depreciation],
    [150, wholeProfitOfShekels(inputs.reserves)],
    [182, taxDebtFinancing],
    [183, donations],
    [190, additionsRounded],
    [200, deductionsRounded],
  ]);
  // 2.6: with no IFRS adjustments, 104 equals 100
  map.set(104, map.get(100)!);
  const preferredRateIncome = wholeProfitOfShekels(inputs.taxableIncome);
  map.set(510, inputs.hasPreferredTaxRate ? Math.max(preferredRateIncome, 0) : 0);
  map.set(585, Math.max(wholeProfitOfShekels(inputs.dividendsDistributed ?? 0), 0));
  applyRules(map, TAX_ADJUSTMENT_SUMMARY_RULES);
  const overrides = new Map(
    [...(inputs.overrides ?? [])].filter(([code]) => isOverridableTaxAdjustmentCode(code)),
  );
  if (overrides.size > 0) {
    const computedTaxableIncome = map.get(500) ?? 0;
    for (const [code, amount] of overrides) {
      map.set(code, wholeProfitOfShekels(amount));
    }
    // Tax depreciation is taken as equal to book depreciation: a manual 120 alone carries 130 with
    // it, so the two keep cancelling. A manual 130 stands on its own
    if (overrides.has(120) && !overrides.has(130)) {
      map.set(130, map.get(120)!);
    }
    applyRules(map, TAX_ADJUSTMENT_SUMMARY_RULES);
    // 510 is a part of 500: what the manual amounts add to 500 they add to 510 as well, unless
    // 510 has a manual amount of its own
    if (inputs.hasPreferredTaxRate && !overrides.has(510)) {
      const manualChange = (map.get(500) ?? 0) - computedTaxableIncome;
      map.set(510, Math.max(preferredRateIncome + manualChange, 0));
    }
  }

  for (const [code, amount] of map) {
    map.set(code, amount + 0);
  }
  return toEntries(map, TAX_ADJUSTMENT_CODE_NAMES);
}

/* ------------------------------------------------------------------------------------------------
 * File preparation
 * ---------------------------------------------------------------------------------------------- */

/** Codes that must appear in the file even when zero (validated by SHAAM). */
const REQUIRED_PROFIT_LOSS_CODES: ReadonlySet<number> = new Set([6666]);
const REQUIRED_TAX_ADJUSTMENT_CODES: ReadonlySet<number> = new Set([100]);
const REQUIRED_BALANCE_SHEET_CODES: ReadonlySet<number> = new Set([7000, 8888, 9000, 9999]);

/**
 * Keeps the lines that go into the file: SHAAM takes at most 150 lines per section, and the
 * form lists ~150 P&L and ~165 balance sheet codes, so only the non-zero lines (and the
 * mandatory totals) are reported.
 */
export function fileEntries<T extends { code: number; amount: number }>(
  entries: readonly T[],
  section: 'profitAndLoss' | 'taxAdjustment' | 'balanceSheet',
): T[] {
  const required = {
    profitAndLoss: REQUIRED_PROFIT_LOSS_CODES,
    taxAdjustment: REQUIRED_TAX_ADJUSTMENT_CODES,
    balanceSheet: REQUIRED_BALANCE_SHEET_CODES,
  }[section];
  return entries.filter(entry => entry.amount !== 0 || required.has(entry.code));
}

/* ------------------------------------------------------------------------------------------------
 * Header helpers
 * ---------------------------------------------------------------------------------------------- */

/**
 * Whether a 9-digit Israeli registration number belongs to a body of persons (חבר בני אדם).
 * Corporations are registered under numbers starting with 5 (51 private company, 52 public
 * company, 58 non-profit, ...). Partnerships (55) report through their partners, and personal ID
 * numbers never start with 5 in practice, so both are treated as individuals.
 */
export function isCorporateRegistrationNumber(registrationNumber?: string | null): boolean {
  const normalized = registrationNumber?.trim() ?? '';
  return /^5\d{8}$/.test(normalized) && !normalized.startsWith('55');
}

/**
 * The business's withholding tax (ניכויים) file number, as the 6111 and 1214 reports read it from
 * the admin business: the first of `company_tax_id` and `tax_nikuim_pinkas_number` that is set
 * (trimmed), is a valid Israeli ID and is not the company's own number (`vatNumber`, also
 * trimmed), since the withholding file is a separate 9-digit file. `undefined` when none qualifies.
 */
export function selectWithholdingTaxFileNumber(
  adminBusiness:
    | {
        company_tax_id?: string | null;
        tax_nikuim_pinkas_number?: string | null;
      }
    | null
    | undefined,
  vatNumber: string | null | undefined,
): string | undefined {
  const ownNumber = vatNumber?.trim();
  return [adminBusiness?.company_tax_id, adminBusiness?.tax_nikuim_pinkas_number]
    .map(id => id?.trim())
    .find(id => !!id && id !== ownNumber && isValidIsraeliID(id));
}
