import { describe, expect, it } from 'vitest';
import type {
  CommentaryProto,
  ProfitAndLossReportYearProto,
  TaxReportYearProto,
} from '../../types.js';
import {
  profitAndLossSheets,
  taxReportSheets,
  type StatementContext,
} from '../statement-xlsx.helper.js';
import { writeAndRead, type SheetRecords } from './read-workbook.js';

const CONTEXT: StatementContext = {
  currency: 'ILS',
  entities: [
    { id: 'sales', name: 'Sales' },
    { id: 'support', name: 'Support' },
    { id: 'hosting', name: 'Hosting' },
  ],
  sortCodes: [
    { key: 800, name: 'Income' },
    { key: 910, name: 'Cost of sales' },
  ],
};

function line(sortCode = 0, accounts: Record<string, number> = {}): CommentaryProto {
  const records = Object.entries(accounts).map(([financialEntityId, amount]) => ({
    financialEntityId,
    amount,
    ledgerRecords: [],
  }));
  const amount = records.reduce((sum, record) => sum + record.amount, 0);
  return { amount, records: records.length > 0 ? [{ sortCode, amount, records }] : [] };
}

function profitAndLossYear(
  year: number,
  revenue: Record<string, number>,
): ProfitAndLossReportYearProto {
  const income = line(800, revenue);
  const profit = income.amount - 300;
  return {
    year,
    revenue: income,
    costOfSales: line(910, { hosting: -300 }),
    grossProfit: profit,
    researchAndDevelopmentExpenses: line(),
    marketingExpenses: line(),
    managementAndGeneralExpenses: line(),
    operatingProfit: profit,
    financialExpenses: line(),
    otherIncome: line(),
    profitBeforeTax: profit,
    tax: -100,
    netProfit: profit - 100,
  };
}

const amountsOf = (sheet: SheetRecords, label: string) => {
  const { 'Line (amounts in ILS)': _label, ...amounts } = sheet.find(
    row => row['Line (amounts in ILS)'] === label,
  )!;
  return amounts;
};

const hasLine = (sheet: SheetRecords, label: string) =>
  sheet.some(row => row['Line (amounts in ILS)'] === label);

describe('profitAndLossSheets', () => {
  const years = [
    profitAndLossYear(2024, { support: 400, sales: 1000 }),
    profitAndLossYear(2023, { sales: 900 }),
  ];

  it('writes the lines of the report with a column per year', async () => {
    const { Report } = await writeAndRead(profitAndLossSheets(years, CONTEXT));
    expect(amountsOf(Report, 'Revenue')).toEqual({ '2024': 1400, '2023': 900 });
    expect(amountsOf(Report, 'Cost of Sales')).toEqual({ '2024': -300, '2023': -300 });
    expect(amountsOf(Report, 'Net Profit')).toEqual({ '2024': 1000, '2023': 500 });
  });

  it('lists the accounts behind each line, with zero in a year without them', async () => {
    const { Accounts } = await writeAndRead(profitAndLossSheets(years, CONTEXT));
    expect(Accounts).toEqual([
      {
        Line: 'Revenue',
        'Sort code': 800,
        'Sort code name': 'Income',
        'Account ID': 'sales',
        Account: 'Sales',
        '2024 (ILS)': 1000,
        '2023 (ILS)': 900,
      },
      expect.objectContaining({ 'Account ID': 'support', '2024 (ILS)': 400, '2023 (ILS)': 0 }),
      expect.objectContaining({ Line: 'Cost of Sales', 'Account ID': 'hosting' }),
    ]);
  });
});

describe('taxReportSheets', () => {
  const year: TaxReportYearProto = {
    year: 2024,
    profitBeforeTax: line(800, { sales: 1000 }),
    researchAndDevelopmentExpensesByRecords: line(),
    researchAndDevelopmentExpensesForTax: -50,
    warnings: [],
    fines: line(),
    untaxableGifts: line(),
    businessTripsExcessExpensesAmount: 0,
    salaryExcessExpensesAmount: 0,
    reserves: line(),
    nontaxableLinkage: line(),
    donations: line(),
    securitiesFairValue: line(),
    taxableIncome: 750,
    taxRate: 0.23,
    specialTaxableIncome: line(990, { support: 200 }),
    specialTaxRate: 0.075,
    annualTaxExpense: 187.5,
    taxableLoss: 0,
    taxableIncomeLoss: 0,
    specialTaxableIncomeLoss: 0,
    capitalLossOffset: 0,
    capitalLoss: 0,
    donationsTaxCredit: 0,
    uncreditedDonations: 0,
    foreignTaxCredit: 0,
    mixedRateLoss: false,
    carriedLosses: [],
    taxAfterCarriedLosses: 187.5,
  };

  it('writes the adjusted profit as the screen computes it, and the rates as percents', async () => {
    const { Report } = await writeAndRead(taxReportSheets([year], CONTEXT));
    expect(amountsOf(Report, 'Adjusted Profit for Tax Purposes')).toEqual({ '2024': 950 });
    expect(amountsOf(Report, 'Tax Rate')).toEqual({ '2024': 0.23 });
    expect(amountsOf(Report, 'Special Tax Rate')).toEqual({ '2024': 0.075 });
    expect(amountsOf(Report, 'Annual Tax Expense')).toEqual({ '2024': 187.5 });
  });

  it('lists the years\' warnings on a sheet of their own, only when there are any', async () => {
    expect(Object.keys(await writeAndRead(taxReportSheets([year], CONTEXT)))).toEqual([
      'Report',
      'Accounts',
    ]);
    const warning = 'The excess expenses of 2024 may be too low';
    const { Warnings } = await writeAndRead(
      taxReportSheets([{ ...year, warnings: [warning] }, { ...year, year: 2023 }], CONTEXT),
    );
    expect(Warnings).toEqual([{ Year: 2024, Warning: warning }]);
  });

  it('writes the carried losses by kind, and the tax after them even when it is 0', async () => {
    const without = await writeAndRead(taxReportSheets([year], CONTEXT));
    expect(hasLine(without.Report, 'Tax After Losses of Earlier Years')).toBe(false);

    const loss = { openingTyped: false, opening: 0, used: 0, added: 0, closing: 0 };
    const { Report } = await writeAndRead(
      taxReportSheets(
        [
          {
            ...year,
            carriedLosses: [{ ...loss, basket: 'ALL', opening: 900, used: 750, closing: 150 }],
            taxAfterCarriedLosses: 0,
          },
          {
            ...year,
            year: 2023,
            carriedLosses: [{ ...loss, basket: 'ALL', added: 900, closing: 900 }],
          },
        ],
        CONTEXT,
      ),
    );
    expect(amountsOf(Report, 'Business Losses of Earlier Years')).toEqual({ '2024': 900, '2023': 0 });
    expect(amountsOf(Report, 'Business Losses Offset This Year')).toEqual({ '2024': 750, '2023': 0 });
    expect(amountsOf(Report, 'Business Losses Carried to the Next Year')).toEqual({
      '2024': 150,
      '2023': 900,
    });
    expect(hasLine(Report, 'Capital Losses of Earlier Years')).toBe(false);
    expect(amountsOf(Report, 'Tax After Losses of Earlier Years')).toEqual({
      '2024': 0,
      '2023': 187.5,
    });
  });

  it('names the years whose losses were typed on form 1344, 0 included', async () => {
    const typed = {
      basket: 'ALL' as const,
      openingTyped: true,
      opening: 0,
      used: 0,
      added: 0,
      closing: 0,
    };
    const { Report } = await writeAndRead(
      taxReportSheets([{ ...year, carriedLosses: [typed] }], CONTEXT),
    );
    expect(
      amountsOf(Report, 'Business Losses of Earlier Years (typed on form 1344 of 2024)'),
    ).toEqual({ '2024': 0 });
  });

  it('writes the donations only when a year of the file has any', async () => {
    const without = await writeAndRead(taxReportSheets([year], CONTEXT));
    expect(JSON.stringify(without.Report)).not.toContain('Donations');
    const { Report } = await writeAndRead(
      taxReportSheets([year, { ...year, year: 2023, donations: line(920, { support: 70 }) }], CONTEXT),
    );
    expect(amountsOf(Report, 'Donations')).toEqual({ '2024': 0, '2023': 70 });
  });

  it('writes the credit for donations and the donations without one, before the annual tax', async () => {
    const without = await writeAndRead(taxReportSheets([year], CONTEXT));
    expect(JSON.stringify(without.Report)).not.toContain('Donations');
    const { Report } = await writeAndRead(
      taxReportSheets([{ ...year, donationsTaxCredit: 23, uncreditedDonations: 5 }], CONTEXT),
    );
    const credit = 'Tax Credit for Donations (all taken as to approved institutions)';
    expect(amountsOf(Report, credit)).toEqual({ '2024': 23 });
    expect(amountsOf(Report, 'Donations With No Tax Credit This Year')).toEqual({ '2024': 5 });
  });

  it('names a sort code it does not know by its number only', async () => {
    const { Accounts } = await writeAndRead(taxReportSheets([year], CONTEXT));
    expect(Accounts.at(-1)).toMatchObject({
      Line: 'Income with Special Tax Rate',
      'Sort code': 990,
      'Sort code name': null,
      Account: 'Support',
    });
  });
});
