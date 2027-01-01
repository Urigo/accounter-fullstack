import { createHash } from 'node:crypto';
import type { Injector } from 'graphql-modules';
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
