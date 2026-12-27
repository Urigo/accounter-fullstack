import { SortCodeTaxTreatment } from '../gql/graphql.js';
import { t } from '../i18n/index.js';

/** What each sort code tax treatment does, in the words of the sort codes screen. */
export const SORT_CODE_TAX_TREATMENT_LABELS: Record<SortCodeTaxTreatment, string> = {
  [SortCodeTaxTreatment.Reserves]: t('Reserves'),
  [SortCodeTaxTreatment.NontaxableLinkage]: t('Non-taxable linkage'),
  [SortCodeTaxTreatment.RegularRateIncome]: t('Regular-rate income'),
  [SortCodeTaxTreatment.BusinessTrips]: t('Business trips'),
  [SortCodeTaxTreatment.NonDeductibleRnd]: t('Non-deductible R&D'),
  [SortCodeTaxTreatment.RndDepreciation]: t('R&D depreciation'),
};

export const SORT_CODE_TAX_TREATMENT_DESCRIPTIONS: Record<SortCodeTaxTreatment, string> = {
  [SortCodeTaxTreatment.Reserves]: t(
    'Added back to taxable income, and from 2025 kept out of R&D for tax and its three-year spread',
  ),
  [SortCodeTaxTreatment.NontaxableLinkage]: t(
    'Its tax-excluded tax categories are added back as non-taxable linkage differences',
  ),
  [SortCodeTaxTreatment.RegularRateIncome]: t(
    'Income taxed at the regular rate, never at a preferred rate',
  ),
  [SortCodeTaxTreatment.BusinessTrips]: t(
    "Its tax-excluded tax categories are added back with the business trips' excess expenses",
  ),
  [SortCodeTaxTreatment.NonDeductibleRnd]: t(
    'Its tax-excluded tax categories are added back with R&D for tax',
  ),
  [SortCodeTaxTreatment.RndDepreciation]: t(
    'Deducted in its year as depreciation, and kept out of R&D for tax and its three-year spread',
  ),
};
