import type { TimelessDateString } from '../../../shared/types/index.js';
import { buildForm1325Row, type Form1325Row, type SoldLot } from './form-1325.helper.js';
import {
  FORM_1322_KEYS,
  formCellId,
  saleCellId,
  type CellOverrides,
  type Form1322Key,
  type Form1322Period,
  type FormCell,
} from './report-1322-cells.helper.js';

/*
 * The forms 1322 (נספח ג) a company files for a year, each with its form 1325 lines. Pure; the
 * sales are read by `report-1322-input.helper.ts`.
 *
 * One form per kind of sale (notes 3 and 6 of the form): apart for assets abroad, and in each,
 * apart for sales tax was withheld on, and for the others by half-year.
 *
 * Assumptions, until the accountant confirms them:
 * TODO: a sale is "withheld" when the bank took Israeli tax on that very sale, so a loss in an
 * account that withholds is on the "not withheld" form. `withholdingRule` turns it for the year.
 * TODO: a security of a foreign issuer is an asset abroad although an Israeli bank holds it.
 * `foreignAssetRule` turns it for the year.
 * TODO: field 56 is before commissions, as form 1214 code 029, which is the sum of the fields 56.
 * Code 029 is computed first, and the fields 56 are its parts (`salesTotalsOf`); a value typed in a
 * field 56 does not change code 029, which has its own typed value in the 1214 profile.
 * TODO: a loss left on one form is offset against the gains of the year's other forms.
 */

export type WithholdingRule = 'BY_SALE' | 'ALL_WITHHELD' | 'NONE_WITHHELD';
export type ForeignAssetRule = 'BY_ISSUER' | 'NONE_FOREIGN';

export type SecuritiesAccount = { bank: number; branch: number; account: number };

export type Report1322Sale = {
  id: string;
  security: string;
  date: TimelessDateString;
  /** What the sale fetched before commissions, in exact shekels */
  turnover: number;
  /** Whether the bank took Israeli tax on it */
  taxWithheld: boolean;
  /** Whether its issuer is abroad; null when the bank does not say */
  foreignIssuer: boolean | null;
  account: SecuritiesAccount;
  lots: SoldLot[];
};

export type Form1322 = {
  key: Form1322Key;
  foreignAsset: boolean;
  /** Whether tax was withheld, and if not, the half-year of the sales */
  period: Form1322Period;
  /** סמל עסקה: 60 tax withheld, 65 not withheld, 64 a real estate investment fund */
  transactionSymbol: 60 | 64 | 65;
  soldToRelatedParty: boolean;
  boughtFromRelatedParty: boolean;
  reit: boolean;
  /** The accounts tax was withheld in; empty on a form of sales it was not withheld on */
  withholdingAccounts: SecuritiesAccount[];
  forms867Count: number | null;
  rows: Form1325Row[];
  /** The totals at the foot of form 1325 */
  totalRealGain: number;
  totalLoss: number;
  /** Field 13 */
  gain: number;
  /** Field 33 */
  currentLossOffset: number;
  /** Field 63 */
  carriedLossOffset: number;
  /** Field 85 */
  otherCapitalLossOffset: number;
  /** Field 87 */
  businessLossOffset: number;
  /** Line 6: the gain less the four offsets */
  taxableIncome: number;
  /** Field 56 */
  salesTotal: number;
  lossesCarriedForward: number;
  overridden: FormCell[];
};

function formKeyOf(
  sale: Report1322Sale,
  rules: { withholding: WithholdingRule; foreignAsset: ForeignAssetRule },
  overrides: CellOverrides,
): Form1322Key {
  // what the bank reports, and not what the rules make of it: a person who changes a rule of the
  // year keeps the answers typed for single sales
  overrides.noteComputed(saleCellId(sale.id, 'foreignAsset'), sale.foreignIssuer);
  overrides.noteComputed(saleCellId(sale.id, 'withheld'), sale.taxWithheld);
  const foreign =
    overrides.boolean(saleCellId(sale.id, 'foreignAsset')) ??
    (rules.foreignAsset === 'BY_ISSUER' && sale.foreignIssuer === true);
  const withheld =
    overrides.boolean(saleCellId(sale.id, 'withheld')) ??
    (rules.withholding === 'BY_SALE' ? sale.taxWithheld : rules.withholding === 'ALL_WITHHELD');
  return `${foreign ? 'FOREIGN' : 'LOCAL'}-${withheld ? 'WITHHELD' : halfOf(sale)}`;
}

const halfOf = (sale: Pick<Report1322Sale, 'date'>) =>
  Number(sale.date.slice(5, 7)) <= 6 ? 'H1' : 'H2';

/** The year's turnover as code 029 of form 1214 takes it: each half rounded to whole shekels */
export type HalfTurnovers = { firstHalf: number; secondHalf: number };

/**
 * Splits a sum that was rounded to whole shekels into whole parts that come to it exactly: each
 * exact part is rounded down, and what is missing goes to those that lost the most.
 */
export function splitShekels(total: number, exactParts: readonly number[]): number[] {
  const parts = exactParts.map(part => Math.floor(part));
  let missing = total - parts.reduce((sum, part) => sum + part, 0);
  const byLoss = exactParts
    .map((part, index) => ({ index, lost: part - Math.floor(part) }))
    .sort((a, b) => b.lost - a.lost);
  for (const { index } of byLoss) {
    if (missing <= 0) {
      break;
    }
    parts[index]! += 1;
    missing -= 1;
  }
  return parts;
}

/** Field 56 of each form, before typed values: together they are the year's turnover, exactly */
function salesTotalsOf(
  salesOfForms: readonly (readonly Report1322Sale[])[],
  turnover: HalfTurnovers,
): number[] {
  const partsOf = (half: 'H1' | 'H2', total: number) =>
    splitShekels(
      total,
      salesOfForms.map(sales =>
        sumOf(
          sales.filter(sale => halfOf(sale) === half),
          sale => sale.turnover,
        ),
      ),
    );
  const first = partsOf('H1', turnover.firstHalf);
  const second = partsOf('H2', turnover.secondHalf);
  return first.map((part, index) => part + second[index]!);
}

type LossPool = { foreign: boolean; gainLeft: number; lossLeft: number; offset: number };

/**
 * Sets the year's securities losses against its gains: each form's own first, then between the
 * forms of the same kind of asset (a loss abroad is offset against gains abroad first, note 10),
 * then between the two kinds. What is left of a loss stays with the form it arose on.
 */
export function offsetCurrentLosses(
  forms: readonly { foreign: boolean; gain: number; loss: number }[],
): { offset: number; lossLeft: number }[] {
  const pools: LossPool[] = forms.map(({ foreign, gain, loss }) => ({
    foreign,
    gainLeft: gain,
    lossLeft: loss,
    offset: 0,
  }));
  const offsetWhere = (matches: (from: LossPool, against: LossPool) => boolean) => {
    for (const from of pools) {
      for (const against of pools) {
        if (matches(from, against)) {
          const amount = Math.min(from.lossLeft, against.gainLeft);
          from.lossLeft -= amount;
          against.gainLeft -= amount;
          against.offset += amount;
        }
      }
    }
  };
  offsetWhere((from, against) => from === against);
  offsetWhere((from, against) => from.foreign === against.foreign);
  offsetWhere(() => true);
  return pools.map(({ offset, lossLeft }) => ({ offset, lossLeft }));
}

const sumOf = <T>(items: readonly T[], amount: (item: T) => number | null) =>
  items.reduce((total, item) => total + (amount(item) ?? 0), 0);

const accountKey = ({ bank, branch, account }: SecuritiesAccount) => `${bank}-${branch}-${account}`;

export function buildForms1322(params: {
  sales: readonly Report1322Sale[];
  rules: { withholding: WithholdingRule; foreignAsset: ForeignAssetRule };
  overrides: CellOverrides;
  turnover: HalfTurnovers;
}): Form1322[] {
  const { rules, overrides, turnover } = params;
  // the form lists the sales in the order they were made
  const sales = [...params.sales].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  const salesByForm = Map.groupBy(sales, sale => formKeyOf(sale, rules, overrides));

  const drafts = FORM_1322_KEYS.filter(key => salesByForm.has(key)).map(key => {
    const formSales = salesByForm.get(key)!;
    const overridden: FormCell[] = [];
    const typed = <T>(field: FormCell, value: T | null, computed: T): T => {
      if (value == null) {
        return computed;
      }
      overridden.push(field);
      return value;
    };
    const amount = (field: FormCell, computed: number) => {
      overrides.noteComputed(formCellId(key, field), computed);
      return typed(field, overrides.number(formCellId(key, field)), computed);
    };
    /** An amount that nothing computes: 0 until a person types it */
    const typedAmount = (field: FormCell) =>
      typed(field, overrides.number(formCellId(key, field)), 0);
    const flag = (field: FormCell) =>
      typed(field, overrides.boolean(formCellId(key, field)), false);

    const rows = formSales.flatMap(sale =>
      sale.lots.map(lot => buildForm1325Row(sale, lot, overrides)),
    );
    const totalRealGain = sumOf(rows, row => row.realGain);
    return {
      key,
      formSales,
      overridden,
      amount,
      typedAmount,
      typed,
      flag,
      rows,
      totalRealGain,
      totalLoss: sumOf(rows, row => row.loss),
      gain: amount('13', totalRealGain),
      foreignAsset: key.startsWith('FOREIGN'),
    };
  });

  const offsets = offsetCurrentLosses(
    drafts.map(({ foreignAsset, gain, totalLoss }) => ({
      foreign: foreignAsset,
      gain,
      loss: totalLoss,
    })),
  );

  const salesTotals = salesTotalsOf(
    drafts.map(({ formSales }) => formSales),
    turnover,
  );

  return drafts.map((draft, index): Form1322 => {
    const { key, formSales, amount, typedAmount, flag, gain, foreignAsset } = draft;
    const { offset, lossLeft } = offsets[index]!;
    const period = key.slice(key.indexOf('-') + 1) as Form1322Period;
    const reit = flag('reit');
    const currentLossOffset = amount('33', offset);
    const carriedLossOffset = typedAmount('63');
    const otherCapitalLossOffset = typedAmount('85');
    const businessLossOffset = typedAmount('87');
    return {
      key,
      foreignAsset,
      period,
      transactionSymbol: reit ? 64 : period === 'WITHHELD' ? 60 : 65,
      soldToRelatedParty: flag('soldToRelatedParty'),
      boughtFromRelatedParty: flag('boughtFromRelatedParty'),
      reit,
      withholdingAccounts:
        period === 'WITHHELD'
          ? [
              ...new Map(
                formSales.map(sale => [accountKey(sale.account), sale.account] as const),
              ).values(),
            ]
          : [],
      forms867Count: draft.typed(
        'forms867Count',
        overrides.number(formCellId(key, 'forms867Count')),
        null,
      ),
      rows: draft.rows,
      totalRealGain: draft.totalRealGain,
      totalLoss: draft.totalLoss,
      gain,
      currentLossOffset,
      carriedLossOffset,
      otherCapitalLossOffset,
      businessLossOffset,
      taxableIncome:
        gain - currentLossOffset - carriedLossOffset - otherCapitalLossOffset - businessLossOffset,
      salesTotal: amount('56', salesTotals[index]!),
      lossesCarriedForward: amount('lossesCarriedForward', lossLeft),
      overridden: draft.overridden,
    };
  });
}
