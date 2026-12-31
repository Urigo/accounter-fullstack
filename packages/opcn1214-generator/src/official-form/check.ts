/** Checks a filled form against the file it is to be signed for. */
import { findMismatches, type PdfReader } from '@accounter/tax-form-pdf/read-back';
import { fillOfficial1214, type FillOfficial1214Input } from './fill.js';

/**
 * What a PDF of the official form shows otherwise than the transmission file, as read from the text
 * of the PDF itself; empty when they are the same. For the moment a form is locked with its file:
 * `input` is what the form was filled in from, `pdf` the form that is kept. pdf.js is passed in.
 */
export async function findOfficial1214Mismatches(
  reader: PdfReader,
  input: FillOfficial1214Input,
  pdf: Uint8Array,
): Promise<string[]> {
  const { placed } = await fillOfficial1214(input);
  return findMismatches(reader, input.template, { pdf, placed });
}
