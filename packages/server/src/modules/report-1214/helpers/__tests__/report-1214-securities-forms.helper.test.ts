import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { Form1322 } from '../../../report-1322/helpers/form-1322.helper.js';
import { loadReport1322Data } from '../../../report-1322/helpers/report-1322-data.helper.js';
import { Report1322Provider } from '../../../report-1322/providers/report-1322.provider.js';
import {
  loadReport1214SecuritiesForms,
  securitiesFormAppendices,
  type Report1214SecuritiesFormsSource,
} from '../report-1214-securities-forms.helper.js';

vi.mock('../../../report-1322/helpers/report-1322-data.helper.js', () => ({
  loadReport1322Data: vi.fn(),
}));

const YEAR = 2025;

/** A made-up form 1322 */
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

const sourceOf = (
  forms: Form1322[],
  over: Partial<Report1214SecuritiesFormsSource> = {},
): Report1214SecuritiesFormsSource => ({
  isFinal: true,
  forms,
  salesTotal: forms.reduce((total, { salesTotal }) => total + salesTotal, 0),
  failedChecks: 0,
  ...over,
});

/** The appendices of forms whose sales are what code 029 states */
function appendicesOf(
  source: Report1214SecuritiesFormsSource,
  { turnover = source.salesTotal, untransmittedCount = undefined as number | undefined } = {},
) {
  const { appendices, issues } = securitiesFormAppendices(
    YEAR,
    source,
    { capitalGainsSummary: { untransmittedCount } },
    turnover ? [{ code: '029', amount: turnover }] : [],
  );
  return { appendices, issues, rules: issues.map(({ ruleId }) => ruleId.split('.').at(-1)) };
}

const ACCOUNT = { bank: 12, branch: 600, account: 100_000 };

describe('the record of a form 1322', () => {
  it('is 3065 when tax was not withheld, with the half-year and the company column', () => {
    const { appendices, issues } = appendicesOf(
      sourceOf([
        formOf({
          currentLossOffset: 100,
          carriedLossOffset: 90,
          otherCapitalLossOffset: 80,
          businessLossOffset: 70,
        }),
        formOf({
          key: 'FOREIGN-H2',
          period: 'H2',
          foreignAsset: true,
          soldToRelatedParty: true,
          gain: 0,
          lossesCarriedForward: 300,
        }),
      ]),
    );
    expect(issues).toEqual([]);
    expect(appendices).toEqual([
      {
        symbol: 65,
        withholdingStatus: 'notWithheldFirstHalf',
        foreignAsset: false,
        soldToRelatedParty: false,
        boughtFromRelatedParty: false,
        gainFromInvestmentFund: false,
        amounts: { '013': 500, '033': 100, '063': 90, '085': 80, '087': 70, '056': 2000 },
      },
      {
        symbol: 65,
        withholdingStatus: 'notWithheldSecondHalf',
        foreignAsset: true,
        soldToRelatedParty: true,
        boughtFromRelatedParty: false,
        gainFromInvestmentFund: false,
        lossesCarriedForward: 300,
        amounts: { '056': 2000 },
      },
    ]);
  });

  it('is 3060 when tax was withheld, with the accounts', () => {
    const { appendices } = appendicesOf(
      sourceOf([
        formOf({
          key: 'LOCAL-WITHHELD',
          period: 'WITHHELD',
          transactionSymbol: 60,
          withholdingAccounts: [ACCOUNT, { bank: 11, branch: 7, account: 200_000 }],
        }),
      ]),
    );
    expect(appendices).toMatchObject([
      {
        symbol: 60,
        withholders: [
          { name: 'בנק הפועלים', branch: '600', account: '100000' },
          { name: 'בנק 11', branch: '7', account: '200000' },
        ],
      },
    ]);
    expect(appendices[0]).not.toHaveProperty('withholdingStatus');
  });

  it('is 3064 for a real estate investment fund', () => {
    const { appendices } = appendicesOf(
      sourceOf([formOf({ reit: true, transactionSymbol: 64 }), formOf()]),
    );
    expect(appendices).toMatchObject([
      { symbol: 64, gainFromInvestmentFund: true },
      { symbol: 65, gainFromInvestmentFund: false },
    ]);
    expect(appendices[0]).not.toHaveProperty('withholdingStatus');
  });

  it.each([
    [
      'more accounts than the record has room for',
      { withholdingAccounts: Array.from({ length: 5 }, () => ACCOUNT) },
      'tax was withheld in 5 accounts',
      'securitiesFormOnPaper',
    ],
    [
      'an account number that is too long',
      { withholdingAccounts: [{ ...ACCOUNT, account: 1_234_567_890 }] },
      'longer than the file allows. Attach this form on paper',
    ],
    ['an amount that is too long', { salesTotal: 10_000_000_000 }, 'an amount on it'],
    ['a negative amount', { gain: -5 }, 'an amount on it is negative'],
    [
      'something to mend, also with too many accounts',
      { gain: -5, withholdingAccounts: Array.from({ length: 5 }, () => ACCOUNT) },
      'an amount on it is negative',
    ],
    ['an amount that is not whole', { lossesCarriedForward: 0.5 }, 'an amount on it'],
  ])('is left out with a warning for %s, and the other forms stay', (_, over, reason, rule = 'securitiesFormLeftOut') => {
    const { appendices, issues, rules } = appendicesOf(
      sourceOf([formOf({ key: 'FOREIGN-H1', ...over }), formOf()]),
    );
    expect(appendices).toHaveLength(1);
    expect(rules).toEqual([rule]);
    expect(issues[0]).toMatchObject({ severity: 'warning', path: 'capitalGains' });
    expect(issues[0]!.message).toContain(
      'Form 1322 of assets abroad, January to June is missing from the file of form 1214',
    );
    expect(issues[0]!.message).toContain(reason);
  });
});

describe('the warnings about forms 1322', () => {
  it('are none for a year without forms, whatever the profile counts', () => {
    const nothing = { appendices: [], issues: [] };
    const profile = { capitalGainsSummary: { untransmittedCount: 2 } };
    expect(securitiesFormAppendices(YEAR, null, profile, [])).toEqual(nothing);
    const empty = sourceOf([], { isFinal: false, failedChecks: 3 });
    expect(securitiesFormAppendices(YEAR, empty, profile, [])).toEqual(nothing);
  });

  it('compare a final copy without forms with code 029, as sales can be read after it', () => {
    const final = sourceOf([], { failedChecks: 1 });
    const { appendices, issues, rules } = appendicesOf(final, { turnover: 1500 });
    expect(appendices).toEqual([]);
    expect(rules).toEqual(['securitiesFormsUnchecked', 'securitiesFormsTurnoverDiffers']);
    expect(issues[1]!.message).toContain('add up to 0, while code 029 states 1500');
    expect(appendicesOf(sourceOf([]), { turnover: 0 }).rules).toEqual([]);
  });

  it('tell how to fix a form that is not final, and to use paper for one that is', () => {
    const wrong = [formOf({ gain: -5 })];
    const messageOf = (isFinal: boolean) =>
      appendicesOf(sourceOf(wrong, { isFinal })).issues[0]!.message;
    expect(messageOf(false)).toContain('Check its fields in forms 1322 and 1325');
    expect(messageOf(true)).toContain('Attach this form on paper, and count it');
  });

  it('say that the forms are not final, and that checks of them fail', () => {
    const { appendices, rules } = appendicesOf(
      sourceOf([formOf()], { isFinal: false, failedChecks: 2 }),
    );
    expect(appendices).toHaveLength(1);
    expect(rules).toEqual(['securitiesFormsNotFinal', 'securitiesFormsUnchecked']);
  });

  it('say that a count typed in the profile may be of the same forms', () => {
    const source = sourceOf([formOf()]);
    expect(appendicesOf(source, { untransmittedCount: 0 }).rules).toEqual([]);
    const { issues, rules } = appendicesOf(source, { untransmittedCount: 1 });
    expect(rules).toEqual(['securitiesFormsCountedTwice']);
    expect(issues[0]).toMatchObject({ code: '028' });
  });

  it('do not take a form that was left out, and is counted by hand, as counted twice', () => {
    const leftOut = formOf({ withholdingAccounts: Array.from({ length: 5 }, () => ACCOUNT) });
    const { rules } = appendicesOf(sourceOf([leftOut]), { untransmittedCount: 1 });
    expect(rules).toEqual(['securitiesFormOnPaper']);
    // the same beside a form that is in the file; another count is not of the form left out
    const both = sourceOf([leftOut, formOf()]);
    expect(appendicesOf(both, { untransmittedCount: 1 }).rules).toEqual(['securitiesFormOnPaper']);
    expect(appendicesOf(both, { untransmittedCount: 2 }).rules).toEqual([
      'securitiesFormOnPaper',
      'securitiesFormsCountedTwice',
    ]);
  });

  it('say that the sales are not those of code 029', () => {
    const source = sourceOf([formOf()]);
    expect(appendicesOf(source, { turnover: 1999 }).rules).toEqual([
      'securitiesFormsTurnoverDiffers',
    ]);
    const { issues } = appendicesOf(source, { turnover: 0 });
    expect(issues[0]!.message).toContain('add up to 2000, while code 029 states 0');
  });
});

describe('loadReport1214SecuritiesForms', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  const load = (year: number, { adminContext = {} as object | null, final = {} as unknown } = {}) =>
    loadReport1214SecuritiesForms(
      {
        get: (token: unknown) => {
          if (token === AdminContextProvider) {
            return { adminContextByOwnerIdLoader: { load: async () => adminContext } };
          }
          if (token === Report1322Provider) {
            return {
              getFinal: async () => (final ? { final_model: final } : undefined),
              getSettings: async () => null,
            };
          }
          throw new Error('Not expected');
        },
      } as unknown as Injector,
      'owner',
      year,
    );

  /** A year with no sales, as it is stored */
  const FINAL = {
    version: 1,
    ownerId: 'owner',
    year: YEAR,
    company: { name: 'Forms Example Ltd', taxFileNumber: null },
    settings: { withholdingRule: 'BY_SALE', foreignAssetRule: 'BY_ISSUER' },
    taxRate: 23,
    forms: [formOf()],
    salesTotal: 2000,
    annualTurnover: 2000,
    nonTraded: { saleCount: 0, turnover: 0, result: 0 },
    lossesCarriedForward: 0,
    changedCells: [],
    checks: [{ key: 'turnover', status: 'FAIL', message: 'Made-up message', details: [] }],
  };

  it('takes the final copy when there is one, without computing the forms', async () => {
    const { source, issues } = await load(YEAR, { final: FINAL });
    expect(source).toEqual(sourceOf([formOf()], { failedChecks: 1 }));
    expect(issues).toEqual([]);
    expect(loadReport1322Data).not.toHaveBeenCalled();
  });

  it('warns that the file is without the forms when they cannot be read', async () => {
    for (const final of [null, { ...FINAL, version: 2 }]) {
      vi.mocked(loadReport1322Data).mockRejectedValueOnce(new Error('Made-up failure'));
      const { source, issues } = await load(YEAR, { final });
      expect(source).toBeNull();
      expect(issues).toMatchObject([
        { ruleId: 'accounter.capitalGains.securitiesFormsFailed', severity: 'warning' },
      ]);
    }
  });

  it('reads nothing for a year without a layout, or a business without an admin context', async () => {
    const nothing = { source: null, issues: [] };
    expect(await load(2019)).toEqual(nothing);
    expect(await load(YEAR, { adminContext: null })).toEqual(nothing);
    expect(loadReport1322Data).not.toHaveBeenCalled();
  });
});
