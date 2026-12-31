import { type ReactElement, type ReactNode } from 'react';
import { graphql, useFragment } from 'react-relay';
import {
  DepreciationForm1342RowKind,
  DepreciationForm1342SubColumnKey,
} from '../../../../gql/schema-types.js';
import { cn } from '../../../../lib/utils.js';
import type {
  Form1342_form$data,
  Form1342_form$key,
} from '../../../../relay/__generated__/Form1342_form.graphql.js';
import { Ltr } from './ltr.js';

const formFragment = graphql`
  fragment Form1342_form on DepreciationForm1342 {
    texts {
      formNumber
      ordinance
      regulations
      subtitle
      assessingOfficeLabel
      taxFileNumberLabel
      nameLabel
      taxYearLabel
      groupHeadings {
        label
        firstColumn
        lastColumn
      }
      totalDepreciationLabel
      representativeLabel
    }
    columns {
      number
      label
      formulaHint
      subColumns {
        key
        label
      }
    }
    header {
      taxFileNumber
      name
      taxYear
      assessingOffice
    }
    rows {
      id
      kind
      label
      description
      purchaseDate
      activationDate
      originalCost
      yearChanges
      totalDepreciableCost
      statutoryRate
      claimedRate
      yearDepreciation
      pastAccumulatedDepreciation
      totalDepreciation
      netValue
      notes {
        code
        text
      }
    }
    totalYearDepreciation
    footer {
      instructionsHeading
      instructions {
        column
        label
        text
      }
      notesKeyHeading
      notesKey {
        code
        text
      }
      representative {
        line
      }
      generatedLine
    }
  }
`;

type Form1342Data = Form1342_form$data;
type Form1342Row = Form1342Data['rows'][number];
type Form1342Column = Form1342Data['columns'][number];
type Form1342Note = Form1342Row['notes'][number];

/* ---------------------------------------- formatting ---------------------------------------- */

const amountFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const statutoryRateFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const claimedRateFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * Whole shekels with thousands separators (12,345; -4,200), and 0 as "-", like the accounting
 * format of the accountant's template and the XLSX export. A missing amount stays blank.
 */
function formatAmount(value: number | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  return value === 0 ? '-' : amountFormatter.format(value);
}

/** Column 5: percent with up to one decimal (33%, 12.5%) */
function formatStatutoryRate(value: number | null | undefined): string | null {
  return value == null ? null : `${statutoryRateFormatter.format(value)}%`;
}

/** Column 6: percent with one decimal (32.9%, 33.0%) */
function formatClaimedRate(value: number | null | undefined): string | null {
  return value == null ? null : `${claimedRateFormatter.format(value)}%`;
}

/** yyyy-MM-dd → dd/MM/yyyy; anything else is shown as it is */
function formatDate(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

/** "code - text", or just the text when the note has no code */
function formatNote(note: Pick<Form1342Note, 'code' | 'text'>): string {
  return note.code ? `${note.code} - ${note.text}` : note.text;
}

/** How many table columns a form column takes: column 1 takes one per sub-column */
function physicalSpan(column: Form1342Column | undefined): number {
  return column?.subColumns?.length || 1;
}

/* ------------------------------------------ pieces ------------------------------------------ */

const cellBorder = 'border border-black px-1 py-0.5';

/** Free text, laid out in its own direction inside the RTL form */
function Text({ children }: { children: ReactNode }): ReactElement | null {
  if (children == null || children === '') {
    return null;
  }
  return <span dir="auto">{children}</span>;
}

function HeaderCell({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className={cn('flex flex-col px-2 py-1', className)}>
      <span className="text-[7pt]">{label}</span>
      <span className="min-h-5 pt-1 text-center text-[10pt] font-bold">{children}</span>
    </div>
  );
}

function NumberCell({
  value,
  align = 'end',
}: {
  value: string | null;
  align?: 'end' | 'center';
}): ReactElement {
  return (
    <td className={cn(cellBorder, align === 'end' ? 'text-end' : 'text-center')}>
      <Ltr>{value}</Ltr>
    </td>
  );
}

/** A cell of column 1 on an asset row: the row field its sub-column names */
function SubColumnCell({
  row,
  subColumnKey,
}: {
  row: Form1342Row;
  subColumnKey: DepreciationForm1342SubColumnKey;
}): ReactElement {
  switch (subColumnKey) {
    case DepreciationForm1342SubColumnKey.Description:
      return (
        <td className={cellBorder}>
          <Text>{row.description}</Text>
        </td>
      );
    case DepreciationForm1342SubColumnKey.PurchaseDate:
      return <NumberCell value={formatDate(row.purchaseDate)} align="center" />;
    case DepreciationForm1342SubColumnKey.ActivationDate:
      return <NumberCell value={formatDate(row.activationDate)} align="center" />;
    default: {
      const _exhaustive: never = subColumnKey;
      return _exhaustive;
    }
  }
}

function DataRow({ row, columns }: { row: Form1342Row; columns: Form1342Column[] }): ReactElement {
  const isAsset = row.kind === DepreciationForm1342RowKind.Asset;
  const firstColumn = columns.find(column => column.number === 1);
  const subColumns = firstColumn?.subColumns ?? [];

  return (
    <tr
      data-kind={row.kind}
      className={cn(
        'break-inside-avoid align-top',
        !isAsset && 'font-bold',
        // Kept on the page of the grand total it belongs to
        row.kind === DepreciationForm1342RowKind.Disposed && 'break-before-avoid',
      )}
    >
      {isAsset ? (
        subColumns.length > 0 ? (
          subColumns.map(subColumn => (
            <SubColumnCell key={subColumn.key} row={row} subColumnKey={subColumn.key} />
          ))
        ) : (
          <td className={cellBorder}>
            <Text>{row.description}</Text>
          </td>
        )
      ) : (
        <td colSpan={physicalSpan(firstColumn)} className={cellBorder}>
          <Text>{row.label}</Text>
        </td>
      )}
      <NumberCell value={formatAmount(row.originalCost)} />
      <NumberCell value={formatAmount(row.yearChanges)} />
      <NumberCell value={formatAmount(row.totalDepreciableCost)} />
      <NumberCell value={formatStatutoryRate(row.statutoryRate)} align="center" />
      <NumberCell value={formatClaimedRate(row.claimedRate)} align="center" />
      <NumberCell value={formatAmount(row.yearDepreciation)} />
      <NumberCell value={formatAmount(row.pastAccumulatedDepreciation)} />
      <NumberCell value={formatAmount(row.totalDepreciation)} />
      <NumberCell value={formatAmount(row.netValue)} />
      <td className={cn(cellBorder, 'font-normal')}>
        {row.notes.map((note, index) => (
          <div key={index} dir="auto" data-note>
            {formatNote(note)}
          </div>
        ))}
      </td>
    </tr>
  );
}

/**
 * Relative widths of the 13 table columns (column 1 is three: description, purchase date,
 * activation date), right to left, after the official form's proportions. Must match the model:
 * its 11 columns, with column 1's 3 sub-columns each a table column of its own.
 */
const COLUMN_WIDTHS = [17, 7, 7, 6.5, 6.5, 6.5, 4.5, 4.5, 6.5, 6.5, 6.5, 6.5, 14];

/* ------------------------------------------- form ------------------------------------------- */

type Props = {
  data: Form1342_form$key;
};

/**
 * Tax Authority form 1342 (יא) as a print-only HTML replica of the official form: always Hebrew and
 * right-to-left, on a landscape A4 page (the named `form1342` page in `index.css`), with the
 * accountant's footer after the table. It lays the server's model out as it is: every text and
 * figure comes from the model, and this component only formats them.
 */
export function Form1342({ data }: Props): ReactElement {
  const form = useFragment(formFragment, data);
  const { texts, columns, header, rows, footer } = form;
  const sortedColumns = [...columns].sort((a, b) => a.number - b.number);
  const spanOf = (from: number, to: number) =>
    sortedColumns
      .filter(column => column.number >= from && column.number <= to)
      .reduce((sum, column) => sum + physicalSpan(column), 0);
  const totalSpan = spanOf(1, sortedColumns.length);
  // The total depreciation box sits under column 7, its label under columns 5 and 6
  const beforeLabelSpan = spanOf(1, 4);
  const labelSpan = spanOf(5, 6);
  const boxSpan = spanOf(7, 7);
  const afterBoxSpan = totalSpan - beforeLabelSpan - labelSpan - boxSpan;

  return (
    <article
      dir="rtl"
      lang="he"
      aria-label={texts.formNumber}
      className="form-1342 hidden text-black print:block [page:form1342]"
    >
      {/* Title block */}
      <header className="relative mb-2">
        {/* Top left, as on the official form */}
        <div className="text-end text-[8pt]">{texts.formNumber}</div>
        <div className="text-center">
          <h1 className="text-[14pt] font-bold tracking-widest">{texts.ordinance}</h1>
          <div className="text-[10pt] font-bold">{texts.regulations}</div>
          <div className="mt-1 text-[10pt] font-bold">{texts.subtitle}</div>
        </div>
        <div className="absolute end-0 top-6 text-[9pt]" data-assessing-office>
          <span>{texts.assessingOfficeLabel}</span>{' '}
          {header.assessingOffice ? (
            <span className="font-bold">
              <Text>{header.assessingOffice}</Text>
            </span>
          ) : (
            <span data-blank className="inline-block w-32 border-b border-black align-bottom" />
          )}
        </div>
      </header>

      {/* Header box */}
      <div className="mx-auto mb-2 flex w-1/2 border border-black" data-header-box>
        <HeaderCell label={texts.taxFileNumberLabel} className="w-1/4">
          <Ltr>{header.taxFileNumber}</Ltr>
        </HeaderCell>
        <HeaderCell label={texts.nameLabel} className="flex-1 border-s border-black">
          <Text>{header.name}</Text>
        </HeaderCell>
        <HeaderCell label={texts.taxYearLabel} className="w-1/6 border-s border-black">
          <Ltr>{header.taxYear}</Ltr>
        </HeaderCell>
      </div>

      {/* Table */}
      <table className="w-full table-fixed border-collapse text-[8pt] leading-tight">
        <colgroup>
          {COLUMN_WIDTHS.map((width, index) => (
            <col key={index} style={{ width: `${width}%` }} />
          ))}
        </colgroup>
        <thead className="table-header-group">
          <tr className="break-inside-avoid">
            {texts.groupHeadings.map(heading => (
              <th
                key={heading.firstColumn}
                colSpan={spanOf(heading.firstColumn, heading.lastColumn)}
                className={cn(cellBorder, 'py-1 text-[10pt] font-bold')}
              >
                {heading.label}
              </th>
            ))}
          </tr>
          <tr className="break-inside-avoid">
            {sortedColumns.map(column => (
              <th
                key={column.number}
                colSpan={physicalSpan(column)}
                className={cn(cellBorder, 'font-normal')}
              >
                <Ltr>{column.number}</Ltr>
              </th>
            ))}
          </tr>
          <tr className="break-inside-avoid align-top">
            {sortedColumns.map(column =>
              column.subColumns?.length ? (
                column.subColumns.map(subColumn => (
                  <th
                    key={`${column.number}-${subColumn.key}`}
                    className={cn(cellBorder, 'font-normal')}
                  >
                    {subColumn.label}
                  </th>
                ))
              ) : (
                <th key={column.number} className={cn(cellBorder, 'font-normal')}>
                  <div>{column.label}</div>
                  {column.formulaHint && <div className="mt-0.5">{column.formulaHint}</div>}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <DataRow key={row.id} row={row} columns={sortedColumns} />
          ))}
          {/* Kept on the page of the last row, never alone at the top of a page of its own */}
          <tr className="break-inside-avoid break-before-avoid" data-total-depreciation>
            <td colSpan={beforeLabelSpan} />
            <td colSpan={labelSpan} className="px-1 pt-1 text-end font-bold">
              {texts.totalDepreciationLabel}
            </td>
            <td colSpan={boxSpan} className={cn(cellBorder, 'py-1 text-end font-bold')}>
              <Ltr>{formatAmount(form.totalYearDepreciation)}</Ltr>
            </td>
            {afterBoxSpan > 0 && <td colSpan={afterBoxSpan} />}
          </tr>
        </tbody>
      </table>

      {/* Footer: the accountant's addition, kept together */}
      <footer className="mt-3 break-inside-avoid text-[8pt] leading-snug" data-footer>
        <section className="border border-black px-3 py-1.5" data-instructions>
          <h2 className="mb-1 text-center text-[9pt] tracking-widest">
            {footer.instructionsHeading}
          </h2>
          {footer.instructions.map(instruction => (
            <p key={instruction.column} className="flex gap-2">
              <span className="shrink-0 whitespace-nowrap">{instruction.label} -</span>{' '}
              <span>{instruction.text}</span>
            </p>
          ))}
        </section>

        <section className="mt-2" data-notes-key>
          <h2 className="font-bold">{footer.notesKeyHeading}</h2>
          <ul className="columns-3 gap-6">
            {footer.notesKey.map((note, index) => (
              <li key={note.code ?? index}>{formatNote(note)}</li>
            ))}
          </ul>
        </section>

        <div className="mt-3 flex items-end justify-between gap-6">
          <div data-representative>
            {footer.representative.line ? (
              <Text>{footer.representative.line}</Text>
            ) : (
              <>
                <span>{texts.representativeLabel}</span>{' '}
                <span data-blank className="inline-block w-64 border-b border-black align-bottom" />
              </>
            )}
          </div>
          <div data-generated>
            <Text>{footer.generatedLine}</Text>
          </div>
        </div>
      </footer>
    </article>
  );
}
