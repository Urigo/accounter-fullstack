import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import type { IGetAllFinancialEntitiesResult } from '../../financial-entities/types.js';
import type { IGetLedgerRecordsByDatesResult } from '../../ledger/types.js';
import type {
  LedgerSlot,
  YearlyLedger,
} from '../resolvers/reports/yearly-ledger-report.resolver.js';
import { xlsxSheet, type XlsxColumn, type XlsxSheet } from './report-xlsx.helper.js';

/*
 * The yearly ledger report (כרטסת) as an Excel workbook, from the same cards as the screen:
 *
 * - "Ledger": one row per movement, with the account on every row, and a row for each opening
 *   balance
 * - "Accounts": one row per account, with its opening balance, the year's debit and credit and the
 *   closing balance
 * - "Financial charges": the year's journal entries of the financial charges (revaluation,
 *   depreciation, tax expenses, reserves and the like), charge by charge. A consultant asks for
 *   them on their own, as the entries added on top of the everyday books.
 */

type Entity = Pick<IGetAllFinancialEntitiesResult, 'id' | 'name' | 'sort_code'>;

type Charge = Pick<IGetChargesByIdsResult, 'id' | 'type' | 'user_description'>;

const LEDGER_SLOTS = {
  debit1: { side: 'debit', entity: 'debit_entity1', foreignAmount: 'debit_foreign_amount1' },
  debit2: { side: 'debit', entity: 'debit_entity2', foreignAmount: 'debit_foreign_amount2' },
  credit1: { side: 'credit', entity: 'credit_entity1', foreignAmount: 'credit_foreign_amount1' },
  credit2: { side: 'credit', entity: 'credit_entity2', foreignAmount: 'credit_foreign_amount2' },
} as const satisfies Record<
  LedgerSlot,
  {
    side: 'debit' | 'credit';
    entity: keyof IGetLedgerRecordsByDatesResult;
    foreignAmount: keyof IGetLedgerRecordsByDatesResult;
  }
>;

type Side = 'debit' | 'credit';

function accountsOnSide(record: IGetLedgerRecordsByDatesResult, side: Side): string[] {
  const accounts =
    side === 'debit'
      ? [record.debit_entity1, record.debit_entity2]
      : [record.credit_entity1, record.credit_entity2];
  return accounts.filter(account => account !== null);
}

/**
 * The accounts on the other side of a movement: every one of them, not only the first.
 *
 * A record can name one side only: a salary charge books each expense and each payable as a record
 * of its own, which balance as a charge. The other side is then the accounts that the charge's
 * other one-sided records name on it.
 */
export function counterAccountIds(
  record: IGetLedgerRecordsByDatesResult,
  slot: LedgerSlot,
  chargeRecords: readonly IGetLedgerRecordsByDatesResult[],
): string[] {
  const { side } = LEDGER_SLOTS[slot];
  const otherSide = side === 'debit' ? 'credit' : 'debit';
  const inRecord = accountsOnSide(record, otherSide);
  if (inRecord.length > 0) {
    return [...new Set(inRecord)];
  }
  return [
    ...new Set(
      chargeRecords
        .filter(other => accountsOnSide(other, side).length === 0)
        .flatMap(other => accountsOnSide(other, otherSide)),
    ),
  ];
}

type LedgerRow = {
  account: Entity;
  invoiceDate: TimelessDateString | null;
  valueDate: TimelessDateString | null;
  description: string | null;
  reference: string | null;
  counterAccounts: Entity[];
  /** Credit positive, debit negative; null on an opening balance */
  amount: number | null;
  balance: number;
  currency: string | null;
  /** Credit positive, debit negative; null when the record is in the local currency */
  foreignAmount: number | null;
  charge: Charge | null;
  chargeId: string | null;
  recordId: string | null;
};

const debitOf = (amount: number | null) => (amount !== null && amount < 0 ? -amount : null);
const creditOf = (amount: number | null) => (amount !== null && amount > 0 ? amount : null);

const ACCOUNT_COLUMNS: XlsxColumn<{ account: Entity }>[] = [
  { heading: 'Account ID', width: 38, kind: 'text', value: row => row.account.id },
  { heading: 'Account', width: 32, kind: 'text', value: row => row.account.name },
  { heading: 'Sort code', width: 10, kind: 'integer', value: row => row.account.sort_code },
];

const DATE_COLUMNS: XlsxColumn<LedgerRow>[] = [
  { heading: 'Invoice date', width: 12, kind: 'date', value: row => row.invoiceDate },
  { heading: 'Value date', width: 12, kind: 'date', value: row => row.valueDate },
  { heading: 'Description', width: 40, kind: 'text', value: row => row.description },
  { heading: 'Reference', width: 18, kind: 'text', value: row => row.reference },
];

const COUNTER_ACCOUNT_COLUMNS: XlsxColumn<LedgerRow>[] = [
  {
    heading: 'Counter accounts',
    width: 36,
    kind: 'text',
    value: row => row.counterAccounts.map(account => account.name).join('; '),
  },
  {
    heading: 'Counter account IDs',
    width: 38,
    kind: 'text',
    value: row => row.counterAccounts.map(account => account.id).join('; '),
  },
];

const FOREIGN_COLUMNS: XlsxColumn<LedgerRow>[] = [
  { heading: 'Currency', width: 9, kind: 'text', value: row => row.currency },
  {
    heading: 'Debit in currency',
    width: 15,
    kind: 'amount',
    value: row => debitOf(row.foreignAmount),
  },
  {
    heading: 'Credit in currency',
    width: 15,
    kind: 'amount',
    value: row => creditOf(row.foreignAmount),
  },
];

const CHARGE_COLUMNS: XlsxColumn<LedgerRow>[] = [
  { heading: 'Charge type', width: 18, kind: 'text', value: row => row.charge?.type },
  { heading: 'Charge ID', width: 38, kind: 'text', value: row => row.chargeId },
  { heading: 'Ledger record ID', width: 38, kind: 'text', value: row => row.recordId },
];

function amountColumns(currency: string): XlsxColumn<LedgerRow>[] {
  return [
    {
      heading: `Debit (${currency})`,
      width: 15,
      kind: 'amount',
      value: row => debitOf(row.amount),
    },
    {
      heading: `Credit (${currency})`,
      width: 15,
      kind: 'amount',
      value: row => creditOf(row.amount),
    },
  ];
}

type AccountRow = {
  account: Entity;
  openingBalance: number;
  debit: number;
  credit: number;
  closingBalance: number;
};

type SummaryRow = Omit<AccountRow, 'account'> & { account: Partial<Entity> };

export type YearlyLedgerXlsxInput = {
  ledger: YearlyLedger;
  /** The charges of the year's ledger records */
  charges: readonly Charge[];
  entities: readonly Entity[];
};

export function yearlyLedgerSheets({
  ledger,
  charges,
  entities,
}: YearlyLedgerXlsxInput): XlsxSheet[] {
  const currency = ledger.priorYearsResult.currency;
  const entitiesById = new Map(entities.map(entity => [entity.id, entity]));
  const chargesById = new Map(charges.map(charge => [charge.id, charge]));

  // each record once, by charge: a record is on the card of every account it names
  const recordsByCharge = new Map<string, Map<string, IGetLedgerRecordsByDatesResult>>();
  for (const { records } of ledger.financialEntitiesInfo) {
    for (const { ledgerRecord } of records) {
      recordsByCharge
        .getOrInsertComputed(ledgerRecord.charge_id, () => new Map())
        .set(ledgerRecord.id, ledgerRecord);
    }
  }

  const rows = ledger.financialEntitiesInfo.flatMap(card => [
    openingRow(card.entity, card.openingBalance.raw),
    ...card.records.map(({ ledgerRecord, slot, amount, balance }): LedgerRow => {
      const { side, foreignAmount } = LEDGER_SLOTS[slot];
      const foreign = ledgerRecord[foreignAmount];
      return {
        account: card.entity,
        invoiceDate: ledgerRecord.invoice_date,
        valueDate: ledgerRecord.value_date,
        description: ledgerRecord.description,
        reference: ledgerRecord.reference1,
        counterAccounts: counterAccountIds(ledgerRecord, slot, [
          ...(recordsByCharge.get(ledgerRecord.charge_id)?.values() ?? []),
        ]).map(id => entitiesById.get(id) ?? { id, name: id, sort_code: null }),
        amount: amount.raw,
        balance,
        currency: ledgerRecord.currency,
        foreignAmount: foreign === null ? null : Number(foreign) * (side === 'debit' ? -1 : 1),
        charge: chargesById.get(ledgerRecord.charge_id) ?? null,
        chargeId: ledgerRecord.charge_id,
        recordId: ledgerRecord.id,
      };
    }),
  ]);

  return [
    xlsxSheet<LedgerRow>({
      name: 'Ledger',
      columns: [
        ...ACCOUNT_COLUMNS,
        ...DATE_COLUMNS,
        ...COUNTER_ACCOUNT_COLUMNS,
        ...amountColumns(currency),
        {
          heading: `Balance (${currency})`,
          width: 15,
          kind: 'amount',
          value: row => row.balance,
        },
        ...FOREIGN_COLUMNS,
        ...CHARGE_COLUMNS,
      ],
      rows,
      isBold: row => row.recordId === null,
    }),
    accountsSheet(ledger, currency),
    financialChargesSheet(rows, currency),
  ];
}

function openingRow(account: Entity, balance: number): LedgerRow {
  return {
    account,
    invoiceDate: null,
    valueDate: null,
    description: 'Opening balance',
    reference: null,
    counterAccounts: [],
    amount: null,
    balance,
    currency: null,
    foreignAmount: null,
    charge: null,
    chargeId: null,
    recordId: null,
  };
}

/** The accounts, then the prior years' result, then the totals: balances that add up to zero */
function accountsSheet(ledger: YearlyLedger, currency: string): XlsxSheet {
  const accounts: SummaryRow[] = ledger.financialEntitiesInfo.map(card => ({
    account: card.entity,
    openingBalance: card.openingBalance.raw,
    debit: card.totalDebit.raw,
    credit: card.totalCredit.raw,
    closingBalance: card.closingBalance.raw,
  }));
  const priorYearsResult: SummaryRow = {
    account: { name: "Prior years' result" },
    openingBalance: ledger.priorYearsResult.raw,
    debit: 0,
    credit: 0,
    closingBalance: ledger.priorYearsResult.raw,
  };
  // on the retained earnings account's card when the business has one set: no line of its own then
  const all = ledger.retainedEarningsAccount ? accounts : [...accounts, priorYearsResult];
  const total = (key: 'openingBalance' | 'debit' | 'credit' | 'closingBalance') =>
    all.reduce((sum, row) => sum + row[key], 0);
  const totals: SummaryRow = {
    account: { name: 'Total' },
    openingBalance: total('openingBalance'),
    debit: total('debit'),
    credit: total('credit'),
    closingBalance: total('closingBalance'),
  };

  return xlsxSheet<SummaryRow>({
    name: 'Accounts',
    columns: [
      { heading: 'Account ID', width: 38, kind: 'text', value: row => row.account.id },
      { heading: 'Account', width: 32, kind: 'text', value: row => row.account.name },
      { heading: 'Sort code', width: 10, kind: 'integer', value: row => row.account.sort_code },
      {
        heading: `Opening balance (${currency})`,
        width: 18,
        kind: 'amount',
        value: row => row.openingBalance,
      },
      { heading: `Debit (${currency})`, width: 15, kind: 'amount', value: row => row.debit },
      { heading: `Credit (${currency})`, width: 15, kind: 'amount', value: row => row.credit },
      {
        heading: `Closing balance (${currency})`,
        width: 18,
        kind: 'amount',
        value: row => row.closingBalance,
      },
    ],
    rows: [...all, totals],
    isBold: row => row === totals,
  });
}

function financialChargesSheet(rows: readonly LedgerRow[], currency: string): XlsxSheet {
  const compare = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? '').localeCompare(b ?? '');
  const entries = rows
    .filter(row => row.charge?.type === 'FINANCIAL')
    .sort(
      (a, b) =>
        compare(a.charge?.user_description, b.charge?.user_description) ||
        compare(a.chargeId, b.chargeId) ||
        compare(a.invoiceDate, b.invoiceDate) ||
        compare(a.recordId, b.recordId) ||
        // the debit of an entry above its credit
        (a.amount ?? 0) - (b.amount ?? 0),
    );
  return xlsxSheet<LedgerRow>({
    name: 'Financial charges',
    columns: [
      { heading: 'Charge', width: 32, kind: 'text', value: row => row.charge?.user_description },
      ...DATE_COLUMNS,
      ...ACCOUNT_COLUMNS,
      ...amountColumns(currency),
      ...FOREIGN_COLUMNS,
      { heading: 'Charge ID', width: 38, kind: 'text', value: row => row.chargeId },
      { heading: 'Ledger record ID', width: 38, kind: 'text', value: row => row.recordId },
    ],
    rows: entries,
  });
}
