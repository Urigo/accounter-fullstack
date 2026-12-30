import type { IGetAllFinancialEntitiesResult } from '../../financial-entities/types.js';
import type {
  CommentaryRecordProto,
  ProfitAndLossReportYearProto,
  TaxReportYearProto,
} from '../types.js';
import { xlsxSheet, type XlsxColumn, type XlsxSheet } from './report-xlsx.helper.js';
import type { TaxBasketKey } from './tax.helper.js';

/*
 * The profit and loss report and the tax report as Excel workbooks, with the lines, the names and
 * the signs of the screens:
 *
 * - "Report": one row per line of the report, one column per year
 * - "Accounts": the accounts behind each line, with their sort codes, one column per year. The
 *   accounts of a line add up to the line.
 */

type StatementLine<Year> = {
  label: string;
  amount: (year: Year) => number;
  /** The accounts behind the line; left out when the line is computed from other lines */
  records?: (year: Year) => CommentaryRecordProto[];
  /** A subtotal, in bold */
  isTotal?: boolean;
  /** The amount is a rate, as a fraction */
  isRate?: boolean;
  /** The line is left out when it is zero in every year of the file */
  hideWhenZero?: boolean;
};

const PROFIT_AND_LOSS_LINES: readonly StatementLine<ProfitAndLossReportYearProto>[] = [
  {
    label: 'Revenue',
    amount: year => year.revenue.amount,
    records: year => year.revenue.records,
    isTotal: true,
  },
  {
    label: 'Cost of Sales',
    amount: year => year.costOfSales.amount,
    records: year => year.costOfSales.records,
  },
  { label: 'Gross Profit', amount: year => year.grossProfit, isTotal: true },
  {
    label: 'R&D Expenses',
    amount: year => year.researchAndDevelopmentExpenses.amount,
    records: year => year.researchAndDevelopmentExpenses.records,
  },
  {
    label: 'Marketing Expenses',
    amount: year => year.marketingExpenses.amount,
    records: year => year.marketingExpenses.records,
  },
  {
    label: 'Management and General Expenses',
    amount: year => year.managementAndGeneralExpenses.amount,
    records: year => year.managementAndGeneralExpenses.records,
  },
  { label: 'Operating Profit', amount: year => year.operatingProfit, isTotal: true },
  {
    label: 'Financial Expenses',
    amount: year => year.financialExpenses.amount,
    records: year => year.financialExpenses.records,
  },
  {
    label: 'Other Income',
    amount: year => year.otherIncome.amount,
    records: year => year.otherIncome.records,
  },
  { label: 'Profit Before Tax', amount: year => year.profitBeforeTax, isTotal: true },
  { label: 'Tax', amount: year => year.tax },
  { label: 'Net Profit', amount: year => year.netProfit, isTotal: true },
];

const TAX_LINES: readonly StatementLine<TaxReportYearProto>[] = [
  {
    label: 'Profit Before Tax',
    amount: year => year.profitBeforeTax.amount,
    records: year => year.profitBeforeTax.records,
    isTotal: true,
  },
  {
    label: 'R&D Expenses By Records',
    amount: year => year.researchAndDevelopmentExpensesByRecords.amount,
    records: year => year.researchAndDevelopmentExpensesByRecords.records,
  },
  { label: 'R&D Expenses For Tax', amount: year => year.researchAndDevelopmentExpensesForTax },
  { label: 'Fines', amount: year => year.fines.amount, records: year => year.fines.records },
  {
    label: 'Untaxable Gifts',
    amount: year => year.untaxableGifts.amount,
    records: year => year.untaxableGifts.records,
  },
  {
    label: 'Business Trips Excess Expenses',
    amount: year => year.businessTripsExcessExpensesAmount,
  },
  { label: 'Salary Excess Expenses', amount: year => year.salaryExcessExpensesAmount },
  {
    label: 'Reserves',
    amount: year => year.reserves.amount,
    records: year => year.reserves.records,
  },
  {
    label: 'Nontaxable Linkage',
    amount: year => year.nontaxableLinkage.amount,
    records: year => year.nontaxableLinkage.records,
  },
  {
    label: 'Donations',
    amount: year => year.donations.amount,
    records: year => year.donations.records,
    hideWhenZero: true,
  },
  {
    label: 'Securities fair value and currency revaluation (unrealized)',
    amount: year => year.securitiesFairValue.amount,
    records: year => year.securitiesFairValue.records,
  },
  {
    // as TaxReportYear.adjustedProfit: taxable income is what is left of it once the income taxed
    // apart is taken out
    label: 'Adjusted Profit for Tax Purposes',
    amount: year => year.taxableIncome + year.specialTaxableIncome.amount,
    isTotal: true,
  },
  { label: 'Taxable Income', amount: year => year.taxableIncome, isTotal: true },
  { label: 'Tax Rate', amount: year => year.taxRate, isRate: true },
  {
    label: 'Income with Special Tax Rate',
    amount: year => year.specialTaxableIncome.amount,
    records: year => year.specialTaxableIncome.records,
  },
  { label: 'Special Tax Rate', amount: year => year.specialTaxRate, isRate: true },
  { label: 'Taxable Loss', amount: year => year.taxableLoss, isTotal: true },
  { label: 'Of it, at the Tax Rate', amount: year => year.taxableIncomeLoss },
  { label: 'Of it, at the Special Tax Rate', amount: year => year.specialTaxableIncomeLoss },
  {
    label: 'Of it, Capital Loss (carried against capital gains only)',
    amount: year => year.capitalLoss,
  },
  {
    label: 'Capital Loss Offset Against Securities Dividends and Interest',
    amount: year => year.capitalLossOffset,
  },
  {
    label: 'Tax Credit for Donations (all taken as to approved institutions)',
    amount: year => year.donationsTaxCredit,
    hideWhenZero: true,
  },
  {
    label: 'Donations With No Tax Credit This Year',
    amount: year => year.uncreditedDonations,
    hideWhenZero: true,
  },
  { label: 'Annual Tax Expense', amount: year => year.annualTaxExpense, isTotal: true },
  { label: 'Of it, Covered by Foreign Tax Credit', amount: year => year.foreignTaxCredit },
];

const CARRIED_LOSS_KINDS: readonly { kind: TaxBasketKey; label: string }[] = [
  { kind: 'ALL', label: 'Business Losses' },
  { kind: 'PREFERRED_RATE', label: 'Losses at the Tax Rate' },
  { kind: 'REGULAR_RATE', label: 'Losses at the Special Tax Rate' },
  { kind: 'CAPITAL', label: 'Capital Losses' },
];

/** The losses carried from year to year, by kind, and the tax after them; no lines without any */
function carriedLossLines(
  years: readonly TaxReportYearProto[],
): StatementLine<TaxReportYearProto>[] {
  const lines = CARRIED_LOSS_KINDS.flatMap(({ kind, label }) => {
    const amount =
      (key: 'opening' | 'used' | 'closing') =>
      ({ carriedLosses }: TaxReportYearProto) =>
        carriedLosses.find(({ basket }) => basket === kind)?.[key] ?? 0;
    // a typed opening may be 0, in place of a computed loss
    const typedYears = years
      .filter(({ carriedLosses }) =>
        carriedLosses.some(({ basket, openingTyped }) => basket === kind && openingTyped),
      )
      .map(({ year }) => year);
    return [
      {
        label:
          typedYears.length > 0
            ? `${label} of Earlier Years (typed on form 1344 of ${typedYears.join(', ')})`
            : `${label} of Earlier Years`,
        amount: amount('opening'),
        hideWhenZero: typedYears.length === 0,
      },
      { label: `${label} Offset This Year`, amount: amount('used'), hideWhenZero: true },
      { label: `${label} Carried to the Next Year`, amount: amount('closing'), hideWhenZero: true },
    ];
  });
  // the tax can be 0 because of the losses, so the line goes by them and not by its amount
  return years.some(({ carriedLosses }) => carriedLosses.some(({ used }) => used > 0))
    ? [
        ...lines,
        {
          label: 'Tax After Losses of Earlier Years',
          amount: year => year.taxAfterCarriedLosses,
          isTotal: true,
        },
      ]
    : lines;
}

type Entity = Pick<IGetAllFinancialEntitiesResult, 'id' | 'name'>;
type SortCode = { key: number; name: string };

export type StatementContext = {
  /** The currency of the amounts */
  currency: string;
  entities: readonly Entity[];
  sortCodes: readonly SortCode[];
};

type AccountRow = {
  line: string;
  sortCode: number;
  accountId: string;
  /** In the order of the years */
  amounts: number[];
};

/** `years` are the report year, then the comparison years, as on the screen */
function statementSheets<Year extends { year: number }>(
  allLines: readonly StatementLine<Year>[],
  years: readonly Year[],
  { currency, entities, sortCodes }: StatementContext,
): XlsxSheet[] {
  const lines = allLines.filter(
    line => !line.hideWhenZero || years.some(year => line.amount(year) !== 0),
  );
  const accountNames = new Map(entities.map(({ id, name }) => [id, name]));
  const sortCodeNames = new Map(sortCodes.map(({ key, name }) => [key, name]));
  const accountName = (id: string) => accountNames.get(id) ?? id;

  const accountRows = lines.flatMap(line => {
    const rows = new Map<string, AccountRow>();
    for (const [index, year] of years.entries()) {
      for (const { sortCode, records } of line.records?.(year) ?? []) {
        for (const { financialEntityId, amount } of records) {
          const row = rows.getOrInsertComputed(`${sortCode}-${financialEntityId}`, () => ({
            line: line.label,
            sortCode,
            accountId: financialEntityId,
            amounts: years.map(() => 0),
          }));
          row.amounts[index] += amount;
        }
      }
    }
    return [...rows.values()].sort(
      (a, b) =>
        a.sortCode - b.sortCode || accountName(a.accountId).localeCompare(accountName(b.accountId)),
    );
  });

  return [
    xlsxSheet<StatementLine<Year>>({
      name: 'Report',
      columns: [
        { heading: `Line (amounts in ${currency})`, width: 58, kind: 'text', value: l => l.label },
        ...years.map((year): XlsxColumn<StatementLine<Year>> => ({
          heading: String(year.year),
          width: 17,
          kind: line => (line.isRate ? 'percent' : 'amount'),
          value: line => line.amount(year),
        })),
      ],
      rows: lines,
      isBold: line => line.isTotal ?? false,
    }),
    xlsxSheet<AccountRow>({
      name: 'Accounts',
      columns: [
        { heading: 'Line', width: 40, kind: 'text', value: row => row.line },
        { heading: 'Sort code', width: 10, kind: 'integer', value: row => row.sortCode },
        {
          heading: 'Sort code name',
          width: 28,
          kind: 'text',
          value: row => sortCodeNames.get(row.sortCode),
        },
        { heading: 'Account ID', width: 38, kind: 'text', value: row => row.accountId },
        { heading: 'Account', width: 32, kind: 'text', value: row => accountName(row.accountId) },
        ...years.map(({ year }, index): XlsxColumn<AccountRow> => ({
          heading: `${year} (${currency})`,
          width: 17,
          kind: 'amount',
          value: row => row.amounts[index],
        })),
      ],
      rows: accountRows,
    }),
  ];
}

export function profitAndLossSheets(
  years: readonly ProfitAndLossReportYearProto[],
  context: StatementContext,
): XlsxSheet[] {
  return statementSheets(PROFIT_AND_LOSS_LINES, years, context);
}

export function taxReportSheets(
  years: readonly TaxReportYearProto[],
  context: StatementContext,
): XlsxSheet[] {
  const sheets = statementSheets([...TAX_LINES, ...carriedLossLines(years)], years, context);
  // what the screen shows above the table: without it the file would present figures the report
  // itself calls unreliable
  const warnings = years.flatMap(({ year, warnings }) => warnings.map(text => ({ year, text })));
  if (warnings.length > 0) {
    sheets.push(
      xlsxSheet<(typeof warnings)[number]>({
        name: 'Warnings',
        columns: [
          { heading: 'Year', width: 8, kind: 'integer', value: row => row.year },
          { heading: 'Warning', width: 140, kind: 'text', value: row => row.text },
        ],
        rows: warnings,
      }),
    );
  }
  return sheets;
}
