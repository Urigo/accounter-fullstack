import { GraphQLError } from 'graphql';
import {
  fillOfficial1214,
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
  TemplateUnavailableError,
  UnprintableCharacterError,
} from '@accounter/opcn1214-generator/official-form';
import type { TaxFormForSignature } from '../../../__generated__/types.js';
import type { TaxFormSignatory } from '../../reports/helpers/tax-form-signature.helper.js';

/** The part of the file's hash that is printed on the form: enough to tell files apart by eye */
const FILE_ID_LENGTH = 12;

const notAvailable = (message: string): GraphQLError =>
  new GraphQLError(message, { extensions: { code: 'TAX_FORM_NOT_AVAILABLE' } });

/**
 * The tax authority's form 1214 filled in from a generated file, for the company to sign. Refused,
 * with the reason, for a year whose blank form is not here: another year's form is never used.
 */
export async function report1214OfficialForm(
  file: { bytes: Uint8Array; fileName: string; contentHash: string; generatedAt: Date },
  year: number,
  signatories: readonly TaxFormSignatory[],
): Promise<TaxFormForSignature> {
  const template = official1214Template(year);
  if (!template) {
    throw notAvailable(
      `The official form 1214 of ${year} cannot be filled in yet. The file for the tax authority is not affected`,
    );
  }
  try {
    const { pdf, pages } = await fillOfficial1214({
      file: file.bytes,
      fileName: file.fileName,
      fileId: file.contentHash.slice(0, FILE_ID_LENGTH),
      template: await loadTemplate(template, OFFICIAL_1214_TEMPLATES_DIRECTORY),
      signatories,
      creationDate: file.generatedAt,
    });
    return {
      fileName: `${file.fileName.replace(/\.[^.]*$/, '')}.pdf`,
      encodedContent: Buffer.from(pdf).toString('base64'),
      pages,
    };
  } catch (error) {
    if (error instanceof TemplateUnavailableError) {
      console.error(error.message);
      throw notAvailable(
        `The blank official form 1214 of ${year} is not installed on the server. The file for the tax authority is not affected`,
      );
    }
    if (error instanceof UnprintableCharacterError) {
      const { label = '' } = error;
      // the message says which value, never its text: it is logged, and the text may be a name
      throw notAvailable(
        error.ref?.startsWith('signatory:')
          ? `The form 1214 cannot show the character ${error.character} in the name or role of a signatory. Replace it in the signatories of the tax adjustment document or of the financial statements`
          : `The form 1214 cannot show the character ${error.character} in "${label}". Replace it in the form 1214 report`,
      );
    }
    throw error;
  }
}
