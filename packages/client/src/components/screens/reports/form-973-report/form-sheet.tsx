import { useMemo, type ReactElement, type ReactNode } from 'react';
import { Form973SheetFragmentDoc } from '../../../../gql/graphql.js';
import { type FragmentType } from '../../../../gql/index.js';
import { cn } from '../../../../lib/utils.js';
import {
  Blank,
  CheckBox,
  FilledBlank,
  FORM_BORDER,
  FormBoxedSection,
  FormHeadCell,
  FormHeaderCell,
  FormHeadRow,
  FormNumberCell,
  FormRow,
  FormSection,
  FormSheet,
  FormTable,
  FormTitleBlock,
} from '../tax-form-print-kit/index.js';
import { CellMarker } from './cell-marker.js';
import {
  buildForm973View,
  DECLARATION_CELLS,
  DECLARATION_TITLE,
  FORM_973_PART_TITLES,
  FORM_973_TITLE,
  formatCount,
  formatPartEValue,
  isChecked,
  isChosen,
  isPartFCellCrossed,
  PART_A_CELLS,
  PART_E_COLUMNS,
  PART_E_HEADING,
  PART_E_ROW_LABELS,
  PART_E_ROWS,
  PART_F_COLUMNS,
  PART_F_HEADING,
  PART_F_ROW_LABELS,
  PART_F_ROWS,
  PART_F_TOTAL_LABEL,
  partECellId,
  partFCellId,
  partFTotalCellId,
  type CellView,
  type Form973View,
  type PartFRow,
} from './helpers.js';

// The only place the screen reads `Report973`: the cells are read by `buildForm973View`, and this
// fragment is all that changes with the server's schema. (It lives in a .tsx file, where the
// codegen looks for documents.)
// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form973Cell on Report973Cell {
    id
    cellId
    label
    kind
    options
    unit
    numberValue
    textValue
    source
    computedNumberValue
    computedTextValue
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form973Sheet on Report973 {
    id
    year
    version
    applicableParts {
      id
      part
      status
    }
    partFRows {
      id
      row
      status
      allowedColumns
    }
    partA {
      ...Form973Cell
    }
    partE {
      id
      effectiveBaselineSourceYear
      cells {
        ...Form973Cell
      }
    }
    partF {
      id
      cells {
        ...Form973Cell
      }
    }
    declaration {
      ...Form973Cell
    }
  }
`;

const NBSP = <>&nbsp;</>;

/** A value of the form, with the on-screen marking of where it came from and the override click */
function Value({
  cell,
  className,
  children,
}: {
  cell: CellView;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span className={cn('relative inline-block', className)}>
      {children}
      <span className="print:hidden">
        <CellMarker cell={cell} />
      </span>
    </span>
  );
}

/** A text value filled in on its line (an empty line when the form has no value to print) */
function ValueLine({
  cell,
  className,
  testId,
}: {
  cell: CellView;
  className?: string;
  testId: string;
}): ReactElement {
  // a year prints as is; a number of billions with up to two decimals
  let text: string | null = cell.textValue;
  if (cell.numberValue !== null) {
    text = cell.unit === 'NIS_BILLIONS' ? formatCount(cell.numberValue) : String(cell.numberValue);
  }
  return (
    <Value cell={cell}>
      <FilledBlank className={cn('min-w-16 text-center font-semibold', className)}>
        <span data-testid={testId}>{text ?? NBSP}</span>
      </FilledBlank>
    </Value>
  );
}

/** One numbered field of Part A: its number, its title and what is ticked or filled in */
function Field({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      data-testid={`field-${number}`}
      className={cn('-mt-px flex items-center gap-3 px-2 py-1.5 text-xs', FORM_BORDER)}
    >
      <span className="w-6 shrink-0 text-center font-bold">({number})</span>
      <span className="w-36 shrink-0 font-bold">{title}</span>
      <div className="flex flex-1 flex-wrap items-center gap-x-5 gap-y-1">{children}</div>
    </div>
  );
}

/** The boxes of a choice cell, one per option; none is decided while the cell has no value */
function ChoiceBoxes({ cell }: { cell: CellView }): ReactElement {
  return (
    <Value cell={cell} className="flex items-center gap-4">
      {cell.options.map(option => (
        <span key={option} className="flex items-center gap-1">
          <CheckBox checked={isChosen(cell, option)} /> {option}
        </span>
      ))}
    </Value>
  );
}

/** The box of a checkbox cell with its caption */
function BoxOption({ cell, label }: { cell: CellView; label: string }): ReactElement {
  return (
    <Value cell={cell} className="flex items-center gap-1">
      <CheckBox checked={isChecked(cell)} /> {label}
    </Value>
  );
}

/** A caption and the value filled in beside it, like "כן, בשנת ____" */
function Captioned({
  cell,
  testId,
  hint,
}: {
  cell: CellView;
  testId: string;
  /** A note for the screen (never printed): what the unit of the number is */
  hint?: string;
}): ReactElement {
  return (
    <span className="flex items-center gap-1">
      <span className="text-[10px] text-gray-700">{cell.label}</span>
      <ValueLine cell={cell} testId={testId} />
      {hint && <span className="text-[10px] text-gray-500 print:hidden">{hint}</span>}
    </span>
  );
}

function PartA({ view }: { view: Form973View }): ReactElement {
  const { cell } = view;
  const header = (id: string, className: string, extra?: string): ReactElement => {
    const item = cell(id);
    return (
      <FormHeaderCell label={item.label} className={className}>
        <Value cell={item}>
          <span data-testid={`value-${id}`} dir="auto" className={extra}>
            {item.textValue}
          </span>
        </Value>
      </FormHeaderCell>
    );
  };

  return (
    <FormSection title={FORM_973_PART_TITLES.A}>
      <div className="grid grid-cols-12">
        {header(PART_A_CELLS.companyName, 'col-span-6')}
        {header(PART_A_CELLS.fileNumber, 'col-span-3', 'tabular-nums')}
        {header(PART_A_CELLS.incorporationDate, 'col-span-3', 'tabular-nums')}
        {header(PART_A_CELLS.address, 'col-span-8')}
        {header(PART_A_CELLS.assessingOffice, 'col-span-4')}
      </div>
      <div className="mt-2">
        <Field number={2} title="מקום פעילות">
          <BoxOption cell={cell(PART_A_CELLS.areaA)} label="אז״פ א׳" />
          <BoxOption cell={cell(PART_A_CELLS.otherArea)} label="אזור אחר" />
        </Field>
        <Field number={3} title={cell(PART_A_CELLS.approvalStatus).label}>
          <ChoiceBoxes cell={cell(PART_A_CELLS.approvalStatus)} />
          <Captioned
            cell={cell(PART_A_CELLS.approvalAuthority)}
            testId="value-approval-authority"
          />
        </Field>
        <Field number={4} title={cell(PART_A_CELLS.vcStatus).label}>
          <ChoiceBoxes cell={cell(PART_A_CELLS.vcStatus)} />
          <Captioned cell={cell(PART_A_CELLS.vcYear)} testId="value-vc-year" />
        </Field>
        <Field number={5} title="מפעל בר תחרות">
          <BoxOption cell={cell(PART_A_CELLS.competitiveDirect)} label="ישיר" />
          <BoxOption cell={cell(PART_A_CELLS.competitiveIndirect)} label="עקיף" />
        </Field>
        <Field number={6} title={cell(PART_A_CELLS.spteStatus).label}>
          <ChoiceBoxes cell={cell(PART_A_CELLS.spteStatus)} />
          <Captioned
            cell={cell(PART_A_CELLS.groupRevenue)}
            testId="value-group-revenue"
            hint="NIS billions"
          />
        </Field>
        <Field number={7} title={cell(PART_A_CELLS.regulation10).label}>
          <ChoiceBoxes cell={cell(PART_A_CELLS.regulation10)} />
        </Field>
      </div>
    </FormSection>
  );
}

function PartE({ view }: { view: Form973View }): ReactElement {
  const sourceYear = view.partEBaselineSourceYear;
  return (
    <FormSection title={`${FORM_973_PART_TITLES.E}: ${PART_E_HEADING}`}>
      <FormTable
        columns={['w-[36%]', 'w-[16%]', 'w-[16%]', 'w-[16%]', 'w-[16%]']}
        head={
          <FormHeadRow>
            <th />
            {PART_E_COLUMNS.map(({ column, label }) => (
              <FormHeadCell key={column}>{label}</FormHeadCell>
            ))}
          </FormHeadRow>
        }
      >
        {PART_E_ROWS.map(row => (
          <FormRow key={row} testId={`part-e-row-${row}`}>
            <td className="px-2 align-middle text-xs">
              ({row}) {PART_E_ROW_LABELS[row]}
            </td>
            {PART_E_COLUMNS.map(({ column }) => {
              const cell = view.cell(partECellId(row, column));
              return (
                <FormNumberCell
                  key={column}
                  testId={`cell-${cell.cellId}`}
                  value={cell.numberValue}
                  format={value => formatPartEValue(row, column, value)}
                  marker={<CellMarker cell={cell} />}
                />
              );
            })}
          </FormRow>
        ))}
      </FormTable>
      {sourceYear !== null && sourceYear !== view.year && (
        <p className="mt-1 text-xs text-amber-700 print:hidden" data-testid="baseline-carried">
          The baseline is carried from the {sourceYear} profile.
        </p>
      )}
    </FormSection>
  );
}

const ROW_STATUS_NOTES = {
  NOT_YET_COMPUTED: 'Not computed yet: fill it in by clicking a cell',
  NOT_APPLICABLE: 'Not applicable to the active regimes',
} as const;

function PartFRowLabel({ view, row }: { view: Form973View; row: PartFRow }): ReactElement {
  const status = view.partFRowStatus(row);
  return (
    <td className="px-2 align-middle text-xs">
      ({row}) {PART_F_ROW_LABELS[row]}
      {status !== 'AVAILABLE' && (
        <span
          data-testid={`part-f-row-${row}-status`}
          data-status={status}
          className="ms-1 text-[10px] text-gray-500 print:hidden"
        >
          {ROW_STATUS_NOTES[status]}
        </span>
      )}
    </td>
  );
}

function PartF({ view }: { view: Form973View }): ReactElement {
  return (
    <FormSection title={`${FORM_973_PART_TITLES.F}: ${PART_F_HEADING}`}>
      <FormTable
        columns={['w-[27%]', ...PART_F_COLUMNS.map(() => undefined)]}
        head={
          <FormHeadRow>
            <th />
            {PART_F_COLUMNS.map(({ column, label }) => (
              <FormHeadCell key={column}>{label}</FormHeadCell>
            ))}
          </FormHeadRow>
        }
      >
        {PART_F_ROWS.map(row => (
          <FormRow key={row} testId={`part-f-row-${row}`}>
            <PartFRowLabel view={view} row={row} />
            {PART_F_COLUMNS.map(({ column }) => {
              const cell = view.cell(partFCellId(row, column));
              return (
                <FormNumberCell
                  key={column}
                  testId={`cell-${cell.cellId}`}
                  value={cell.numberValue}
                  crossed={isPartFCellCrossed(view, row, column)}
                  marker={<CellMarker cell={cell} />}
                />
              );
            })}
          </FormRow>
        ))}
        <FormRow testId="part-f-total">
          <td className="px-2 align-middle text-xs font-bold">{PART_F_TOTAL_LABEL}</td>
          {PART_F_COLUMNS.map(({ column }) => {
            const cell = view.cell(partFTotalCellId(column));
            return (
              <FormNumberCell
                key={column}
                total
                testId={`cell-${cell.cellId}`}
                value={cell.numberValue}
                marker={<CellMarker cell={cell} />}
              />
            );
          })}
        </FormRow>
      </FormTable>
    </FormSection>
  );
}

/** The declaration: date, name and role filled in from the profile; signature and stamp by hand */
function Declaration({ view }: { view: Form973View }): ReactElement {
  const filled = (id: string, testId: string): ReactElement => {
    const cell = view.cell(id);
    return (
      <div>
        <Value cell={cell} className="block">
          <FilledBlank className="block w-full text-center font-semibold">
            <span data-testid={testId}>{cell.textValue ?? NBSP}</span>
          </FilledBlank>
        </Value>
        <div>{cell.label}</div>
      </div>
    );
  };
  const manual = (id: string): ReactElement => (
    <div>
      <Blank className="w-full" />
      <div>{view.cell(id).label}</div>
    </div>
  );

  return (
    <FormBoxedSection title={DECLARATION_TITLE} className="mt-4">
      <div className="mt-6 grid grid-cols-5 items-end gap-3 text-center text-xs">
        {filled(DECLARATION_CELLS.date, 'value-declaration-date')}
        {filled(DECLARATION_CELLS.name, 'value-declaration-name')}
        {filled(DECLARATION_CELLS.role, 'value-declaration-role')}
        {manual(DECLARATION_CELLS.signature)}
        {manual(DECLARATION_CELLS.stamp)}
      </div>
    </FormBoxedSection>
  );
}

type Props = {
  data: FragmentType<typeof Form973SheetFragmentDoc>;
};

/**
 * Form 973 (annual notice of a technological / preferred enterprise) as the Tax Authority's paper
 * form, on two A4 pages in Hebrew, right to left: Parts A and E, then Part F and the declaration.
 * The company and its figures are filled in; the signature and the stamp are left blank to be put
 * on by hand. Parts B to D (technological enterprises) are not computed yet, so they are not
 * printed. Cells that are not computed (an override, a profile answer) carry an on-screen dot, and
 * with editing on the page a click opens the override form; none of that is printed.
 */
export function Form973Sheet({ data }: Props): ReactElement {
  const view = useMemo(() => buildForm973View(data), [data]);
  const laterParts = (['B', 'C', 'D'] as const).some(
    part => view.partStatus(part) === 'NOT_YET_COMPUTED',
  );

  return (
    <div data-testid="form-973-sheets" className="flex flex-col">
      <FormSheet testId="form-973-sheet-1" className="form-973">
        <div className="mb-1 text-[10px] font-semibold text-gray-700">973</div>
        <FormTitleBlock
          title={FORM_973_TITLE}
          subtitle={
            <>
              לשנת המס{' '}
              <FilledBlank className="min-w-24">
                <span data-testid="value-year">{view.year}</span>
              </FilledBlank>
            </>
          }
        />
        <PartA view={view} />
        {laterParts && (
          <p
            className="mb-3 rounded border border-dashed border-gray-400 px-2 py-1 text-xs text-gray-600 print:hidden"
            data-testid="later-parts-note"
          >
            Parts B, C and D (eligibility tests, the benefited intangible asset, R&amp;D and the
            nexus ratio) apply to a technological enterprise. They are not computed yet and are not
            printed: fill them in on the printed form.
          </p>
        )}
        <PartE view={view} />
      </FormSheet>
      <FormSheet testId="form-973-sheet-2" className="form-973" breakBefore>
        <PartF view={view} />
        <Declaration view={view} />
      </FormSheet>
    </div>
  );
}
