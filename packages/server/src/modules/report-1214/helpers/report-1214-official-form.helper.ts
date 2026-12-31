import {
  fillOfficial1214,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
} from '@accounter/opcn1214-generator/official-form';
import type { TaxFormForSignature } from '../../../__generated__/types.js';
import {
  taxFormForSignature,
  type TaxFormSignatory,
} from '../../reports/helpers/tax-form-signature.helper.js';

/** The tax authority's form 1214 filled in from a generated file, for the company to sign */
export function report1214OfficialForm(
  file: { bytes: Uint8Array; fileName: string; contentHash: string; generatedAt: Date },
  year: number,
  signatories: readonly TaxFormSignatory[],
): Promise<TaxFormForSignature> {
  return taxFormForSignature({
    form: '1214',
    year,
    file,
    template: official1214Template(year),
    templatesDirectory: OFFICIAL_1214_TEMPLATES_DIRECTORY,
    fill: (template, fileId) =>
      fillOfficial1214({
        file: file.bytes,
        fileName: file.fileName,
        fileId,
        template,
        signatories,
        creationDate: file.generatedAt,
      }),
  });
}
