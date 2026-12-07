import type {
  Report973Part as GqlPart,
  Report973,
  Report973Cell,
  Report973PartFColumn,
  Report973PartStatus,
  Report973RegimeCode,
} from '../../../__generated__/types.js';
import {
  FORM_973_PARTS,
  FORM_LAYOUTS,
  PART_A_CELLS,
  PART_E_ROW_LABELS,
  PART_E_ROWS,
  PART_F_COLUMN_LABELS,
  PART_F_COLUMNS,
  PART_F_ROWS,
  type CellDefinition,
  type Form973Cell,
  type Form973LayoutVersion,
  type Form973Part,
} from '../domain/index.js';
import type { Report973Result } from './report-973-input.helper.js';

/** The GraphQL report without its `owner`, which the resolver loads. */
export type Report973Parent = Omit<Report973, 'owner'>;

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
  const split = (value: number | string | null) => ({
    number: typeof value === 'number' ? value : null,
    text: typeof value === 'string' ? value : null,
  });
  const value = split(cell.value);
  const computed = split(cell.computedValue);
  return {
    id: `${reportId}:cell:${cell.id}`,
    cellId: cell.id,
    // a cell of a built form always has a definition: the form builds its cells from the layout
    part: (definition?.part ?? 'A') as GqlPart,
    label: definition?.label ?? cell.id,
    footnote: definition?.footnote ?? null,
    kind: (definition?.kind ?? 'text').toUpperCase() as Report973Cell['kind'],
    options: definition?.options ? [...definition.options] : null,
    unit: definition?.unit ?? null,
    numberValue: value.number,
    textValue: value.text,
    source: cell.source,
    computedNumberValue: computed.number,
    computedTextValue: computed.text,
  };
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
    partE: {
      id: `${id}:part-e`,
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
    partF: {
      id: `${id}:part-f`,
      cells: cells(form.parts.F),
      totals: form.partF
        ? PART_F_COLUMNS.flatMap(column => {
            const amount = form.partF!.totals[column];
            return amount === undefined
              ? []
              : [
                  {
                    id: `${id}:part-f-total:${column}`,
                    column: column.toUpperCase() as Report973PartFColumn,
                    label: PART_F_COLUMN_LABELS[column],
                    amount,
                  },
                ];
          })
        : [],
      grandTotal: form.partF?.grandTotal ?? 0,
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
    issues: result.issues.map((issue, index) => ({
      id: `${id}:issue:${index}`,
      ruleId: issue.ruleId,
      severity: issue.severity,
      message: issue.message,
      path: issue.path ?? null,
      part: (issue.part ?? null) as GqlPart | null,
    })),
  };
}
