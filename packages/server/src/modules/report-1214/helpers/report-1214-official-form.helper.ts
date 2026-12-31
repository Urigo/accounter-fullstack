import { GraphQLError } from 'graphql';
import {
  fillOfficial1214,
  findOfficial1214Mismatches,
  loadTemplate,
  OFFICIAL_1214_TEMPLATES_DIRECTORY,
  official1214Template,
  TemplateUnavailableError,
  UnprintableCharacterError,
} from '@accounter/opcn1214-generator/official-form';
import type { TaxFormForSignature } from '../../../__generated__/types.js';
import type { TaxFormSignatory } from '../../reports/helpers/tax-form-signature.helper.js';
import type { FilledTaxForm } from '../../tax-forms/types.js';

/** The part of the file's hash that is printed on the form: enough to tell files apart by eye */
const FILE_ID_LENGTH = 12;

type SourceFile = {
  bytes: Uint8Array;
  fileName: string;
  contentHash: string;
  generatedAt: Date;
};

const notAvailable = (message: string): GraphQLError =>
  new GraphQLError(message, { extensions: { code: 'TAX_FORM_NOT_AVAILABLE' } });

/**
 * The tax authority's form 1214 filled in from a generated file, for the company to sign. Refused,
 * with the reason, for a year whose blank form is not here: another year's form is never used.
 * `check` reads the finished PDF back and refuses one that shows anything else than the file, for
 * the moment the two are made final together.
 */
export async function fillReport1214OfficialForm(
  file: SourceFile,
  year: number,
  signatories: readonly TaxFormSignatory[],
  { check }: { check: boolean },
): Promise<FilledTaxForm> {
  const template = official1214Template(year);
  if (!template) {
    throw notAvailable(
      `The official form 1214 of ${year} cannot be filled in yet. The file for the tax authority is not affected`,
    );
  }
  try {
    const input = {
      file: file.bytes,
      fileName: file.fileName,
      fileId: file.contentHash.slice(0, FILE_ID_LENGTH),
      template: await loadTemplate(template, OFFICIAL_1214_TEMPLATES_DIRECTORY),
      signatories,
      creationDate: file.generatedAt,
    };
    const { pdf, pages } = await fillOfficial1214(input);
    if (check) {
      // loaded here, because only the lock needs it
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const mismatches = await findOfficial1214Mismatches(pdfjs, input, pdf);
      if (mismatches.length > 0) {
        // how many, and not which: they quote the form
        console.error(`The official form 1214 of ${year} has ${mismatches.length} mismatches`);
        throw new GraphQLError(
          `The official form 1214 of ${year} does not show the same values as its file, so it was not made final. Contact support`,
          { extensions: { code: 'TAX_FORM_MISMATCH' } },
        );
      }
    }
    return {
      fileName: `${file.fileName.replace(/\.[^.]*$/, '')}.pdf`,
      pdf,
      pages,
      template: { year, hash: template.sha256 },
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

/** The official form as the web app takes it */
export async function report1214OfficialForm(
  file: SourceFile,
  year: number,
  signatories: readonly TaxFormSignatory[],
): Promise<TaxFormForSignature> {
  const { fileName, pdf, pages } = await fillReport1214OfficialForm(file, year, signatories, {
    check: false,
  });
  return { fileName, encodedContent: Buffer.from(pdf).toString('base64'), pages };
}
