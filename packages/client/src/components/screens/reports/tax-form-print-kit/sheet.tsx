import type { ReactElement, ReactNode } from 'react';
import { cn } from '../../../../lib/utils.js';
import { checkbox, formatFormAmount, formatFormPercent } from './format.js';

/**
 * Building blocks of an official tax form printed on paper: A4, Hebrew, right to left, filled in
 * from the books, with the declaration and approval left blank to sign by hand. They carry the
 * print styling (margins, page breaks, exact colours), so each form only lays out its own fields.
 */

/** The border of every box and table of the form */
export const FORM_BORDER = 'border border-gray-900';

/** The print row height of a table with more lines than the form has, to keep it on one page */
export const FORM_ROW_COMPACT = 'print:h-[6mm]';

type SheetProps = {
  /** `data-testid` of the page */
  testId: string;
  /**
   * Tighter spacing in print, for a form with more lines than the paper form has. Exposed as
   * `data-compact` for tests.
   */
  compact?: boolean;
  /** Extra classes on the page, e.g. a class naming the form. They win over the page's own */
  className?: string;
  /**
   * Starts a new printed page: a form that prints on more than one page stacks one sheet per page,
   * and every sheet after the first sets this. On screen it also leaves a gap above the sheet.
   */
  breakBefore?: boolean;
  /** For a report that is no official form: its language and direction are the interface's */
  inInterfaceLanguage?: boolean;
  children: ReactNode;
};

/**
 * One A4 page: right to left, Hebrew, a card on screen and the bare paper in print (no border,
 * shadow or margin: the browser's print margins are the paper's). Use one per printed page.
 */
export function FormSheet({
  testId,
  compact = false,
  className,
  breakBefore = false,
  inInterfaceLanguage = false,
  children,
}: SheetProps): ReactElement {
  return (
    <article
      {...(inInterfaceLanguage ? {} : { dir: 'rtl', lang: 'he' })}
      data-testid={testId}
      data-compact={compact}
      className={cn(
        'mx-auto w-full max-w-[210mm] rounded-xl border border-gray-200 bg-white p-8 text-gray-900 shadow-sm [print-color-adjust:exact] print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none',
        breakBefore && 'mt-6 print:mt-0 print:break-before-page',
        className,
      )}
    >
      {children}
    </article>
  );
}

/**
 * The form's title: the form's name, and under it the line that names the tax year (see
 * {@link FilledBlank}).
 */
export function FormTitleBlock({
  title,
  subtitle,
  compact,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  compact?: boolean;
}): ReactElement {
  return (
    <header className={cn('mb-3 text-center', compact && 'print:mb-1.5')}>
      <h2 className="text-lg font-bold">{title}</h2>
      {subtitle != null && <p className="mt-1 text-base font-bold">{subtitle}</p>}
    </header>
  );
}

/** A block of the form that is never split between two printed pages, with an optional heading */
export function FormSection({
  title,
  compact,
  className,
  children,
}: {
  title?: ReactNode;
  compact?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <section className={cn('mb-3 break-inside-avoid', compact && 'print:mb-1.5', className)}>
      {title != null && <h3 className="mb-0.5 text-xs font-bold">{title}</h3>}
      {children}
    </section>
  );
}

/**
 * A bordered block with a centred, spaced heading, like the declaration and the accountant's
 * approval at the foot of the form. Pass `compact` for the declaration's tighter print spacing;
 * the approval block passes its own `className`.
 */
export function FormBoxedSection({
  title,
  compact,
  className,
  children,
}: {
  title: string;
  compact?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <FormSection
      compact={compact}
      className={cn('px-4 py-2', FORM_BORDER, compact && 'print:py-1', className)}
    >
      <h3 className="mb-2 text-center text-xs font-bold tracking-[0.4em]">{title}</h3>
      {children}
    </FormSection>
  );
}

/** A cell of the header box: its small label over the value (empty when the form is left blank) */
export function FormHeaderCell({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className={cn('min-h-[11mm] px-2 py-1', FORM_BORDER, className)}>
      <div className="text-center text-[10px] text-gray-700">{label}</div>
      <div className="min-h-4 text-center text-xs font-semibold">{children}</div>
    </div>
  );
}

/**
 * A tick box. `null` (the report could not tell) prints as an empty box, like `false`, and shows an
 * amber marker on screen: it is ticked by hand once the accountant confirms.
 */
export function CheckBox({ checked }: { checked: boolean | null }): ReactElement {
  return (
    <span className="inline-flex items-center">
      <span
        aria-label={checked ? 'מסומן' : 'לא מסומן'}
        role="img"
        className="text-base leading-none"
      >
        {checkbox(checked)}
      </span>
      {checked === null && (
        <span
          data-testid="undecided-mark"
          title="Tick by hand after the accountant confirms"
          className="ms-0.5 cursor-help text-xs font-bold text-amber-600 print:hidden"
        >
          ?
        </span>
      )}
    </span>
  );
}

/** An empty line to write on by hand; give it a width with `className` (`w-full`, `min-w-16`) */
export function Blank({ className }: { className?: string }): ReactElement {
  return <span className={cn('inline-block border-b border-gray-900', className)}>&nbsp;</span>;
}

/** A value filled in on the line it is printed on, e.g. the year in the title */
export function FilledBlank({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span className={cn('inline-block border-b border-gray-900 px-2', className)}>{children}</span>
  );
}

const SIGNATURE_COLUMNS: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

type SignatureField = { label: string; above?: ReactNode };

/** From 2 to 6 fields, in reading order (the sheet is right to left): the grid has no more columns */
export type SignatureFields =
  | readonly [SignatureField, SignatureField]
  | readonly [SignatureField, SignatureField, SignatureField]
  | readonly [SignatureField, SignatureField, SignatureField, SignatureField]
  | readonly [SignatureField, SignatureField, SignatureField, SignatureField, SignatureField]
  | readonly [
      SignatureField,
      SignatureField,
      SignatureField,
      SignatureField,
      SignatureField,
      SignatureField,
    ];

/**
 * The row of lines to sign on (date, name, signature, stamp...), each with its caption under it.
 * A field can carry content above its line, such as a choice of role.
 */
export function FormSignatureRow({ fields }: { fields: SignatureFields }): ReactElement {
  return (
    <div
      className={cn('grid items-end gap-3 text-center text-xs', SIGNATURE_COLUMNS[fields.length])}
    >
      {fields.map((field, index) => (
        <div key={index}>
          {field.above}
          <Blank className="w-full" />
          <div>{field.label}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * A bordered, fixed-layout table. `columns` are the widths of the columns, as a Tailwind class
 * each (`undefined` for the rest of the width); `head` is the header's row(s).
 */
export function FormTable({
  columns,
  head,
  className,
  children,
}: {
  columns: readonly (string | undefined)[];
  head?: ReactNode;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <table className={cn('w-full table-fixed border-collapse', FORM_BORDER, className)}>
      <colgroup>
        {columns.map((width, index) => (
          <col key={index} className={width} />
        ))}
      </colgroup>
      {head != null && <thead>{head}</thead>}
      <tbody>{children}</tbody>
    </table>
  );
}

/** The header row of a {@link FormTable}, made of {@link FormHeadCell}s */
export function FormHeadRow({ children }: { children: ReactNode }): ReactElement {
  return <tr className="text-xs">{children}</tr>;
}

export function FormHeadCell({
  className,
  colSpan,
  children,
}: {
  className?: string;
  /** The heading spans this many columns (a group of columns) */
  colSpan?: number;
  children?: ReactNode;
}): ReactElement {
  return (
    <th colSpan={colSpan} className={cn('px-2 pt-1 text-center font-bold', className)}>
      {children}
    </th>
  );
}

/** A body row of a {@link FormTable} with the form's row height */
export function FormRow({
  testId,
  compact,
  children,
}: {
  testId?: string;
  /** Shorter rows in print, to keep a table with many lines on one page */
  compact?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <tr data-testid={testId} className={cn('h-[8.5mm]', compact && FORM_ROW_COMPACT)}>
      {children}
    </tr>
  );
}

/** The diagonal cross the official form draws over a cell that may not hold a value */
function CrossedOut(): ReactElement {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 size-full text-gray-900"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
    >
      <line
        x1="0"
        y1="0"
        x2="100"
        y2="100"
        stroke="currentColor"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1="0"
        y1="100"
        x2="100"
        y2="0"
        stroke="currentColor"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

type CellExtras = {
  /** `data-testid` of the cell */
  testId?: string;
  /**
   * The form does not allow a value here: the cell is crossed out with a diagonal X, as on the
   * official form. A value the cell nevertheless holds is still printed (and its marker shown):
   * crossing never hides data.
   */
  crossed?: boolean;
  /** Classes of the cell itself (a tint), next to the kit's own */
  cellClassName?: string;
  /** Tooltip of the cell */
  title?: string;
  /** The cell spans this many columns (a merged cell of the form) */
  colSpan?: number;
  /**
   * On-screen annotation of the cell (such as a dot for an overridden value); never printed. The
   * cell is a positioning context while it has one, so the marker can overlay the whole cell.
   */
  marker?: ReactNode;
};

function CellMarker({ marker }: { marker: ReactNode }): ReactElement | null {
  return marker == null ? null : <span className="print:hidden">{marker}</span>;
}

/** A text cell: the value over a line, centred. Empty when there is no value */
export function FormTextCell({
  testId,
  crossed = false,
  marker,
  cellClassName,
  title,
  colSpan,
  className,
  children,
}: CellExtras & { className?: string; children?: ReactNode }): ReactElement {
  return (
    <td
      data-testid={testId}
      colSpan={colSpan}
      data-crossed={crossed || undefined}
      title={title}
      className={cn(
        'px-2 align-middle text-xs',
        (crossed || marker != null) && 'relative',
        cellClassName,
      )}
    >
      <div className={cn('min-h-5 border-b border-gray-900 text-center font-semibold', className)}>
        {children}
        <CellMarker marker={marker} />
      </div>
      {crossed && <CrossedOut />}
    </td>
  );
}

/**
 * A number cell: left to right and tabular, over a line. `kind` picks the format of 901א's
 * columns: whole shekels (`amount`, the default) or a percent with two decimals. An empty value
 * (null) leaves the cell empty, or a total's double line.
 */
export function FormNumberCell({
  value,
  kind = 'amount',
  format,
  total = false,
  testId,
  crossed = false,
  marker,
  cellClassName,
  title,
  colSpan,
}: CellExtras & {
  value: number | null | undefined;
  kind?: 'amount' | 'percent';
  /** Formats the value in place of `kind` (a count with decimals, a number of billions) */
  format?: (value: number) => string;
  /** The total row: bold, over a double line */
  total?: boolean;
}): ReactElement {
  let content: ReactNode;
  if (value == null) {
    content = total && !crossed ? <>&nbsp;</> : null;
  } else {
    content =
      format?.(value) ?? (kind === 'percent' ? formatFormPercent(value) : formatFormAmount(value));
  }
  return (
    <td
      data-testid={testId}
      colSpan={colSpan}
      data-crossed={crossed || undefined}
      title={title}
      className={cn(
        'px-2 align-middle text-xs',
        (crossed || marker != null) && 'relative',
        cellClassName,
      )}
    >
      <div
        dir="ltr"
        className={cn(
          'min-h-5 border-b border-gray-900 text-center tabular-nums',
          total ? 'border-b-4 border-double font-bold' : 'font-semibold',
        )}
      >
        {content}
        <CellMarker marker={marker} />
      </div>
      {crossed && <CrossedOut />}
    </td>
  );
}
