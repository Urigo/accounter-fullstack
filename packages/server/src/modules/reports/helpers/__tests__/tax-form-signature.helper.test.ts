import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { FinancialStatementsProvider } from '../../../financial-statements/providers/financial-statements.provider.js';
import { TaxAdjustmentDocumentProvider } from '../../../tax-adjustment-document/providers/tax-adjustment-document.provider.js';
import { getTaxFormSignatories } from '../tax-form-signature.helper.js';

function signatories({ document, statements }: { document?: object; statements?: object }) {
  const rows = new Map<unknown, object | undefined>([
    [TaxAdjustmentDocumentProvider, document && { settings: { signature: document } }],
    [FinancialStatementsProvider, statements && { settings: { approval: statements } }],
  ]);
  const injector = {
    get: (provider: unknown) => ({ getByYear: async () => rows.get(provider) }),
  } as unknown as Injector;
  return getTaxFormSignatories(injector, 'owner', 2025);
}

const DIRECTOR = { name: 'ישראל ישראלי', title: 'דירקטור' };
const MANAGER = { name: 'שרה כהן', title: 'מנכ"לית' };

describe('getTaxFormSignatories', () => {
  it('takes the signatories of the tax adjustment document, without empty rows', async () => {
    expect(
      await signatories({
        document: { signatories: [{ name: ' ישראל ישראלי ', title: 'דירקטור' }, { name: ' ', title: '' }] },
        statements: { signatories: [MANAGER] },
      }),
    ).toEqual([DIRECTOR]);
  });

  it('else takes those who approve the financial statements', async () => {
    expect(
      await signatories({
        document: { signatories: [{ name: '', title: ' ' }] },
        statements: { signatories: [MANAGER] },
      }),
    ).toEqual([MANAGER]);
    expect(await signatories({ statements: { signatories: [MANAGER] } })).toEqual([MANAGER]);
  });

  it('is empty when neither names anyone', async () => {
    expect(await signatories({})).toEqual([]);
  });
});
