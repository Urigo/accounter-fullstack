import { t } from '../../../i18n/index.js';
import type { TaxReportQuery } from '../../../relay/__generated__/TaxReportQuery.graphql.js';

type TaxReportData = TaxReportQuery['response']['taxReport'];

/** One year of the tax report: the reported one or a year it is compared with */
export type TaxReportYear = TaxReportData['report'] | TaxReportData['reference'][number];

export type TaxReportLine = TaxReportYear['explanations'][number]['line'];
export type TaxReportComponent = TaxReportYear['explanations'][number]['components'][number];

/** What a row says of itself: what it is in one sentence, and how it is computed, in words */
export type RowText = { meaning: string; formula: string };

/** The amounts live on the server, which computes them; here are only the words */
export const ROW_TEXTS = {
  profitBeforeTax: {
    meaning: t(
      'The profit or loss of the year in the books, before income tax, as in the profit and loss report.',
    ),
    formula: t('The income of the year less its expenses, by sort code.'),
  },
  researchAndDevelopment: {
    meaning: t(
      'The R&D expenses booked in the year, added back to the profit because for tax they are spread over three years.',
    ),
    formula: t(
      'The total booked on the R&D sort codes. From 2025 on, reserves are not in it: they have a row of their own.',
    ),
  },
  researchAndDevelopmentForTax: {
    meaning: t('The R&D expenses that are deducted this year for tax, as a negative amount.'),
    formula: t(
      'A third of the R&D expenses of this year and of each of the two years before it. R&D expenses that are never deductible are added back.',
    ),
  },
  fines: {
    meaning: t('Fines are not deductible for tax, so they are added back to the profit.'),
    formula: t('The total booked in the year on the fines tax category.'),
  },
  untaxableGifts: {
    meaning: t('Gifts that are not deductible for tax, added back to the profit.'),
    formula: t('The total booked in the year on the tax category of these gifts.'),
  },
  businessTripsExcess: {
    meaning: t(
      'The business trip expenses above what the tax rules allow, added back to the profit.',
    ),
    formula: t(
      'The excess expenses of each trip of the year, plus trip expenses that are not deductible at all. A trip that crosses the year end counts by its days in each year, except in a year whose ledger is locked: its part is left out, and a note above the table says so.',
    ),
  },
  salaryExcess: {
    meaning: t('Salary expenses that are not deductible for tax, added back to the profit.'),
    formula: t('The total booked in the year on the salary excess expenses tax category.'),
  },
  reserves: {
    meaning: t(
      'Reserves booked in the year, such as for vacation, added back because they are not deductible when they are booked.',
    ),
    formula: t(
      'The total booked in the year on the reserves sort codes, without tax categories that are excluded from tax and without salary excess expenses and donations, which have rows of their own. A reserve that went down is a negative amount.',
    ),
  },
  nontaxableLinkage: {
    meaning: t('Linkage differences that are not taxable income, taken out of the profit.'),
    formula: t(
      'The total booked in the year on the linkage tax categories that are excluded from tax, with the sign reversed.',
    ),
  },
  donations: {
    meaning: t(
      'Donations are not a deductible expense, so they are added back to the profit. They can earn a tax credit instead.',
    ),
    formula: t('The total booked in the year on the donations tax category.'),
  },
  priorPeriodAdjustments: {
    meaning: t(
      "Income and expenses that were booked this year but belong to an earlier tax year. They are not part of this year's tax, so they are taken out of the profit.",
    ),
    formula: t(
      'The amounts booked this year by charges marked as belonging to an earlier year: an expense is added back and an income is deducted. They are in no other adjustment of this report and earn no tax credit. When such a charge gives up a tax benefit, such as a credit for foreign tax or donations, a note above the table names it.',
    ),
  },
  securitiesFairValue: {
    meaning: t(
      'The change in the value of securities that were not sold, taken out of the profit because securities are taxed only when they are sold.',
    ),
    formula: t(
      'The unrealized gains and losses of the year and the currency revaluation of the securities, with the sign reversed.',
    ),
  },
  adjustedProfit: {
    meaning: t(
      'The profit or loss of the year for tax, after the adjustments and before it is split by tax rate.',
    ),
    formula: t('Profit Before Tax plus all the rows between it and this one.'),
  },
  taxableIncome: {
    meaning: t(
      'The part of the adjusted profit that is taxed at the Tax Rate; negative in a loss.',
    ),
    formula: t('Adjusted Profit for Tax Purposes less Income with Special Tax Rate.'),
  },
  taxRate: {
    meaning: t(
      'The tax rate of Taxable Income: the reduced rate of a business with a tax benefit, otherwise the regular corporate tax rate.',
    ),
    formula: t('Taken from the corporate tax rates set for the year.'),
  },
  specialTaxableIncome: {
    meaning: t(
      'Income that is taxed at the regular corporate tax rate even in a business with a tax benefit, such as interest, dividends and capital gains.',
    ),
    formula: t(
      'The total booked in the year on the sort codes of this income, plus the result of securities sales after the securities expenses. Donations and unrealized gains and losses of securities are not in it.',
    ),
  },
  specialTaxRate: {
    meaning: t('The regular corporate tax rate, which applies to Income with Special Tax Rate.'),
    formula: t('Taken from the corporate tax rates set for the year.'),
  },
  taxableLoss: {
    meaning: t(
      'The loss of the year for tax, as a positive amount: no tax is paid on it, and it is carried forward to later years.',
    ),
    formula: t(
      'The loss from securities sales is first set aside. When the two tax rates are the same, Taxable Income and the rest of Income with Special Tax Rate are added, and a negative sum is a loss. When the rates differ, each of the two is a loss when it is negative, and a profit in the other does not reduce it. The loss from securities sales that was not offset this year is then added.',
    ),
  },
  taxableIncomeLoss: {
    meaning: t(
      'The loss of the income that is taxed at the Tax Rate; when the two tax rates differ, it is carried forward against income of the same kind only.',
    ),
    formula: t(
      'When the two tax rates differ: Taxable Income when it is negative, with the sign reversed. When they are the same: Taxable Income plus Income with Special Tax Rate, without the loss from securities sales, when the sum is negative, with the sign reversed.',
    ),
  },
  specialTaxableIncomeLoss: {
    meaning: t(
      'The part of the loss that comes from Income with Special Tax Rate, carried forward against income of the same kind only.',
    ),
    formula: t(
      'When the two tax rates differ: Income with Special Tax Rate, without the loss from securities sales, when it is negative, with the sign reversed. When they are the same the row is zero, because all the loss is counted at the Tax Rate.',
    ),
  },
  capitalLoss: {
    meaning: t(
      'The loss from securities sales that is left at the end of the year, carried forward against capital gains only.',
    ),
    formula: t(
      'The loss from the securities sales of the year, with the securities expenses, less the part that was offset this year.',
    ),
  },
  capitalLossOffset: {
    meaning: t(
      'The part of the loss from securities sales that was used this year against dividends and interest of securities.',
    ),
    formula: t(
      'The loss from the securities sales of the year less what is left to carry forward. It is never more than the dividends and interest of securities in the year, without income whose tax was already paid abroad, and never more than the income of the year that is taxed at the same rate.',
    ),
  },
  donationsTaxCredit: {
    meaning: t('The amount that the donations of the year take off its tax.'),
    formula: t(
      'The donations of the year, when they are over the minimum of section 46 and up to its ceiling, times the Special Tax Rate, and never more than the tax left after the foreign tax credit.',
    ),
  },
  uncreditedDonations: {
    meaning: t('Donations that earned no tax credit this year; the notes above the table say why.'),
    formula: t('The donations of the year less the donations that earned the credit.'),
  },
  annualTaxExpense: {
    meaning: t(
      'The corporate tax on the income of the year, before losses of earlier years are used.',
    ),
    formula: t(
      'The loss from securities sales is left out of the income, except for the part that was offset this year. When the two tax rates are the same, Taxable Income and Income with Special Tax Rate are added, and the sum is multiplied by the rate. When the rates differ, each of the two is multiplied by its own rate. A negative income has no tax. The tax credit for donations is then taken off.',
    ),
  },
  foreignTaxCredit: {
    meaning: t(
      'Tax that was already paid abroad on foreign dividends and bond interest, and covers part of the Annual Tax Expense.',
    ),
    formula: t(
      'The foreign tax withheld on this income, less the part that is over the tax in Israel: the tax on each kind of this income, and the tax of the year on all the income that is taxed together with it. Israeli tax that the bank withheld is not in it, and neither is tax withheld on bond redemptions. A year whose ledger is locked keeps the credit it was reported with, which is of all the tax booked as withheld, and a note above the table says so when that makes a difference.',
    ),
  },
} as const satisfies Record<string, RowText>;

type KnownKind = Exclude<TaxReportComponent['kind'], '%future added value'>;

const COMPONENT_LABELS: Record<KnownKind, (component: TaxReportComponent) => string> = {
  PROFIT_BEFORE_TAX: () => t('Profit Before Tax'),
  RESEARCH_AND_DEVELOPMENT: () => t('R&D Expenses By Records'),
  RESEARCH_AND_DEVELOPMENT_FOR_TAX: () => t('R&D Expenses For Tax'),
  RESEARCH_AND_DEVELOPMENT_THIRD: ({ year }) =>
    t('A third of the R&D expenses of {year}', { year: year ?? '' }),
  NON_DEDUCTIBLE_RESEARCH_AND_DEVELOPMENT: () => t('R&D expenses that are not deductible'),
  FINES: () => t('Fines'),
  UNTAXABLE_GIFTS: () => t('Untaxable Gifts'),
  BUSINESS_TRIPS_EXCESS: () => t('Business Trips Excess Expenses'),
  BUSINESS_TRIP: ({ name }) => t('Trip: {name}', { name: name ?? '' }),
  YEAR_END_BUSINESS_TRIPS: () => t('Trips that cross the year end, by their days in the year'),
  TAX_EXCLUDED_BUSINESS_TRIPS: () => t('Trip expenses that are not deductible at all'),
  SALARY_EXCESS: () => t('Salary Excess Expenses'),
  RESERVES: () => t('Reserves'),
  NONTAXABLE_LINKAGE: () => t('Nontaxable Linkage'),
  DONATIONS: () => t('Donations'),
  PRIOR_PERIOD: () => t('Prior-period adjustments'),
  CREDITED_DONATIONS: () => t('Donations that earned the credit'),
  DONATIONS_TAX_CREDIT: () => t('Tax Credit for Donations (Section 46)'),
  SECURITIES_FAIR_VALUE: () => t('Securities fair value and currency revaluation (unrealized)'),
  ADJUSTED_PROFIT: () => t('Adjusted Profit for Tax Purposes'),
  TAXABLE_INCOME: () => t('Taxable Income'),
  SPECIAL_TAXABLE_INCOME: () => t('Income with Special Tax Rate'),
  SPECIAL_TAXABLE_INCOME_BEFORE_CAPITAL_LOSS: () =>
    t('Income with Special Tax Rate, before the loss from securities sales'),
  SECURITIES_SALES_LOSS: () => t('Loss from the securities sales of the year'),
  CAPITAL_LOSS_OFFSET: () => t('Capital loss offset this year'),
  CAPITAL_LOSS: () => t('Capital loss carried forward'),
  TAX_ON_ALL_INCOME: () => t('Tax on all the income of the year'),
  TAX_ON_TAXABLE_INCOME: () => t('Tax on Taxable Income'),
  TAX_ON_SPECIAL_TAXABLE_INCOME: () => t('Tax on Income with Special Tax Rate'),
  FOREIGN_TAX_WITHHELD: ({ name }) => name ?? t('Foreign tax withheld'),
  FOREIGN_TAX_NOT_CREDITED: () => t('Foreign tax that is over the tax in Israel'),
  ROUNDING: () => t('Rounding'),
};

export function componentLabel(component: TaxReportComponent): string {
  // a kind this version of the app does not know yet still shows its amount
  const label =
    component.kind in COMPONENT_LABELS
      ? COMPONENT_LABELS[component.kind as KnownKind](component)
      : component.kind;
  return component.reversed ? t('{name}, with the sign reversed', { name: label }) : label;
}

export type ComponentRow = {
  key: string;
  label: string;
  /** In the order of the years; undefined where the year has no such component */
  byYear: (TaxReportComponent | undefined)[];
};

/**
 * The components of `line` in the given years, one row for each component. The years can have
 * different ones (each has its own trips), and a component that is zero in all of them is left out.
 */
export function componentRows(
  line: TaxReportLine,
  years: readonly Pick<TaxReportYear, 'explanations'>[],
): ComponentRow[] {
  const rows = new Map<string, ComponentRow>();
  for (const [index, { explanations }] of years.entries()) {
    const seen = new Map<string, number>();
    const components =
      explanations.find(explanation => explanation.line === line)?.components ?? [];
    for (const component of components) {
      const label = componentLabel(component);
      // two trips of one year can have the same name
      const occurrence = seen.get(label) ?? 0;
      seen.set(label, occurrence + 1);
      const key = `${component.kind}-${label}-${occurrence}`;
      let row = rows.get(key);
      if (!row) {
        row = { key, label, byYear: years.map(() => undefined) };
        rows.set(key, row);
      }
      row.byYear[index] = component;
    }
  }
  const isRounding = (row: ComponentRow) => row.key.startsWith('ROUNDING');
  return [...rows.values()]
    .filter(({ byYear }) => byYear.some(component => component && component.amount.raw !== 0))
    .toSorted((a, b) => Number(isRounding(a)) - Number(isRounding(b)));
}
