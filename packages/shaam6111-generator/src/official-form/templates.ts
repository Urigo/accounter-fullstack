/** The blank official forms 6111 there is a box map for, by tax year. */
import { fileURLToPath } from 'node:url';
import type { OfficialTemplate } from '@accounter/tax-form-pdf/templates';

const TEMPLATES: Readonly<Record<number, OfficialTemplate>> = {
  2024: {
    form: '6111',
    year: 2024,
    sourceUrl:
      'https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2024-companies/he/Service_Pages_Income_tax_annual-report-2024_itc6111-2024.pdf',
    sha256: 'eed629ca374c77f253ddeed610383f0aca0e20e0a4500034461bf5500e3e6e47',
  },
  2025: {
    form: '6111',
    year: 2025,
    sourceUrl:
      'https://www.gov.il/BlobFolder/service/reporting-and-payment-annual-tax-report-2025-companies/he/Service_Pages_Income_tax_annual-report-2026_6111-2025.pdf',
    sha256: '88e86fe82f3f47a0d990a652cc3b6a37b2531672833c2aebe86cad0324675739',
  },
};

/** The official form of a tax year; `undefined` for a year without one here */
export function official6111Template(year: number): OfficialTemplate | undefined {
  return TEMPLATES[year];
}

export function official6111Years(): number[] {
  return Object.keys(TEMPLATES).map(Number);
}

/** Where this package keeps the blank forms (`yarn fetch-templates`) */
export const OFFICIAL_6111_TEMPLATES_DIRECTORY: string = fileURLToPath(
  new URL('../../templates', import.meta.url),
);
