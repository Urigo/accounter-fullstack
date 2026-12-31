import { GraphQLError } from 'graphql';
import { buildForms1322 } from './form-1322.helper.js';
import {
  cellKind,
  CellOverrides,
  NOTHING_REPLACED,
  parseCellValue,
  type Report1322CellKind,
} from './report-1322-cells.helper.js';
import type { Report1322Input } from './report-1322-input.helper.js';
import type { Report1322Settings } from './report-1322.helper.js';

/** More typed values than this in a year are a mistake of the client, not of a person typing */
const MAX_OVERRIDES = 5000;

export type Report1322Change = {
  withholdingRule?: Report1322Settings['withholdingRule'] | null;
  foreignAssetRule?: Report1322Settings['foreignAssetRule'] | null;
  /** The cells to change: a text to type over a cell, null to go back to its computed value */
  cells?: readonly { cellId: string; value?: string | null }[] | null;
};

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

function refusedValue(kind: Report1322CellKind, value: string): GraphQLError {
  switch (kind) {
    case 'AMOUNT':
      return badInput(`"${value}" is not an amount: type whole shekels, with no minus sign`);
    case 'COUNT':
      return badInput(`"${value}" is not a count: type a whole number up to 999`);
    case 'RATIO':
      return badInput(`"${value}" is not an index ratio: type a number of 1 or more, such as 1.05`);
    case 'DATE':
      return badInput(`"${value}" is not a date: type it as YYYY-MM-DD`);
    case 'BOOLEAN':
      return badInput(`"${value}" is not an answer: send true or false`);
  }
}

/**
 * The stored settings with a change made to them; refuses a cell or a value the forms don't have.
 * Each value typed now is stored with what its cell comes to without it, so that a later change of
 * that figure, by a trade or by another typed value, can be told. Typing a value again confirms it.
 */
export function applyReport1322Change(
  stored: Report1322Settings,
  change: Report1322Change,
  input: Pick<Report1322Input, 'sales' | 'turnover'>,
): Report1322Settings {
  const cellOverrides = { ...stored.cellOverrides };
  const typedNow: string[] = [];
  for (const { cellId, value } of change.cells ?? []) {
    const kind = cellKind(cellId);
    if (!kind) {
      throw badInput(`Forms 1322 and 1325 have no cell "${cellId}"`);
    }
    if (value == null) {
      delete cellOverrides[cellId];
      continue;
    }
    const parsed = parseCellValue(kind, value);
    if (parsed == null) {
      throw refusedValue(kind, value);
    }
    cellOverrides[cellId] = { value: String(parsed), replaced: NOTHING_REPLACED };
    typedNow.push(cellId);
  }
  if (Object.keys(cellOverrides).length > MAX_OVERRIDES) {
    throw badInput(`A year of forms 1322 and 1325 takes up to ${MAX_OVERRIDES} typed values`);
  }
  const withholdingRule = change.withholdingRule ?? stored.withholdingRule;
  const foreignAssetRule = change.foreignAssetRule ?? stored.foreignAssetRule;
  if (typedNow.length > 0) {
    // what a cell comes to can depend on the other cells, those typed now included
    const overrides = new CellOverrides(cellOverrides);
    buildForms1322({
      sales: input.sales,
      turnover: input.turnover,
      rules: { withholding: withholdingRule, foreignAsset: foreignAssetRule },
      overrides,
    });
    for (const cellId of typedNow) {
      const { value } = cellOverrides[cellId]!;
      cellOverrides[cellId] = { value, replaced: overrides.computedOf(cellId) };
    }
  }
  return { withholdingRule, foreignAssetRule, cellOverrides };
}
