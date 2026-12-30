import type { TaxReportComponentKind, TaxReportLine } from '../../../__generated__/types.js';
import { getLogger } from '../../../observability/log.js';
import type { TaxReportComponentProto, TaxReportLineExplanationProto } from '../types.js';
import type { calculateYearTax } from './tax.helper.js';

/*
 * What the lines of the tax report are made of. The components are the ones the tax computation
 * itself added up (`calculateYearTax`), so that an explanation cannot differ from its figure. The
 * lines that are made of ledger records carry them already (`CommentaryProto`), and are not here.
 */

const { log } = getLogger(import.meta.url);

type YearTax = Awaited<ReturnType<typeof calculateYearTax>>;

/** Adds the components in their order, as `a + b + c` does */
export function sumComponents(components: readonly TaxReportComponentProto[]): number {
  return components.reduce((total, { amount }) => total + amount, 0);
}

/** The amount of `kind`, taken off: with the sign opposite to the one the reader knows it by */
export function takenOff(kind: TaxReportComponentKind, amount: number): TaxReportComponentProto {
  return { kind, amount: -amount, reversed: true };
}

/** The components of a loss, as a positive amount, from the components of the negative income */
function reversed(components: readonly TaxReportComponentProto[]): TaxReportComponentProto[] {
  return components.map(component => ({
    ...component,
    amount: -component.amount,
    reversed: !component.reversed,
  }));
}

/** As the amounts are shown, so that what the reader adds up is what was rounded here */
const toShown = (amount: number) => Number(amount.toFixed(2));

/**
 * The components to the agora, as they are shown, with the rounding difference as a component of
 * its own: the reader adds up the shown amounts and gets the shown total. A larger difference is
 * not rounding: it is left visible and logged, never named as one.
 */
export function explainLine(
  line: TaxReportLine,
  total: number,
  components: readonly TaxReportComponentProto[],
): TaxReportLineExplanationProto {
  const shown = components.map(component => ({ ...component, amount: toShown(component.amount) }));
  const difference = toShown(toShown(total) - sumComponents(shown));
  if (shown.length === 0 || difference === 0) {
    return { line, components: shown };
  }
  // half an agora for each rounded amount, the total included
  if (Math.abs(difference) > (shown.length + 1) * 0.005 + 1e-6) {
    log('error', 'The components of a tax report line do not add up to it', { line, difference });
    return { line, components: shown };
  }
  return { line, components: [...shown, { kind: 'ROUNDING', amount: difference }] };
}

const TAX_KIND_BY_BASKET = {
  ALL: 'TAX_ON_ALL_INCOME',
  PREFERRED_RATE: 'TAX_ON_TAXABLE_INCOME',
  REGULAR_RATE: 'TAX_ON_SPECIAL_TAXABLE_INCOME',
} as const;

export function explainTaxReportYear(
  yearTax: Pick<
    YearTax,
    | 'adjustedProfitComponents'
    | 'researchAndDevelopmentExpensesForTax'
    | 'researchAndDevelopmentForTaxComponents'
    | 'businessTripsExcessExpensesAmount'
    | 'businessTripsComponents'
    | 'taxableIncomeAmount'
    | 'specialTaxableIncome'
    | 'specialTaxRate'
    | 'securitiesCapitalResult'
    | 'taxBaskets'
    | 'taxableLoss'
    | 'taxableIncomeLoss'
    | 'specialTaxableIncomeLoss'
    | 'capitalLoss'
    | 'capitalLossOffset'
    | 'donations'
    | 'donationsTaxCredit'
    | 'currentTaxExpense'
    | 'foreignTaxCredit'
    | 'foreignTaxCreditByTaxCategory'
  >,
  /** The name of a tax category, by its id */
  taxCategoryName: (id: string) => string | undefined,
): TaxReportLineExplanationProto[] {
  const { taxBaskets, donations, donationsTaxCredit } = yearTax;
  const adjustedProfit = sumComponents(yearTax.adjustedProfitComponents);

  const lossComponents = (...baskets: (typeof taxBaskets)[number]['basket'][]) =>
    taxBaskets
      .filter(({ basket, loss }) => loss > 0 && baskets.includes(basket))
      .flatMap(({ incomeComponents }) => reversed(incomeComponents));

  const creditedDonations: TaxReportComponentProto = {
    kind: 'CREDITED_DONATIONS',
    amount: donations.amount - donationsTaxCredit.uncreditedDonations,
  };

  return [
    explainLine(
      'RESEARCH_AND_DEVELOPMENT_FOR_TAX',
      yearTax.researchAndDevelopmentExpensesForTax,
      yearTax.researchAndDevelopmentForTaxComponents,
    ),
    explainLine(
      'BUSINESS_TRIPS_EXCESS',
      yearTax.businessTripsExcessExpensesAmount,
      yearTax.businessTripsComponents,
    ),
    explainLine('ADJUSTED_PROFIT', adjustedProfit, yearTax.adjustedProfitComponents),
    explainLine('TAXABLE_INCOME', yearTax.taxableIncomeAmount, [
      { kind: 'ADJUSTED_PROFIT', amount: adjustedProfit },
      takenOff('SPECIAL_TAXABLE_INCOME', yearTax.specialTaxableIncome.amount),
    ]),
    explainLine(
      'TAXABLE_LOSS',
      yearTax.taxableLoss,
      lossComponents('ALL', 'PREFERRED_RATE', 'REGULAR_RATE', 'CAPITAL'),
    ),
    explainLine(
      'TAXABLE_INCOME_LOSS',
      yearTax.taxableIncomeLoss,
      lossComponents('ALL', 'PREFERRED_RATE'),
    ),
    explainLine(
      'SPECIAL_TAXABLE_INCOME_LOSS',
      yearTax.specialTaxableIncomeLoss,
      lossComponents('REGULAR_RATE'),
    ),
    explainLine('CAPITAL_LOSS', yearTax.capitalLoss, lossComponents('CAPITAL')),
    explainLine(
      'CAPITAL_LOSS_OFFSET',
      yearTax.capitalLossOffset,
      yearTax.capitalLossOffset > 0
        ? [
            { kind: 'SECURITIES_SALES_LOSS', amount: -yearTax.securitiesCapitalResult.amount },
            takenOff('CAPITAL_LOSS', yearTax.capitalLoss),
          ]
        : [],
    ),
    explainLine(
      'DONATIONS_TAX_CREDIT',
      donationsTaxCredit.credit,
      donationsTaxCredit.credit > 0
        ? [
            {
              ...creditedDonations,
              amount: donationsTaxCredit.credit,
              base: creditedDonations.amount,
              rate: yearTax.specialTaxRate,
            },
          ]
        : [],
    ),
    explainLine(
      'UNCREDITED_DONATIONS',
      donationsTaxCredit.uncreditedDonations,
      donationsTaxCredit.uncreditedDonations > 0
        ? [
            { kind: 'DONATIONS', amount: donations.amount },
            takenOff('CREDITED_DONATIONS', creditedDonations.amount),
          ]
        : [],
    ),
    explainLine('ANNUAL_TAX_EXPENSE', yearTax.currentTaxExpense, [
      ...taxBaskets.flatMap(({ basket, tax, income, rate }): TaxReportComponentProto[] =>
        basket === 'CAPITAL' || tax === 0
          ? []
          : [{ kind: TAX_KIND_BY_BASKET[basket], amount: tax, base: income, rate }],
      ),
      takenOff('DONATIONS_TAX_CREDIT', donationsTaxCredit.credit),
    ]),
    explainLine(
      'FOREIGN_TAX_CREDIT',
      yearTax.foreignTaxCredit,
      yearTax.foreignTaxCreditByTaxCategory.map(({ taxCategoryId, amount }) => ({
        kind: 'FOREIGN_TAX_WITHHELD',
        amount,
        name: taxCategoryName(taxCategoryId) ?? taxCategoryId,
      })),
    ),
  ];
}
