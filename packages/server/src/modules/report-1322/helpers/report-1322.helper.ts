import type { TimelessDateString } from '../../../shared/types/index.js';
import type { TypedCell } from '../../reports/helpers/typed-cells.helper.js';
import {
  buildForms1322,
  type ForeignAssetRule,
  type Form1322,
  type Report1322Sale,
  type WithholdingRule,
} from './form-1322.helper.js';
import type { Form1325Row } from './form-1325.helper.js';
import { CellOverrides, partsOfCellId, saleCellId } from './report-1322-cells.helper.js';
import type { Report1322Input } from './report-1322-input.helper.js';
import {
  describeChange,
  describeForm,
  describeGainTotal,
  describeLine,
  describeNoIndex,
  describeOldIndex,
} from './report-1322-words.helper.js';

/*
 * The forms 1322 of a year with their form 1325 lines, and what a person has to look at before
 * they are filed.
 */

/** What a person chose for a year; the rest is computed */
export type Report1322Settings = {
  withholdingRule: WithholdingRule;
  foreignAssetRule: ForeignAssetRule;
  /** Typed values by cell id, each with what it was typed over (`report-1322-cells.helper.ts`) */
  cellOverrides: Record<string, TypedCell>;
};

export const DEFAULT_REPORT_1322_SETTINGS: Report1322Settings = {
  withholdingRule: 'BY_SALE',
  foreignAssetRule: 'BY_ISSUER',
  cellOverrides: {},
};

/** The check whose details are the ids of the typed cells that nothing uses */
const UNUSED_VALUES_CHECK = 'unused-values';

export const unusedCellsOf = ({ checks }: Pick<Report1322Model, 'checks'>): string[] =>
  checks.find(check => check.key === UNUSED_VALUES_CHECK)?.details ?? [];

export type Report1322Check = {
  key: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  message: string;
  details: string[];
};

export type Report1322Company = { name: string; taxFileNumber: string | null };

export type Report1322Model = {
  version: 1;
  ownerId: string;
  year: number;
  company: Report1322Company;
  settings: Pick<Report1322Settings, 'withholdingRule' | 'foreignAssetRule'>;
  /** The corporate tax rate of the year, in percent */
  taxRate: number | null;
  forms: Form1322[];
  /** The forms' fields 56 together: form 1214 code 029 */
  salesTotal: number;
  /** The year's turnover Accounter fills code 029 with */
  annualTurnover: number;
  /** The sales left out of the forms and of the turnover: their securities are marked as not traded */
  nonTraded: {
    saleCount: number;
    turnover: number;
    /** Their gains less their losses, before commissions: the tax report still has them */
    result: number;
  };
  /** The forms' losses left to carry forward, together */
  lossesCarriedForward: number;
  /** The typed values whose cell now comes to something else than when they were typed */
  changedCells: { cellId: string; value: string }[];
  checks: Report1322Check[];
};

/** Securities bought before this day go on form 1326, not on form 1325 */
const FORM_1326_BEFORE: TimelessDateString = '2006-01-01';
/** The accounts form 1322 has room for in part ב */
const MAX_WITHHOLDING_ACCOUNTS = 4;

const sumOf = <T>(items: readonly T[], amount: (item: T) => number) =>
  items.reduce((total, item) => total + amount(item), 0);

export function buildReport1322(params: {
  ownerId: string;
  year: number;
  company: Report1322Company;
  taxRate: number | null;
  settings: Report1322Settings;
  input: Report1322Input;
}): Report1322Model {
  const { ownerId, year, company, taxRate, settings, input } = params;
  const overrides = new CellOverrides(settings.cellOverrides);
  const forms = buildForms1322({
    sales: input.sales,
    rules: { withholding: settings.withholdingRule, foreignAsset: settings.foreignAssetRule },
    overrides,
    turnover: input.turnover,
  });
  const salesTotal = sumOf(forms, form => form.salesTotal);
  const annualTurnover = input.turnover.total;
  return {
    version: 1,
    ownerId,
    year,
    company,
    settings: {
      withholdingRule: settings.withholdingRule,
      foreignAssetRule: settings.foreignAssetRule,
    },
    taxRate,
    forms,
    salesTotal,
    annualTurnover,
    nonTraded: {
      saleCount: input.turnover.nonTradedSales.length,
      turnover: input.turnover.nonTradedTotal,
      result: Math.round(sumOf(input.turnover.nonTradedSales, sale => sale.nominalGain ?? 0)) || 0,
    },
    lossesCarriedForward: sumOf(forms, form => form.lossesCarriedForward),
    changedCells: overrides
      .changedCells()
      .map(({ cellId, typed }) => ({ cellId, value: typed.value })),
    checks: checksOf({ input, forms, settings, overrides, salesTotal, annualTurnover }),
  };
}

/** The line, the sale or the form a cell is of, in words */
function placeOfCell(
  cellId: string,
  rowsById: ReadonlyMap<string, Form1325Row>,
  salesById: ReadonlyMap<string, Report1322Sale>,
): string {
  const { scope, item } = partsOfCellId(cellId);
  if (scope === 'form') {
    return describeForm(item);
  }
  const row = scope === 'row' ? rowsById.get(item) : undefined;
  const sale = salesById.get(item);
  return row ? describeLine(row) : sale ? `${sale.security}, ${sale.date}` : item;
}

function checksOf(params: {
  input: Report1322Input;
  forms: readonly Form1322[];
  settings: Report1322Settings;
  overrides: CellOverrides;
  salesTotal: number;
  annualTurnover: number;
}): Report1322Check[] {
  const { input, forms, settings, overrides, salesTotal, annualTurnover } = params;
  const rows = forms.flatMap(form => form.rows);
  const salesById = new Map(input.sales.map(sale => [sale.id, sale]));
  const labelOfSale = (sale: Pick<Report1322Sale, 'security' | 'date'>) =>
    `${sale.security}, ${sale.date}`;
  const rowsById = new Map(rows.map(row => [row.id, row]));
  const unindexed = new Set(input.unindexedLotIds);
  const labelsOfSales = (ids: readonly string[]) =>
    ids.flatMap(id => {
      const sale = salesById.get(id);
      return sale ? [labelOfSale(sale)] : [];
    });
  /** A check that fails when anything is listed */
  const listCheck = (
    key: string,
    details: string[],
    outcomes: { pass: { message: string }; fail: { message: string } },
    status: 'FAIL' | 'INFO' = 'FAIL',
  ): Report1322Check =>
    details.length === 0
      ? { key, status: 'PASS', message: outcomes.pass.message, details }
      : { key, status, message: outcomes.fail.message, details };

  const reasons = new Map(input.incomplete.map(({ saleId, reason }) => [saleId, reason]));
  const dividendSales = new Set(input.dividendSaleIds);
  const lossesOffset = sumOf(forms, form => form.currentLossOffset);
  const lossesLeft = sumOf(forms, form => form.lossesCarriedForward);
  const totalLoss = sumOf(forms, form => form.totalLoss);

  const withholdingIssues: string[] = [];
  for (const form of forms) {
    if (form.period !== 'WITHHELD') {
      continue;
    }
    if (form.forms867Count == null) {
      withholdingIssues.push(
        'The number of forms 867 attached to a form of sales with withheld tax is not typed',
      );
    }
    if (form.withholdingAccounts.length > MAX_WITHHOLDING_ACCOUNTS) {
      withholdingIssues.push(
        'Tax was withheld in more than four accounts, and form 1322 has room for four',
      );
    }
  }

  return [
    {
      key: 'accountant-answers',
      status: 'INFO',
      message:
        'These figures wait for the accountant to confirm how commissions, withheld tax and foreign securities are treated. Do not file them before that',
      details: [],
    },
    listCheck(
      'sales-read',
      input.turnover.issues.map(issue => issue.message),
      {
        pass: { message: "Nothing shows that sales of the year are missing or can't be priced" },
        fail: { message: 'The sales of the year may not be complete' },
      },
    ),
    listCheck(
      'rows-complete',
      rows
        .filter(row => row.realGain == null || row.loss == null)
        .map(row =>
          unindexed.has(row.id)
            ? describeNoIndex(row)
            : (reasons.get(row.saleId) ?? describeLine(row)),
        ),
      {
        pass: {
          message: 'Every line of form 1325 has its purchase, its index and its gain or loss',
        },
        fail: {
          message:
            'Some lines of form 1325 have no gain or loss, so the totals leave them out. Type the missing figures',
        },
      },
    ),
    listCheck(
      'index-known',
      input.outdatedIndexes.flatMap(({ lotId, missingMonths }) => {
        const row = rowsById.get(lotId);
        return row && !row.overridden.includes('indexRatio')
          ? [describeOldIndex(row, missingMonths)]
          : [];
      }),
      {
        pass: { message: 'Every line is linked by the indexes known on its days' },
        fail: {
          message:
            'These lines are linked by an older index than the one known on the day of purchase or sale, because Accounter lacks the index of some months. Bring in the missing months, or type the index ratio',
        },
      },
    ),
    listCheck(
      'changed-values',
      overrides
        .changedCells()
        .map(change => describeChange(placeOfCell(change.cellId, rowsById, salesById), change)),
      {
        pass: { message: 'No typed value covers a figure that has changed since it was typed' },
        fail: {
          message:
            'The figures under these typed values have changed since they were typed, for example because of a new trade. The typed values are still used. Keep them only if they are still right, or go back to the computed ones',
        },
      },
    ),
    listCheck(
      'gain-total',
      forms.filter(form => form.gain !== form.totalRealGain).map(describeGainTotal),
      {
        pass: { message: 'The gain of each form (field 13) is the total of its lines' },
        fail: { message: 'A typed gain (field 13) is not the total of the lines of its form' },
      },
    ),
    salesTotal === annualTurnover
      ? {
          key: 'turnover',
          status: 'PASS',
          message: "The sales of the forms (field 56) come to the year's securities turnover",
          details: [],
        }
      : {
          key: 'turnover',
          status: 'FAIL',
          message: `The sales of the forms (field 56) come to ${salesTotal}, but the year's securities turnover, which form 1214 code 029 takes, is ${annualTurnover}. A value typed in field 56 does not change code 029: type it in the 1214 profile too, or go back to the computed field 56`,
          details: [],
        },
    lossesOffset + lossesLeft === totalLoss && forms.every(form => form.taxableIncome >= 0)
      ? {
          key: 'losses',
          status: 'PASS',
          message:
            "The year's losses are either offset or carried forward, and no line 6 is negative",
          details: [],
        }
      : {
          key: 'losses',
          status: 'FAIL',
          message:
            "The losses offset (field 33) and carried forward do not come to the year's losses, or the offsets of a form are more than its gain",
          details: [],
        },
    listCheck(
      'dividends-before-loss',
      rows
        .filter(
          row =>
            (row.loss ?? 0) > 0 &&
            dividendSales.has(row.saleId) &&
            !row.overridden.includes('loss'),
        )
        .map(describeLine),
      {
        pass: {
          message: 'No loss is on a security that paid a dividend in the 24 months before its sale',
        },
        fail: {
          message:
            'These losses must be reduced by the dividends of the 24 months before the sale (section 94C). Type the reduced loss',
        },
      },
    ),
    listCheck(
      'issuer-country',
      settings.foreignAssetRule === 'BY_ISSUER'
        ? input.sales
            .filter(
              sale =>
                sale.foreignIssuer == null &&
                overrides.boolean(saleCellId(sale.id, 'foreignAsset')) == null,
            )
            .map(labelOfSale)
        : [],
      {
        pass: { message: 'It is known for every sale whether the security is foreign' },
        fail: {
          message:
            "The bank does not give the country of these securities' issuers, so they are taken as Israeli",
        },
      },
    ),
    listCheck(
      'bought-before-2006',
      rows
        .filter(row => row.purchaseDate != null && row.purchaseDate < FORM_1326_BEFORE)
        .map(describeLine),
      {
        pass: { message: 'No security sold in the year was bought before 2006' },
        fail: {
          message:
            'These securities were bought before 2006. They may belong on form 1326, which Accounter does not produce',
        },
      },
    ),
    listCheck(
      'not-traded',
      input.turnover.nonTradedSales.map(
        ({ security, tradeDate, consideration }) =>
          `${labelOfSale({ security, date: tradeDate })}: ${Math.round(consideration)}`,
      ),
      {
        pass: { message: 'No sale is of a security marked as not traded' },
        fail: {
          message:
            "These sales are left out of the forms and of form 1214 code 029, which are only for traded securities: their securities are marked as Long-Term Investments. If a security is traded, mark it as Marketable on the security's page",
        },
      },
      'INFO',
    ),
    listCheck('tradability-known', labelsOfSales(input.unmarkedSaleIds), {
      pass: { message: 'Every security on the forms is set up as a traded one' },
      fail: {
        message:
          'These securities are not set up in Accounter, so nothing says whether they are traded. Their sales are counted',
      },
    }),
    listCheck('purchase-commissions', labelsOfSales(input.missingCommissionSaleIds), {
      pass: { message: 'The commissions of all the purchases are known' },
      fail: {
        message:
          'The commission of a purchase behind these sales could not be worked out, so their original price leaves it out',
      },
    }),
    listCheck('withholding-forms', withholdingIssues, {
      pass: { message: 'The accounts tax was withheld in and their forms 867 are stated' },
      fail: { message: 'The details of the withheld tax are not complete' },
    }),
    listCheck(
      'foreign-tax',
      labelsOfSales(input.foreignTaxSaleIds),
      {
        pass: { message: 'No foreign tax was withheld on the sales' },
        fail: {
          message: 'Foreign tax was withheld on these sales. It is credited on form 1323, not here',
        },
      },
      'INFO',
    ),
    // last: every other check and form has by now read the typed values it uses
    listCheck(UNUSED_VALUES_CHECK, overrides.unusedCellIds(), {
      pass: { message: 'Every typed value is used' },
      fail: {
        message:
          'Some typed values belong to a line or a form that no longer exists, so they are not used',
      },
    }),
  ];
}
