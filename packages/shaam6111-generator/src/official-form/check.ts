/** Checks a filled form against the file it is to be signed for. */
import { findMismatches, type PdfReader } from '@accounter/tax-form-pdf/read-back';
import { fillOfficial6111, type FillOfficial6111Input } from './fill.js';

/**
 * What a PDF of the official form shows otherwise than the transmission file, as read from the text
 * of the PDF itself; empty when they are the same. `input` is what the form was filled in from,
 * `pdf` the form that is kept. pdf.js is passed in.
 */
export async function findOfficial6111Mismatches(
  reader: PdfReader,
  input: FillOfficial6111Input,
  pdf: Uint8Array,
): Promise<string[]> {
  const { placed } = await fillOfficial6111(input);
  return findMismatches(reader, input.template, { pdf, placed });
}
