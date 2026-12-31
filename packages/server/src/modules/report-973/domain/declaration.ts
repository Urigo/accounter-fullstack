import { formatFormDate, inputCell } from './cells.js';
import { DECLARATION_CELLS } from './form-layout.js';
import type { Form973Cell } from './types.js';

export interface DeclarationInput {
  /** The signer's name (the profile's signer). */
  signerName: string | null;
  signerRole: string | null;
  /** `YYYY-MM-DD`; printed as `dd/mm/yyyy`. */
  signedOn: string | null;
}

function textOrNull(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/**
 * The declaration cells a person can fill in advance: date, name and role (INPUT cells, taken from
 * the profile). The signature and the company stamp are put on the printed form by hand, so they
 * have no cell here. A blank declaration is valid: the form is signed after it is printed.
 */
export function buildDeclaration(input: DeclarationInput): Form973Cell[] {
  const signedOn = textOrNull(input.signedOn);
  return [
    inputCell(DECLARATION_CELLS.date, signedOn === null ? null : formatFormDate(signedOn)),
    inputCell(DECLARATION_CELLS.name, textOrNull(input.signerName)),
    inputCell(DECLARATION_CELLS.role, textOrNull(input.signerRole)),
  ];
}
