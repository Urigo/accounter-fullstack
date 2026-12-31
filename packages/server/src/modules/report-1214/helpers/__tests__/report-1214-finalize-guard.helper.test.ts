import { describe, expect, it } from 'vitest';
import type { Form1322 } from '../../../report-1322/helpers/form-1322.helper.js';
import { booksOf, typedCells } from '../../../report-1323/helpers/__tests__/fixtures.js';
import { Form1323Cells } from '../../../report-1323/helpers/form-1323-cells.helper.js';
import { buildForm1323 } from '../../../report-1323/helpers/form-1323.helper.js';
import {
  assertFileTakesForm1323,
  assertFileTakesForms1322,
} from '../report-1214-finalize-guard.helper.js';

const YEAR = 2025;

describe('assertFileTakesForms1322', () => {
  const formOf = (over: Partial<Form1322> = {}): Form1322 => ({
    key: 'LOCAL-H1',
    foreignAsset: false,
    period: 'H1',
    transactionSymbol: 65,
    soldToRelatedParty: false,
    boughtFromRelatedParty: false,
    reit: false,
    withholdingAccounts: [],
    forms867Count: null,
    rows: [],
    totalRealGain: 500,
    totalLoss: 0,
    gain: 500,
    currentLossOffset: 0,
    carriedLossOffset: 0,
    otherCapitalLossOffset: 0,
    businessLossOffset: 0,
    taxableIncome: 500,
    salesTotal: 2000,
    lossesCarriedForward: 0,
    overridden: [],
    ...over,
  });
  const account = { bank: 12, branch: 600, account: 100_000 };

  it('lets forms through that the file can take', () => {
    expect(() => assertFileTakesForms1322(YEAR, [formOf(), formOf()])).not.toThrow();
  });

  it('refuses each form with something to mend, and says what', () => {
    const forms = [
      formOf({ gain: -5 }),
      formOf(),
      formOf({ key: 'LOCAL-WITHHELD', withholdingAccounts: [{ ...account, branch: 1234 }] }),
    ];
    expect(() => assertFileTakesForms1322(YEAR, forms)).toThrow(
      "Form 1322 of assets in Israel, January to June of 2025 can't be finalized, as the file of form 1214 cannot take it: an amount on it is negative, is not in whole shekels, or is longer than the file allows. Check its fields in forms 1322 and 1325\n" +
        "Form 1322 of assets in Israel, tax withheld of 2025 can't be finalized, as the file of form 1214 cannot take it: the number of a branch or an account is longer than the file allows. Check the bank accounts",
    );
  });

  it('lets a form through that is right, and has more accounts than the file has room for', () => {
    const form = formOf({ withholdingAccounts: Array.from({ length: 5 }, () => account) });
    expect(() => assertFileTakesForms1322(YEAR, [form])).not.toThrow();
  });

  it('refuses nothing in a year whose file Accounter does not make', () => {
    expect(() => assertFileTakesForms1322(2019, [formOf({ gain: -5 })])).not.toThrow();
  });
});

describe('assertFileTakesForm1323', () => {
  const formOf = (typed: Record<string, string>) =>
    buildForm1323(booksOf(), new Form1323Cells(typedCells(typed)));
  const NO_REFUND = { 'answer:refundDeclared': 'false' };

  it('lets a form through that the file can take', () => {
    expect(() =>
      assertFileTakesForm1323(YEAR, formOf({ ...NO_REFUND, 'country:420:FR': '30' })),
    ).not.toThrow();
  });

  it('refuses a form with something to mend, with every problem at once', () => {
    const form = formOf({ 'country:420:UNKNOWN': '30' });
    expect(() => assertFileTakesForm1323(YEAR, form)).toThrow(
      /does not say whether the company received a refund.*Answer the question.*\n.*field 420 is not known/,
    );
    expect(() => assertFileTakesForm1323(2019, form)).not.toThrow();
  });

  it('lets a form through that is right, and has more countries than the file has room for', () => {
    const countries = ['FR', 'DE', 'US', 'GB', 'IT', 'ES', 'NL', 'BE', 'CH', 'AT', 'SE'];
    const form = formOf({
      ...NO_REFUND,
      ...Object.fromEntries(countries.map(country => [`country:420:${country}`, '10'])),
    });
    expect(() => assertFileTakesForm1323(YEAR, form)).not.toThrow();
  });
});
