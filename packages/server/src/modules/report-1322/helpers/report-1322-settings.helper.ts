import { changeTypedCells, type CellChange } from '../../reports/helpers/typed-cells.helper.js';
import { buildForms1322 } from './form-1322.helper.js';
import { cellKind, CellOverrides } from './report-1322-cells.helper.js';
import type { Report1322Input } from './report-1322-input.helper.js';
import { describeUnknownCell } from './report-1322-words.helper.js';
import type { Report1322Settings } from './report-1322.helper.js';

const MAX_OVERRIDES = 5000;

export type Report1322Change = {
  withholdingRule?: Report1322Settings['withholdingRule'] | null;
  foreignAssetRule?: Report1322Settings['foreignAssetRule'] | null;
  cells?: readonly CellChange[] | null;
};

/**
 * The stored settings with a change made to them; refuses a cell or a value the forms don't have.
 * Each typed value is stored with what it covers (`changeTypedCells`), so that a later change of
 * that figure, by a trade or by another typed value, can be told.
 */
export function applyReport1322Change(
  stored: Report1322Settings,
  change: Report1322Change,
  input: Pick<Report1322Input, 'sales' | 'turnover'>,
): Report1322Settings {
  const withholdingRule = change.withholdingRule ?? stored.withholdingRule;
  const foreignAssetRule = change.foreignAssetRule ?? stored.foreignAssetRule;
  const cellOverrides = changeTypedCells({
    stored: stored.cellOverrides,
    cells: change.cells ?? [],
    kindOf: cellKind,
    describeUnknownCell,
    limit: {
      count: MAX_OVERRIDES,
      message: `A year of forms 1322 and 1325 takes up to ${MAX_OVERRIDES} typed values`,
    },
    compute: values => {
      const overrides = new CellOverrides(values);
      buildForms1322({
        sales: input.sales,
        turnover: input.turnover,
        rules: { withholding: withholdingRule, foreignAsset: foreignAssetRule },
        overrides,
      });
      return overrides;
    },
  });
  return { withholdingRule, foreignAssetRule, cellOverrides };
}
