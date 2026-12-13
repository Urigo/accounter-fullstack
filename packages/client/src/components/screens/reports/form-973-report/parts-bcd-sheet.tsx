import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../../../lib/utils.js';
import { ROUTES } from '../../../../router/routes.js';
import {
  FilledBlank,
  FORM_BORDER,
  formatFormPercent,
  FormHeadCell,
  FormHeadRow,
  FormNumberCell,
  FormRow,
  FormSection,
  FormTable,
  FormTextCell,
} from '../tax-form-print-kit/index.js';
import { CellMarker } from './cell-marker.js';
import {
  FORM_973_PART_TITLES,
  hasValue,
  type CellView,
  type Form973View,
  type PartBView,
} from './helpers.js';
import {
  ASSET_KIND_LABELS,
  assetYearsText,
  ELIGIBILITY_STATUS_LABELS,
  ELIGIBILITY_TEST_LABELS,
  ELIGIBILITY_TEST_STATUS_LABELS,
  eligibilityHeadline,
  formatNexusRatio,
  formatPartBValue,
  isPartDCellCrossed,
  isPartDTotalCell,
  PART_C_BOXES,
  PART_D_COLUMN_GROUPS,
  PART_D_COLUMNS,
  PART_D_GRID_ROWS,
  PART_D_NON_QUALIFYING_LABEL,
  PART_D_QUALIFYING_LABEL,
  PART_D_RATIO_CELL,
  PART_D_RATIO_CROSSED,
  PART_D_RATIO_ROW,
  PART_D_ROW_LABELS,
  partBCellId,
  partBOpenCellId,
  partCBoxCellId,
  partCDescriptionCellId,
  partDCellId,
  type EligibilityStatus,
  type EligibilityTestStatus,
  type PartBRowView,
  type PartDGridRow,
} from './parts-bcd.js';
import { BoxOption, NBSP, Value } from './sheet-cells.js';

// The fields of Parts B, C and D that the sheet reads besides their cells. A fragment of its own,
// spread into `Form973Sheet`, so the layout of these parts changes in one place.
// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form973PartsBcd on Report973 {
    id
    owner {
      id
    }
    partB {
      id
      columns {
        id
        column
        label
        year
      }
      rows {
        id
        row
        label
        formColumns
        cellIds
      }
      cells {
        ...Form973Cell
      }
      eligibility {
        id
        status
        eligibleBy
        tests {
          id
          test
          status
          detail
        }
      }
    }
    partC {
      id
      cells {
        ...Form973Cell
      }
      activeAssets {
        id
        kind
        description
        fromYear
        toYear
        productGroup
      }
    }
    partD {
      id
      crossedCellIds
      nexusRatio
      qualifyingRd
      totalRd
      startDate
      cells {
        ...Form973Cell
      }
      classification {
        id
        counterpartyId
        counterpartyName
        taxCategoryId
        taxCategoryName
        sortCode
        amount
        row
        location
        qualifying
        source
        overrideYear
        chargeIds
      }
    }
  }
`;

// ---------------------------------------------------------------------------------------------
// Part B
// ---------------------------------------------------------------------------------------------

/** One cell of Part B: a figure, a text the form prints in its place ("מעל 75"), or crossed out */
function PartBCell({
  view,
  row,
  column,
}: {
  view: Form973View;
  row: PartBRowView;
  column: PartBView['columns'][number]['column'];
}): ReactElement {
  const cellId = partBOpenCellId(row, column);
  if (cellId === null) {
    // the paper form has no cell here
    return <FormNumberCell testId={`cell-${partBCellId(row.row, column)}`} value={null} crossed />;
  }
  const cell = view.cell(cellId);
  const marker = <CellMarker cell={cell} />;
  if (cell.numberValue === null && cell.textValue !== null) {
    return (
      <FormTextCell testId={`cell-${cellId}`} marker={marker}>
        {cell.textValue}
      </FormTextCell>
    );
  }
  return (
    <FormNumberCell
      testId={`cell-${cellId}`}
      value={cell.numberValue}
      format={value => formatPartBValue(row.row, cell.kind, value)}
      marker={marker}
    />
  );
}

/**
 * Part B, the tests of a technological enterprise (rows 10 to 17): the years Y-4 to Y and the
 * average. The columns, the cells each row leaves open and their IDs come from the report; the
 * form's other cells are crossed out.
 */
export function PartB({ view, partB }: { view: Form973View; partB: PartBView }): ReactElement {
  return (
    <FormSection title={FORM_973_PART_TITLES.B}>
      <FormTable
        columns={['w-[25%]', ...partB.columns.map(() => undefined)]}
        head={
          <FormHeadRow>
            <th />
            {partB.columns.map(({ column, label, year }) => (
              <FormHeadCell key={column}>
                <div data-testid={`part-b-head-${column}`}>{label}</div>
                {year !== null && (
                  <div className="text-[10px] font-normal tabular-nums">{year}</div>
                )}
              </FormHeadCell>
            ))}
          </FormHeadRow>
        }
      >
        {partB.rows.map(row => (
          <FormRow key={row.row} testId={`part-b-row-${row.row}`}>
            <td className="px-2 align-middle text-xs">
              ({row.row}) {row.label}
            </td>
            {partB.columns.map(({ column }) => (
              <PartBCell key={column} view={view} row={row} column={column} />
            ))}
          </FormRow>
        ))}
      </FormTable>
    </FormSection>
  );
}

const VERDICT_STYLES: Record<EligibilityStatus, string> = {
  ELIGIBLE: 'border-green-300 bg-green-50 text-green-900',
  NOT_ELIGIBLE: 'border-red-300 bg-red-50 text-red-900',
  UNDETERMINED: 'border-amber-300 bg-amber-50 text-amber-900',
};

const TEST_STATUS_STYLES: Record<EligibilityTestStatus, string> = {
  HOLDS: 'text-green-700',
  FAILS: 'text-red-700',
  UNKNOWN: 'text-amber-700',
};

/**
 * The eligibility verdict of Part B (ELIGIBLE, NOT_ELIGIBLE or UNDETERMINED), the status of each
 * test of the definition of a technological enterprise and which of them made it eligible. On
 * screen only: the form carries no verdict.
 */
export function EligibilityPanel({ partB }: { partB: PartBView }): ReactElement {
  const { eligibility } = partB;
  const eligibleBy = new Set(eligibility.eligibleBy);
  return (
    <section
      dir="rtl"
      lang="he"
      data-testid="eligibility-panel"
      data-status={eligibility.status}
      className={cn(
        'mb-3 rounded-md border p-3 text-xs print:hidden',
        VERDICT_STYLES[eligibility.status],
      )}
    >
      <h4 className="text-sm font-bold" data-testid="eligibility-verdict">
        {ELIGIBILITY_STATUS_LABELS[eligibility.status]}
      </h4>
      <p data-testid="eligibility-headline" className="mt-0.5">
        {eligibilityHeadline(eligibility)}
      </p>
      <ul className="mt-2 space-y-1.5">
        {eligibility.tests.map(item => (
          <li
            key={item.test}
            data-testid={`eligibility-test-${item.test}`}
            data-status={item.status}
            data-made-eligible={eligibleBy.has(item.test) || undefined}
          >
            <span className={cn('font-semibold', TEST_STATUS_STYLES[item.status])}>
              {ELIGIBILITY_TEST_STATUS_LABELS[item.status]}
            </span>
            {eligibleBy.has(item.test) && <span className="ms-1 font-semibold">(הקובע)</span>}
            {' · '}
            {ELIGIBILITY_TEST_LABELS[item.test]}
            <div className="text-[11px] opacity-80" dir="auto">
              {item.detail}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Part C
// ---------------------------------------------------------------------------------------------

/**
 * Part C, the benefited intangible assets (field 18): the four boxes, ticked for the kinds of the
 * assets active in the year, each with the text that lists them. The assets are edited in the
 * business's tax incentives section, which the screen links to.
 */
export function PartC({ view }: { view: Form973View }): ReactElement {
  const assets = view.partC?.assets ?? [];
  return (
    <FormSection title={FORM_973_PART_TITLES.C}>
      <div data-testid="part-c">
        {PART_C_BOXES.map(box => {
          const boxCell = view.cell(partCBoxCellId(box));
          const description = view.cell(partCDescriptionCellId(box));
          return (
            <div
              key={box}
              data-testid={`part-c-${box}`}
              className={cn('-mt-px flex items-center gap-3 px-2 py-1.5 text-xs', FORM_BORDER)}
            >
              <span className="w-56 shrink-0">
                <BoxOption cell={boxCell} label={boxCell.label} />
              </span>
              <Value cell={description} className="flex-1">
                <FilledBlank className="block w-full font-semibold">
                  <span data-testid={`value-${description.cellId}`} dir="auto">
                    {description.textValue ?? NBSP}
                  </span>
                </FilledBlank>
              </Value>
            </div>
          );
        })}
      </div>
      <div
        className="mt-1 space-y-0.5 text-xs text-gray-600 print:hidden"
        data-testid="part-c-assets"
      >
        {assets.length === 0 ? (
          <p>No benefited intangible asset is active in {view.year}.</p>
        ) : (
          <ul className="list-disc ps-5">
            {assets.map(asset => (
              <li key={asset.id} data-testid="part-c-asset">
                <span dir="auto">{asset.description}</span> (
                {ASSET_KIND_LABELS[asset.kind] ?? asset.kind}, {assetYearsText(asset)}
                {asset.productGroup ? `, product group ${asset.productGroup}` : ''})
              </li>
            ))}
          </ul>
        )}
        {view.ownerId && (
          <p>
            <Link
              to={ROUTES.BUSINESSES.DETAIL_TAB(view.ownerId, 'admin')}
              className="text-blue-700 underline"
              data-testid="part-c-assets-link"
            >
              Edit the benefited intangible assets
            </Link>{' '}
            in the business’s tax incentives section.
          </p>
        )}
      </div>
    </FormSection>
  );
}

// ---------------------------------------------------------------------------------------------
// Part D
// ---------------------------------------------------------------------------------------------

function PartDGridCell({
  view,
  row,
  column,
}: {
  view: Form973View;
  row: PartDGridRow;
  column: (typeof PART_D_COLUMNS)[number];
}): ReactElement {
  const cellId = partDCellId(row, column);
  const crossed =
    view.partD !== null && isPartDCellCrossed(cellId, view.partD.crossedCellIds, view.cellIds);
  const cell: CellView = view.cell(cellId);
  return (
    <FormNumberCell
      testId={`cell-${cellId}`}
      value={cell.numberValue}
      crossed={crossed}
      // a total column is computed from the cells next to it: tinted on screen, never printed
      cellClassName={isPartDTotalCell(cellId) ? 'bg-gray-50 print:bg-transparent' : undefined}
      title={
        isPartDTotalCell(cellId) ? 'Computed: the sum of the Israel and abroad cells' : undefined
      }
      marker={<CellMarker cell={cell} locked={crossed && !hasValue(cell)} />}
    />
  );
}

/**
 * Part D, the R&D expenses of the enterprise and the nexus ratio (field 19): rows 20 to 26 in the
 * six-column grid (Israel, abroad and total, each qualifying and not), row 25 with its three
 * qualifying cells only, and row 27 as one merged cell over the total columns. The cells the form
 * crosses out are those the report lists (`crossedCellIds`) or does not have.
 */
export function PartD({ view }: { view: Form973View }): ReactElement {
  const ratio = view.cell(PART_D_RATIO_CELL);
  const crossedRatioCell = (cellId: string): boolean =>
    !view.partD || view.partD.crossedCellIds.has(cellId) || !view.cellIds.has(cellId);
  return (
    <FormSection title={FORM_973_PART_TITLES.D}>
      <FormTable
        columns={['w-[22%]', ...PART_D_COLUMNS.map(() => undefined)]}
        head={
          <>
            <FormHeadRow>
              <th rowSpan={2} />
              {PART_D_COLUMN_GROUPS.map(group => (
                <FormHeadCell key={group.key} className="border border-gray-900" colSpan={2}>
                  {group.label}
                </FormHeadCell>
              ))}
            </FormHeadRow>
            <FormHeadRow>
              {PART_D_COLUMN_GROUPS.flatMap(group => [
                <FormHeadCell key={`${group.key}-q`}>{PART_D_QUALIFYING_LABEL}</FormHeadCell>,
                <FormHeadCell key={`${group.key}-n`}>{PART_D_NON_QUALIFYING_LABEL}</FormHeadCell>,
              ])}
            </FormHeadRow>
          </>
        }
      >
        {PART_D_GRID_ROWS.map(row => (
          <FormRow key={row} testId={`part-d-row-${row}`} compact>
            <td className={cn('px-2 align-middle text-xs', row >= 25 && 'font-bold')}>
              ({row}) {PART_D_ROW_LABELS[row]}
            </td>
            {PART_D_COLUMNS.map(column => (
              <PartDGridCell key={column} view={view} row={row} column={column} />
            ))}
          </FormRow>
        ))}
        <FormRow testId={`part-d-row-${PART_D_RATIO_ROW}`} compact>
          <td className="px-2 align-middle text-xs font-bold">
            ({PART_D_RATIO_ROW}) {PART_D_ROW_LABELS[PART_D_RATIO_ROW]}
          </td>
          <FormNumberCell
            testId={`cell-${PART_D_RATIO_CROSSED.israel}`}
            value={null}
            colSpan={2}
            crossed={crossedRatioCell(PART_D_RATIO_CROSSED.israel)}
          />
          <FormNumberCell
            testId={`cell-${PART_D_RATIO_CROSSED.abroad}`}
            value={null}
            colSpan={2}
            crossed={crossedRatioCell(PART_D_RATIO_CROSSED.abroad)}
          />
          <FormNumberCell
            testId={`cell-${PART_D_RATIO_CELL}`}
            value={ratio.numberValue}
            colSpan={2}
            format={formatFormPercent}
            total
            marker={<CellMarker cell={ratio} />}
          />
        </FormRow>
      </FormTable>
      <p className="mt-1 text-xs text-gray-600 print:hidden" data-testid="part-d-summary">
        Nexus ratio {formatNexusRatio(view.partD?.nexusRatio ?? null)}
        {view.partD?.startDate ? `; R&D counted from ${view.partD.startDate}` : ''}.
      </p>
    </FormSection>
  );
}
