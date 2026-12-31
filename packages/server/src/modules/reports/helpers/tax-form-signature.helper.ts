import { createHash } from 'node:crypto';
import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { UnprintableCharacterError, type FilledForm } from '@accounter/tax-form-pdf';
import {
  loadTemplate,
  TemplateUnavailableError,
  type OfficialTemplate,
} from '@accounter/tax-form-pdf/templates';
import type { TaxFormForSignature } from '../../../__generated__/types.js';
import {
  FinancialStatementsProvider,
  storedSettings as storedStatementsSettings,
} from '../../financial-statements/providers/financial-statements.provider.js';
import {
  storedSettings as storedDocumentSettings,
  TaxAdjustmentDocumentProvider,
} from '../../tax-adjustment-document/providers/tax-adjustment-document.provider.js';

export type TaxFormSignatory = { name: string; title: string };

/** The signatories with a name or a role, trimmed */
function filledIn(signatories: readonly TaxFormSignatory[]): TaxFormSignatory[] {
  return signatories
    .map(({ name, title }) => ({ name: name.trim(), title: title.trim() }))
    .filter(({ name, title }) => name || title);
}

/**
 * Who signs the year's printed tax forms for the company: the signatories of the year's tax
 * adjustment document, else those who approve the year's financial statements. Empty when neither
 * names anyone: the form then prints blank lines. The caller checks access to `ownerId`.
 */
export async function getTaxFormSignatories(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<TaxFormSignatory[]> {
  const document = await injector.get(TaxAdjustmentDocumentProvider).getByYear(ownerId, year);
  const signatories = document
    ? filledIn(storedDocumentSettings(document).signature.signatories)
    : [];
  if (signatories.length > 0) {
    return signatories;
  }
  const statements = await injector.get(FinancialStatementsProvider).getByYear(ownerId, year);
  return statements ? filledIn(storedStatementsSettings(statements).approval.signatories) : [];
}

/** SHA-256 of a transmission file, in hex: ties a printed form to the file it was printed from */
export function fileContentHash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The part of the file's hash that is printed on the form: enough to tell files apart by eye */
const FILE_ID_LENGTH = 12;

const notAvailable = (message: string): GraphQLError =>
  new GraphQLError(message, { extensions: { code: 'TAX_FORM_NOT_AVAILABLE' } });

/**
 * What whoever signs has to look for after the form's own pages: values the form had no room for,
 * and the places where every signatory but the first signs.
 */
function namesOnContinuationSheet({ continued, placed, formPages }: FilledForm): string[] {
  const signatures = placed.filter(
    ({ ref, box }) => ref.startsWith('signatory:') && box.page > formPages,
  );
  const values = continued.filter(({ ref }) => !signatures.some(place => place.ref === ref));
  return [
    ...values.map(({ label }) => label),
    ...signatures.map(({ text }) => `מקום לחתימה: ${text}`),
  ];
}

/**
 * The tax authority's own form, filled in from a generated file, for the company to sign. Refused,
 * with the reason, for a year whose blank form is not here: another year's form is never used.
 */
export async function taxFormForSignature({
  form,
  year,
  file,
  template,
  templatesDirectory,
  fill,
}: {
  /** The number of the form, such as 1214 */
  form: string;
  year: number;
  file: { fileName: string; contentHash: string };
  template: OfficialTemplate | undefined;
  templatesDirectory: string;
  /** Fills in the blank form; `fileId` is printed on its pages */
  fill: (template: Uint8Array, fileId: string) => Promise<FilledForm>;
}): Promise<TaxFormForSignature> {
  if (!template) {
    throw notAvailable(
      `The official form ${form} of ${year} cannot be filled in yet. The file for the tax authority is not affected`,
    );
  }
  try {
    const filled = await fill(
      await loadTemplate(template, templatesDirectory),
      file.contentHash.slice(0, FILE_ID_LENGTH),
    );
    return {
      fileName: `${file.fileName.replace(/\.[^.]*$/, '')}.pdf`,
      encodedContent: Buffer.from(filled.pdf).toString('base64'),
      pages: filled.pages,
      onContinuationSheet: namesOnContinuationSheet(filled),
    };
  } catch (error) {
    if (error instanceof TemplateUnavailableError) {
      console.error(error.message);
      throw notAvailable(
        `The blank official form ${form} of ${year} is not installed on the server. The file for the tax authority is not affected`,
      );
    }
    if (error instanceof UnprintableCharacterError) {
      const { label = '' } = error;
      // the message says which value, never its text: it is logged, and the text may be a name
      throw notAvailable(
        error.ref?.startsWith('signatory:')
          ? `The form ${form} cannot show the character ${error.character} in the name or role of a signatory. Replace it in the signatories of the tax adjustment document or of the financial statements`
          : `The form ${form} cannot show the character ${error.character} in "${label}". Replace it in the form 1214 report`,
      );
    }
    throw error;
  }
}
