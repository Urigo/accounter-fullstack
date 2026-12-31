/** The blank official forms 1214 there is a box map for, by tax year. */
import { fileURLToPath } from 'node:url';
import type { OfficialTemplate } from '@accounter/tax-form-pdf/templates';

const TEMPLATES: Readonly<Record<number, OfficialTemplate>> = {
  2024: {
    form: '1214',
    year: 2024,
    sourceUrl:
      'https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2024-companies/he/Service_Pages_Income_tax_annual-report-2024_itc1214-2024.pdf',
    sha256: '59bf217ca72b11e50ff6e1f466a910401c4ca1a716fd848f25acc64d8854434e',
  },
  2025: {
    form: '1214',
    year: 2025,
    sourceUrl:
      'https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2025-companies/he/Service_Pages_Income_tax_annual-report-2026_1214-2025.pdf',
    sha256: '54e28d14911f3b8ae6d2268ef9746ada1f844f2329a446060476a108cbd6c939',
  },
};

/** The official form of a tax year; `undefined` for a year without one here */
export function official1214Template(year: number): OfficialTemplate | undefined {
  return TEMPLATES[year];
}

export function official1214Years(): number[] {
  return Object.keys(TEMPLATES).map(Number);
}

/** Where this package keeps the blank forms (`yarn fetch-templates`) */
export const OFFICIAL_1214_TEMPLATES_DIRECTORY: string = fileURLToPath(
  new URL('../../templates', import.meta.url),
);
