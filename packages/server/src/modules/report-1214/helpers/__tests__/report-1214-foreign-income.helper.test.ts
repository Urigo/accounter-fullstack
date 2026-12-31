import type { Injector } from 'graphql-modules';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { booksOf, inputOf, typedCells } from '../../../report-1323/helpers/__tests__/fixtures.js';
import { amountOfForm } from '../../../report-1323/helpers/form-1323.helper.js';
import { loadReport1323Source } from '../../../report-1323/helpers/report-1323-input.helper.js';
import { buildReport1323 } from '../../../report-1323/helpers/report-1323.helper.js';
import { Report1323Provider } from '../../../report-1323/providers/report-1323.provider.js';
import type { Report1214AmountProto } from '../../types.js';
import { computeMainFormAmounts } from '../report-1214-amounts.helper.js';
import {
  foreignIncomeIssues,
  loadReport1214ForeignIncome,
  type Report1214ForeignIncomeTotals,
} from '../report-1214-foreign-income.helper.js';

vi.mock('../../../report-1323/helpers/report-1323-input.helper.js', () => ({
  loadReport1323Source: vi.fn(),
}));

const YEAR = 2025;
const totalsOf = (totals: Partial<Report1214ForeignIncomeTotals> = {}) => ({
  income: 1300,
  loss: 700,
  failedChecks: 0,
  awaitsAccountant: false,
  ...totals,
});
const row = (code: string, source: Report1214AmountProto['source'], amount: number) => ({
  code,
  source,
  amount,
});
const rulesOf = (...params: Parameters<typeof foreignIncomeIssues>) =>
  foreignIncomeIssues(...params).map(({ ruleId, code, severity }) => [
    ruleId.split('.').at(-1),
    code,
    severity,
  ]);

describe('codes 290 and 299', () => {
  const compute = (foreignIncome?: Report1214ForeignIncomeTotals | null) =>
    computeMainFormAmounts({ year: YEAR, tax: null, profile: { rdInvestments: [] }, foreignIncome })
      .amounts;

  it('are the totals of form 1323', () => {
    expect(compute(totalsOf())).toEqual({ '290': 1300, '299': 700 });
  });

  it('are left out when the form has none, or was not computed', () => {
    expect(compute(totalsOf({ income: null, loss: 0 }))).toEqual({});
    expect(compute(null)).toEqual({});
    expect(compute()).toEqual({});
  });
});

describe('foreignIncomeIssues', () => {
  it('is silent about income whose form passes its checks', () => {
    expect(rulesOf(YEAR, totalsOf(), [row('290', 'COMPUTED', 1300)])).toEqual([]);
    expect(rulesOf(YEAR, null, [row('290', 'OVERRIDE', 5)])).toEqual([]);
  });

  it('warns of each amount while the accountant has not confirmed the form', () => {
    const totals = totalsOf({ awaitsAccountant: true });
    const issues = foreignIncomeIssues(YEAR, totals, [
      row('290', 'COMPUTED', 1300),
      row('299', 'COMPUTED', 700),
    ]);
    expect(issues.map(({ code, severity }) => [code, severity])).toEqual([
      ['290', 'warning'],
      ['299', 'warning'],
      // of form 1344
      ['299', 'warning'],
    ]);
    expect(issues[0]!.message).toContain('Code 290 is filled with 1300 from form 1323 of 2025');
    // left out by hand
    expect(rulesOf(YEAR, totals, [row('290', 'OVERRIDE', 1300)])).toEqual([]);
  });

  it('warns once of failed checks, and not when both amounts are set by hand', () => {
    const totals = totalsOf({ failedChecks: 2, loss: null });
    expect(rulesOf(YEAR, totals, [row('290', 'COMPUTED', 1300)])).toEqual([
      ['foreignIncomeUnchecked', '290', 'warning'],
    ]);
    const byHand = [row('290', 'OVERRIDE', 1300), row('299', 'OVERRIDE', 0)];
    expect(rulesOf(YEAR, totals, byHand)).toEqual([]);
  });

  it('warns when failed checks leave both codes without an amount', () => {
    const totals = totalsOf({ failedChecks: 1, income: null, loss: null });
    expect(rulesOf(YEAR, totals, [])).toEqual([['foreignIncomeMissing', '290', 'warning']]);
    expect(rulesOf(YEAR, totals, [row('290', 'OVERRIDE', 5)])).toEqual([
      ['foreignIncomeMissing', '299', 'warning'],
    ]);
    // a business with nothing from abroad
    expect(rulesOf(YEAR, { ...totals, failedChecks: 0 }, [])).toEqual([]);
  });

  it('warns of a loss that form 1344 can have too', () => {
    expect(rulesOf(YEAR, totalsOf(), [row('299', 'COMPUTED', 700)])).toEqual([
      ['foreignLossOnForm1344', '299', 'warning'],
    ]);
  });

  it('notes an override that differs from the form', () => {
    expect(rulesOf(YEAR, totalsOf(), [row('290', 'OVERRIDE', 1)])).toEqual([
      ['foreignIncomeOverridden', '290', 'info'],
    ]);
    expect(rulesOf(YEAR, totalsOf({ income: null }), [row('290', 'OVERRIDE', 1)])).toEqual([]);
  });

  it('warns of such an override when the file has the form, which then contradicts it', () => {
    expect(rulesOf(YEAR, totalsOf(), [row('290', 'OVERRIDE', 1)], true)).toEqual([
      ['foreignIncomeOverridden', '290', 'warning'],
    ]);
    // a form without income contradicts an income set by hand too
    const noIncome = totalsOf({ income: null });
    expect(rulesOf(YEAR, noIncome, [row('290', 'OVERRIDE', 1)], true)).toEqual([
      ['foreignIncomeOverridden', '290', 'warning'],
    ]);
    expect(rulesOf(YEAR, totalsOf(), [row('290', 'OVERRIDE', 1300)], true)).toEqual([]);
  });

  it('warns of failed checks of a form in the file, also when both amounts are set by hand', () => {
    const totals = totalsOf({ failedChecks: 2, loss: null });
    const byHand = [row('290', 'OVERRIDE', 1300), row('299', 'OVERRIDE', 0)];
    expect(rulesOf(YEAR, totals, byHand, true)).toEqual([
      ['foreignIncomeUnchecked', '290', 'warning'],
    ]);
  });
});

describe('loadReport1214ForeignIncome', () => {
  afterEach(() => {
    vi.mocked(loadReport1323Source).mockReset();
  });
  const injectorOf = (adminContext: unknown, final?: unknown) => {
    const providers = new Map<unknown, unknown>([
      [AdminContextProvider, { adminContextByOwnerIdLoader: { load: async () => adminContext } }],
      [
        Report1323Provider,
        {
          getCells: async () => typedCells({ 'country:420:FR': '100' }),
          getFinal: async () => (final ? { final_model: final } : undefined),
        },
      ],
    ]);
    return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  };

  const SOURCE = {
    company: { name: 'Form Example Ltd', taxFileNumber: null },
    taxRate: 23,
    input: inputOf({ books: booksOf({ capitalLoss: 40 }) }),
  };

  it('gives the form, typed values included, its totals, and how many checks fail', async () => {
    vi.mocked(loadReport1323Source).mockResolvedValue(SOURCE);
    const { totals, source, issues } = await loadReport1214ForeignIncome(
      injectorOf({}),
      'owner',
      YEAR,
    );
    // the declaration about refunds is not answered
    expect(totals).toEqual({ income: 100, loss: 40, failedChecks: 1, awaitsAccountant: true });
    expect(source!.isFinal).toBe(false);
    expect(amountOfForm(source!.form, '420')).toBe(100);
    expect(issues).toEqual([]);
  });

  it('takes the totals and the form of the final copy when there is one', async () => {
    const final = buildReport1323({
      ownerId: 'owner',
      year: YEAR,
      ...SOURCE,
      cells: typedCells({ 'country:420:FR': '7' }),
      taxComputation: 'NOT_READ',
    });
    const stored = JSON.parse(JSON.stringify(final)) as object;
    const load = (copy: unknown) =>
      loadReport1214ForeignIncome(injectorOf({}, copy), 'owner', YEAR);
    const { totals, source } = await load(stored);
    expect(totals).toMatchObject({ income: 7, loss: 40 });
    expect(source).toEqual({ isFinal: true, form: final.form });
    // never the computed form in place of a final copy that cannot be read
    expect(await load({ ...stored, version: 2 })).toMatchObject({
      totals: null,
      source: null,
      issues: [{ severity: 'warning', code: '290' }],
    });
    expect(loadReport1323Source).not.toHaveBeenCalled();
  });

  it('reads nothing for a year without a layout or a business without an admin context', async () => {
    const nothing = { totals: null, source: null, issues: [] };
    expect(await loadReport1214ForeignIncome(injectorOf({}), 'owner', 1999)).toEqual(nothing);
    expect(await loadReport1214ForeignIncome(injectorOf(null), 'owner', YEAR)).toEqual(nothing);
    expect(loadReport1323Source).not.toHaveBeenCalled();
  });

  it('goes on with a warning when the form cannot be computed', async () => {
    vi.mocked(loadReport1323Source).mockRejectedValue(new Error('no rates'));
    const { totals, issues } = await loadReport1214ForeignIncome(injectorOf({}), 'owner', YEAR);
    expect(totals).toBeNull();
    expect(issues).toMatchObject([{ severity: 'warning', code: '290' }]);
  });
});
