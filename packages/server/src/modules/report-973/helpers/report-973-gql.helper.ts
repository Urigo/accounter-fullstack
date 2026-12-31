import type {
  Report973Part as GqlPart,
  Report973,
  Report973Cell,
  Report973PartBColumn,
  Report973PartC,
  Report973PartDLocation,
  Report973PartFColumn,
  Report973PartStatus,
  Report973RegimeCode,
  Report973RndClassificationSource,
} from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  BenefitedIntangibleAssetKind,
  BenefitedIntangibleAssetProto,
} from '../../tax-incentives/types.js';
import {
  ELIGIBILITY_TEST_IDS,
  FORM_973_PARTS,
  FORM_LAYOUTS,
  PART_A_CELLS,
  PART_B_COLUMN_LABELS,
  PART_B_COLUMNS,
  PART_B_FORM_COLUMNS,
  PART_B_ROW_LABELS,
  PART_B_ROWS,
  PART_B_YEAR_OFFSETS,
  PART_D_CROSSED_CELLS,
  PART_E_ROW_LABELS,
  PART_E_ROWS,
  PART_F_ALLOWED_COLUMNS,
  PART_F_COLUMN_LABELS,
  PART_F_COLUMNS,
  PART_F_ROWS,
  partBCellId,
  partFCellId,
  partFTotalCellId,
  type CellDefinition,
  type Form973Cell,
  type Form973LayoutVersion,
  type Form973Part,
  type PartBColumn,
  type PartFColumn,
} from '../domain/index.js';
import type { Report973Result } from './report-973-input.helper.js';

/**
 * The GraphQL report without its `owner`, which the resolver loads. Part C's assets are the
 * module's own proto (codegen maps `BenefitedIntangibleAsset` to it).
 */
export type Report973Parent = Omit<Report973, 'owner' | 'partC'> & {
  partC: Omit<Report973PartC, 'activeAssets'> & {
    activeAssets: readonly BenefitedIntangibleAssetProto[];
  };
};

function textOf(value: number | string | null): string | null {
  return value === null ? null : String(value);
}

/**
 * One domain cell as `Report973Cell`. The layout supplies what the domain cell does not carry (the
 * label, the footnote, the kind and the options). A number goes in `numberValue`, a text in
 * `textValue`; the computed value follows the same split.
 */
export function mapCell(
  reportId: string,
  cell: Form973Cell,
  definitions: ReadonlyMap<string, CellDefinition>,
): Report973Cell {
  const definition = definitions.get(cell.id);
  if (!definition) {
    // the form builds its cells from the layout: a cell with no definition is a bug, not data
    throw new Error(`Form 973 cell ${cell.id} has no layout definition`);
  }
  const split = (value: number | string | null) => ({
    number: typeof value === 'number' ? value : null,
    text: typeof value === 'string' ? value : null,
  });
  const value = split(cell.value);
  const computed = split(cell.computedValue);
  return {
    id: `${reportId}:cell:${cell.id}`,
    cellId: cell.id,
    part: definition.part as GqlPart,
    label: definition.label,
    footnote: definition.footnote ?? null,
    kind: definition.kind.toUpperCase() as Report973Cell['kind'],
    options: definition.options ? [...definition.options] : null,
    unit: definition.unit ?? null,
    numberValue: value.number,
    textValue: value.text,
    source: cell.source,
    computedNumberValue: computed.number,
    computedTextValue: computed.text,
  };
}

/**
 * The Part F cells with the blank ones of the form matrix filled in, in print order: each row by the
 * columns the paper form has for it, then a total per column. The domain builds only the cells that
 * hold something; a client draws the grid, so it gets every cell, with its layout label. A filled
 * cell outside the matrix (a value in a crossed-out column) is kept. A year without a layout has
 * no cells at all.
 */
function withBlankPartFCells(cells: readonly Form973Cell[], hasLayout: boolean): Form973Cell[] {
  if (!hasLayout) {
    return [...cells];
  }
  const byId = new Map(cells.map(cell => [cell.id, cell]));
  const blank = (id: string): Form973Cell => ({
    id,
    value: null,
    source: 'COMPUTED',
    computedValue: null,
  });
  const result: Form973Cell[] = [];
  for (const row of PART_F_ROWS) {
    for (const column of PART_F_COLUMNS) {
      const id = partFCellId(row, column);
      const found = byId.get(id);
      if (found) {
        result.push(found);
      } else if (PART_F_ALLOWED_COLUMNS[row].includes(column)) {
        result.push(blank(id));
      }
    }
  }
  for (const column of PART_F_COLUMNS) {
    const id = partFTotalCellId(column);
    result.push(byId.get(id) ?? blank(id));
  }
  return result;
}

/** The GraphQL enum value of a Part B column: `yMinus4` is `Y_MINUS_4`. */
const GQL_PART_B_COLUMNS: Readonly<Record<PartBColumn, Report973PartBColumn>> = {
  yMinus4: 'Y_MINUS_4',
  yMinus3: 'Y_MINUS_3',
  yMinus2: 'Y_MINUS_2',
  yMinus1: 'Y_MINUS_1',
  year: 'YEAR',
  avg: 'AVG',
};

/**
 * Part B for the GraphQL report: the domain builds every open cell of the grid (blank or not), so
 * the cells go out as they are. The grid itself (the headings, and the columns each row leaves
 * open) comes from the layout, like Part F's `formColumns`: a client crosses out a cell of a row
 * that is not in its `formColumns`. `null` when Part B was not computed.
 */
function mapPartB(
  reportId: string,
  form: Report973Result['form'],
  cells: (list: readonly Form973Cell[]) => Report973Cell[],
): Report973Parent['partB'] {
  if (form.partB === null) {
    return null;
  }
  const id = `${reportId}:part-b`;
  const { eligibility } = form.partB;
  return {
    id,
    columns: PART_B_COLUMNS.map(column => ({
      id: `${id}:column:${column}`,
      column: GQL_PART_B_COLUMNS[column],
      label: PART_B_COLUMN_LABELS[column],
      year: column === 'avg' ? null : form.taxYear + PART_B_YEAR_OFFSETS[column],
    })),
    rows: PART_B_ROWS.map(row => ({
      id: `${id}:row:${row}`,
      row,
      label: PART_B_ROW_LABELS[row],
      formColumns: PART_B_FORM_COLUMNS[row].map(column => GQL_PART_B_COLUMNS[column]),
      cellIds: PART_B_FORM_COLUMNS[row].map(column => partBCellId(row, column)),
    })),
    cells: cells(form.parts.B),
    eligibility: {
      id: `${id}:eligibility`,
      status: eligibility.status,
      eligibleBy: eligibility.eligibleBy,
      tests: ELIGIBILITY_TEST_IDS.map(test => ({
        id: `${id}:test:${test}`,
        test,
        status: eligibility.tests[test].status,
        detail: eligibility.tests[test].detail,
      })),
    },
  };
}

/** The GraphQL enum value of a Part F column: `c7_5` is `C7_5`. */
function toGqlColumn(column: PartFColumn): Report973PartFColumn {
  return column.toUpperCase() as Report973PartFColumn;
}

/**
 * Issue keys that do not depend on the order of the list: the rule, the path and the position among
 * the issues of that rule and path (`<ruleId>:<path or ->:<n>`), so an issue keeps its ID across
 * refetches while others come and go.
 */
function issueIds(
  issues: Report973Result['issues'],
): { issue: Report973Result['issues'][number]; key: string }[] {
  const seen = new Map<string, number>();
  return issues.map(issue => {
    const base = `${issue.ruleId}:${issue.path ?? '-'}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { issue, key: `${base}:${n}` };
  });
}

/** The form's cells of a layout version, by ID. */
function definitionsOf(version: Form973LayoutVersion | null): Map<string, CellDefinition> {
  return new Map(version === null ? [] : FORM_LAYOUTS[version].cells.map(cell => [cell.id, cell]));
}

/**
 * Maps the assembled report onto the GraphQL `Report973` (minus `owner`). Pure: every ID is derived
 * from the owner and the year, so the same report always has the same IDs.
 */
export function mapReport973Result(
  result: Report973Result,
  { ownerId, year }: { ownerId: string; year: number },
): Report973Parent {
  const { form } = result;
  const id = `form-973:${ownerId}:${year}`;
  const definitions = definitionsOf(form.version);
  const cells = (list: readonly Form973Cell[]) => list.map(cell => mapCell(id, cell, definitions));
  const valueOf = (cellId: string) =>
    textOf(form.parts.A.find(cell => cell.id === cellId)?.value ?? null);

  return {
    id,
    year,
    required: result.required,
    regimeCodes: result.regimeCodes as Report973RegimeCode[],
    version: form.version,
    applicableParts: FORM_973_PARTS.map(part => ({
      id: `${id}:part:${part}`,
      part: part as Form973Part,
      status: form.applicableParts.parts[part] as Report973PartStatus,
    })),
    partFRows: PART_F_ROWS.map(row => ({
      id: `${id}:part-f-row:${row}`,
      row,
      status: form.applicableParts.partFRows[row] as Report973PartStatus,
      formColumns: PART_F_ALLOWED_COLUMNS[row].map(column => toGqlColumn(column)),
      allowedColumns: result.allowedColumns[row].map(column => toGqlColumn(column)),
    })),
    header: {
      id: `${id}:header`,
      companyName: valueOf(PART_A_CELLS.companyName),
      fileNumber: valueOf(PART_A_CELLS.fileNumber),
      address: valueOf(PART_A_CELLS.address),
      assessingOffice: valueOf(PART_A_CELLS.assessingOffice),
      incorporationDate: valueOf(PART_A_CELLS.incorporationDate),
    },
    partA: cells(form.parts.A),
    partB: mapPartB(id, form, cells),
    partE: {
      id: `${id}:part-e`,
      effectiveBaselineSourceYear: result.effectiveBaselineSourceYear,
      cells: cells(form.parts.E),
      rows: form.partE
        ? PART_E_ROWS.map(row => ({
            id: `${id}:part-e-row:${row}`,
            row,
            label: PART_E_ROW_LABELS[row],
            ...form.partE![row],
          }))
        : [],
    },
    partC: {
      id: `${id}:part-c`,
      cells: cells(form.parts.C),
      activeAssets: form.activeAssets.map((asset): BenefitedIntangibleAssetProto => ({
        ...asset,
        ownerId,
        // the domain keeps its own plain-string vocabulary; the values are the loader's
        kind: asset.kind as BenefitedIntangibleAssetKind,
        developmentStartDate: asset.developmentStartDate as TimelessDateString,
      })),
    },
    partD: {
      id: `${id}:part-d`,
      cells: cells(form.parts.D),
      crossedCellIds: form.partD ? [...PART_D_CROSSED_CELLS] : [],
      nexusRatio: form.partD?.nexusRatio ?? null,
      qualifyingRd: form.partD?.qualifyingRd ?? null,
      totalRd: form.partD?.totalRd ?? null,
      startDate: (form.partD?.startDate ?? null) as TimelessDateString | null,
      classification: (form.partD?.classification ?? []).map(row => ({
        ...row,
        id: `${id}:part-d-row:${row.id}`,
        location: row.location as Report973PartDLocation,
        source: row.source as Report973RndClassificationSource,
      })),
    },
    partF: {
      id: `${id}:part-f`,
      cells: cells(withBlankPartFCells(form.parts.F, form.version !== null)),
      totals: form.partF
        ? PART_F_COLUMNS.flatMap(column => {
            const amount = form.partF!.totals[column];
            return amount === undefined
              ? []
              : [
                  {
                    id: `${id}:part-f-total:${column}`,
                    cellId: partFTotalCellId(column),
                    column: toGqlColumn(column),
                    label: PART_F_COLUMN_LABELS[column],
                    amount,
                  },
                ];
          })
        : [],
      // nothing to show without books, unless a person placed something
      grandTotal:
        form.partF && (result.books === 'LOADED' || Object.keys(form.partF.totals).length > 0)
          ? form.partF.grandTotal
          : null,
    },
    declaration: cells(form.parts.DECLARATION),
    booksStatus: result.books,
    reconciliation: result.reconciliation
      ? {
          id: `${id}:reconciliation`,
          booksTotal: result.reconciliation.expected,
          formTotal: result.reconciliation.expected + result.reconciliation.difference,
          difference: result.reconciliation.difference,
          withinTolerance: result.reconciliation.withinTolerance,
          skipped: result.reconciliation.skipped,
        }
      : null,
    issues: issueIds(result.issues).map(({ issue, key }) => ({
      id: `${id}:issue:${key}`,
      ruleId: issue.ruleId,
      severity: issue.severity,
      message: issue.message,
      path: issue.path ?? null,
      part: (issue.part ?? null) as GqlPart | null,
    })),
  };
}
