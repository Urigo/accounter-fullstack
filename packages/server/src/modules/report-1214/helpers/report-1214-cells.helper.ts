import type { TaxFormCellState } from '../../tax-forms/helpers/tax-form-cells.helper.js';
import type { Report1214BuildResult, Report1214ProfileProto } from '../types.js';
import {
  assembleReport1214Input,
  REPORT_1214_MAPPING_RULES,
  type AssembleReport1214InputParams,
} from './report-1214-input.helper.js';
import { SHARED_PLACEHOLDER_ID_NUMBERS } from './shareholders.helper.js';

const isPhone = (value: object): value is { prefix: string; number: string } =>
  'prefix' in value && 'number' in value;

/** The filled-in values under `value` as text, by the path the validation issues name them with */
function addCells(cells: Map<string, string>, path: string, value: unknown): void {
  if (value === null || value === undefined || value === '') {
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      addCells(cells, `${path}[${index}]`, item);
    }
  } else if (typeof value !== 'object') {
    cells.set(path, String(value));
  } else if (isPhone(value)) {
    cells.set(path, `${value.prefix}-${value.number}`);
  } else {
    for (const [key, item] of Object.entries(value)) {
      const child = path === 'amounts' ? `amounts["${key}"]` : `${path}.${key}`;
      addCells(cells, path === '' ? key : child, item);
    }
  }
}

/** The cells of a built report. An answer nobody gave is empty, though the input holds a filler */
function cellsOf({ input, mappingIssues }: Report1214BuildResult): Map<string, string> {
  const cells = new Map<string, string>();
  addCells(cells, '', input);
  for (const { ruleId, path } of mappingIssues) {
    if (ruleId === REPORT_1214_MAPPING_RULES.declarationMissing) {
      cells.delete(path);
    }
  }
  return cells;
}

/** What a person stored for the year, by the same paths: what is stored is typed, 0 and no included */
function typedCells({
  profile,
  shareholders,
}: Pick<AssembleReport1214InputParams, 'profile' | 'shareholders'>): Set<string> {
  const { ownerId: _owner, year: _year, updatedAt: _at, amountOverrides, ...blocks } = profile;
  const cells = new Map<string, string>();
  addCells(cells, '', { ...blocks, amounts: amountOverrides });
  for (const [index, shareholder] of shareholders.entries()) {
    const {
      id: _id,
      ownerId: _of,
      year: _in,
      businessId: _b,
      sortOrder: _s,
      ...typed
    } = shareholder;
    addCells(cells, `shareholders[${index}]`, typed);
  }
  return new Set(cells.keys());
}

/** The profile blocks that something else fills in when they are empty */
const EMPTY_BLOCKS = {
  company: { company: {} },
  declarations: { declarations: {} },
  amounts: { amountOverrides: {} },
} satisfies Record<string, Partial<Report1214ProfileProto>>;

/**
 * What the report would hold in the typed cells had nobody typed in them. One block is emptied at a
 * time, because the blocks feed each other: declaration 834 follows the turnover of code 094, typed
 * or not.
 */
function computedCells(params: AssembleReport1214InputParams): Map<string, string> {
  const computed = new Map<string, string>();
  const take = (block: string, changed: Partial<AssembleReport1214InputParams>) => {
    for (const [path, value] of cellsOf(assembleReport1214Input({ ...params, ...changed }))) {
      if (path.startsWith(block)) {
        computed.set(path, value);
      }
    }
  };
  for (const [block, empty] of Object.entries(EMPTY_BLOCKS)) {
    take(block, { profile: { ...params.profile, ...empty } });
  }
  take('shareholders', {
    shareholders: params.shareholders.map(shareholder => ({
      ...shareholder,
      salaryMonths1To9: null,
      salaryMonths10To12: null,
    })),
  });
  return computed;
}

/** A shareholder's details that only a person gives: nothing is computed for them */
const isShareholderDetail = (path: string) =>
  path.startsWith('shareholders[') && !path.includes('.salaryMonths');

/**
 * What names each shareholder in the cell ids: the ID number, so that the cells of a row stay its
 * own when another one is removed or moved. Several shareholders may share a placeholder number,
 * and have their name after it, then a count.
 */
function shareholderKeys(shareholders: AssembleReport1214InputParams['shareholders']): string[] {
  const seen = new Map<string, number>();
  return shareholders.map(({ idNumber, fullName }) => {
    const key = SHARED_PLACEHOLDER_ID_NUMBERS.has(idNumber) ? `${idNumber} ${fullName}` : idNumber;
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? key : `${key} ${count}`;
  });
}

/** Every filled-in cell of the year's form 1214, with what is typed and what is computed */
export function report1214Cells(
  params: AssembleReport1214InputParams,
  built: Report1214BuildResult,
): TaxFormCellState[] {
  const typed = typedCells(params);
  const computed = computedCells(params);
  const keys = shareholderKeys(params.shareholders);
  const idOf = (path: string) =>
    path.replace(/^shareholders\[(\d+)\]/, (_, index) => `shareholders[${keys[Number(index)]}]`);
  return [...cellsOf(built)].map(([path, value]) =>
    typed.has(path)
      ? {
          cellId: idOf(path),
          value,
          computed: isShareholderDetail(path) ? null : (computed.get(path) ?? null),
          typed: true,
        }
      : { cellId: idOf(path), value, computed: value, typed: false },
  );
}
