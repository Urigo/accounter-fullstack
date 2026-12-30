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
      'The excess expenses of each trip of the year, plus trip expenses that are not deductible at all. A trip that crosses the year end counts by its days in each year.',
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
      'The total booked in the year on the reserves sort codes. A reserve that went down is a negative amount.',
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
      'The total booked in the year on the sort codes of this income, plus the result of securities sales after the securities expenses.',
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
      'Taxable Income plus Income with Special Tax Rate, when together they are negative, with the sign reversed. When their tax rates differ, the loss of each one counts in full, and a profit in the other does not reduce it. A capital loss from securities sales that was not offset is added.',
    ),
  },
  taxableIncomeLoss: {
    meaning: t(
      'The part of the loss that comes from Taxable Income, carried forward against income of the same kind only.',
    ),
    formula: t('Taxable Income when it is negative, with the sign reversed.'),
  },
  specialTaxableIncomeLoss: {
    meaning: t(
      'The part of the loss that comes from Income with Special Tax Rate, carried forward against income of the same kind only.',
    ),
    formula: t(
      'Income with Special Tax Rate when it is negative, with the sign reversed. A capital loss from securities sales is not in it: it has a row of its own.',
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
      'The loss from the securities sales of the year less what is left to carry forward. It is never more than the dividends and interest of securities in the year, without income whose tax was already paid abroad.',
    ),
  },
  donationsTaxCredit: {
    meaning: t('The amount that the donations of the year take off its tax.'),
    formula: t(
      'The donations of the year, up to the ceiling of section 46, times the Special Tax Rate, and never more than the tax due.',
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
      'Taxable Income times the Tax Rate, plus Income with Special Tax Rate times the Special Tax Rate, less the tax credit for donations. A loss has no tax.',
    ),
  },
  foreignTaxCredit: {
    meaning: t(
      'Tax that was already paid abroad on dividends and bond interest, and covers part of the Annual Tax Expense.',
    ),
    formula: t(
      'The foreign tax withheld on each kind of income, and never more than the tax on that income in Israel.',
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
  FOREIGN_TAX_WITHHELD: ({ name }) => name ?? '',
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
