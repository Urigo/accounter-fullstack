import { SortCodeTaxTreatment } from '../gql/graphql.js';

/** What each sort code tax treatment does, in the words of the sort codes screen. */
export const SORT_CODE_TAX_TREATMENT_LABELS: Record<SortCodeTaxTreatment, string> = {
  [SortCodeTaxTreatment.Reserves]: 'Reserves',
  [SortCodeTaxTreatment.NontaxableLinkage]: 'Non-taxable linkage',
  [SortCodeTaxTreatment.RegularRateIncome]: 'Regular-rate income',
  [SortCodeTaxTreatment.BusinessTrips]: 'Business trips',
  [SortCodeTaxTreatment.NonDeductibleRnd]: 'Non-deductible R&D',
};

export const SORT_CODE_TAX_TREATMENT_DESCRIPTIONS: Record<SortCodeTaxTreatment, string> = {
  [SortCodeTaxTreatment.Reserves]:
    'Added back to taxable income, and from 2025 kept out of R&D for tax and its three-year spread',
  [SortCodeTaxTreatment.NontaxableLinkage]:
    'Its tax-excluded tax categories are added back as non-taxable linkage differences',
  [SortCodeTaxTreatment.RegularRateIncome]:
    'Income taxed at the regular rate, never at a preferred rate',
  [SortCodeTaxTreatment.BusinessTrips]:
    "Its tax-excluded tax categories are added back with the business trips' excess expenses",
  [SortCodeTaxTreatment.NonDeductibleRnd]:
    'Its tax-excluded tax categories are added back with R&D for tax',
};
