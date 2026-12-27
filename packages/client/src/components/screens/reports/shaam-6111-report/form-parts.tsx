import type { ReactElement, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import { cn } from '../../../../lib/utils.js';
import {
  isFormHeading,
  isFormTotal,
  layoutLines,
  type FormBlock,
  type FormLine,
  type FormSection,
} from './form-layout.js';

export type FormEntry = {
  code: number;
  amount: number;
  label?: string;
  /** Set when a manual amount replaced the computed one */
  computedAmount?: number | null;
};

type ReferenceEntry = { code: number; amount: number };

type Amounts = {
  entries: readonly FormEntry[];
  referenceEntries?: readonly ReferenceEntry[];
  /** With a comparison year, every line shows that year's amount and the change */
  referenceYear?: string;
  showEmptyFields: boolean;
};

const amountOf = (entries: readonly { code: number; amount: number }[], code: number): number =>
  entries.find(entry => entry.code === code)?.amount ?? 0;

/** Year-over-year change in percent; none when the comparison year has no amount */
function changePercent(current: number, previous: number): number | null {
  return previous === 0 ? null : ((current - previous) / Math.abs(previous)) * 100;
}

function Amount({ value, muted }: { value: number; muted?: boolean }): ReactElement {
  return (
    <span
      dir="ltr"
      className={cn(
        'block text-end font-mono text-sm tabular-nums',
        (muted || value === 0) && 'text-muted-foreground',
      )}
    >
      {formatStringifyAmount(value, 0)}
    </span>
  );
}

const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_4rem_9rem] items-stretch';
const ROW_GRID_COMPARE = 'grid grid-cols-[minmax(0,1fr)_4rem_9rem_9rem_4.5rem] items-stretch';

/** One line of the form: its printed text, its code box and its amount box */
function LineRow({
  line,
  amounts,
  variant = 'line',
}: {
  line: FormLine;
  amounts: Amounts;
  variant?: 'line' | 'sum' | 'total';
}): ReactElement | null {
  const { entries, referenceEntries, referenceYear, showEmptyFields } = amounts;
  const entry = entries.find(candidate => candidate.code === line.code);
  const value = entry?.amount ?? 0;
  const referenceValue = referenceEntries ? amountOf(referenceEntries, line.code) : 0;
  const comparing = !!referenceYear;

  // a manual amount keeps its line, even a manual 0: hiding it would hide that the computed
  // amount was replaced
  const manual = entry?.computedAmount != null;
  if (!showEmptyFields && !manual && value === 0 && (!comparing || referenceValue === 0)) {
    return null;
  }

  const change = comparing ? changePercent(value, referenceValue) : null;
  const emphasized = variant !== 'line';

  return (
    <div
      data-code={line.code}
      className={cn(
        comparing ? ROW_GRID_COMPARE : ROW_GRID,
        'border-t border-border',
        variant === 'sum' && 'border-t-2 border-t-foreground/40 bg-muted/60',
        variant === 'total' && 'bg-muted',
      )}
    >
      <div className={cn('px-3 py-1.5 text-sm', emphasized && 'font-semibold')}>
        {line.label}
        {line.note && (
          <span className="ms-1 text-xs font-normal text-muted-foreground">{line.note}</span>
        )}
        {entry?.computedAmount != null && (
          <span className="ms-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-normal text-amber-800">
            ידני (מחושב: <span dir="ltr">{formatStringifyAmount(entry.computedAmount, 0)}</span>)
          </span>
        )}
      </div>
      <div
        className={cn(
          'flex items-center justify-center border-s border-border font-mono text-sm',
          emphasized ? 'font-bold' : 'font-semibold',
        )}
      >
        {line.code}
      </div>
      <div
        className={cn(
          'flex items-center justify-end border-s border-border px-3',
          emphasized && 'font-bold',
        )}
      >
        <Amount value={value} />
      </div>
      {comparing && (
        <>
          <div className="flex items-center justify-end border-s border-border px-3">
            <Amount value={referenceValue} muted />
          </div>
          <div className="flex items-center justify-center border-s border-border px-1">
            {change !== null && (
              <span
                dir="ltr"
                className={cn(
                  'rounded px-1 py-0.5 text-xs tabular-nums',
                  change > 0 && 'bg-green-100 text-green-700',
                  change < 0 && 'bg-red-100 text-red-700',
                  change === 0 && 'bg-muted text-muted-foreground',
                )}
              >
                {change > 0 ? '+' : ''}
                {change.toFixed(1)}%
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function hasVisibleLine(lines: readonly FormLine[], amounts: Amounts): boolean {
  if (amounts.showEmptyFields) return true;
  return lines.some(
    ({ code }) =>
      amountOf(amounts.entries, code) !== 0 ||
      amounts.entries.some(entry => entry.code === code && entry.computedAmount != null) ||
      (!!amounts.referenceYear && amountOf(amounts.referenceEntries ?? [], code) !== 0),
  );
}

function SectionCard({
  section,
  amounts,
}: {
  section: FormSection;
  amounts: Amounts;
}): ReactElement | null {
  const allLines = section.sum ? [...section.lines, section.sum] : section.lines;
  if (!hasVisibleLine(allLines, amounts)) return null;
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <h4 className="bg-muted px-3 py-2 text-sm font-bold">{section.title}</h4>
      {section.lines.map(line => (
        <LineRow key={line.code} line={line} amounts={amounts} />
      ))}
      {section.sum && <LineRow line={section.sum} amounts={amounts} variant="sum" />}
    </section>
  );
}

/**
 * A part of form 6111 (חלק א / ב / ג) laid out as the paper form: the part's title, then its
 * sections in printed order, each line with its printed text, code and amount. Codes the server
 * returns that the printed form does not list are kept in a last section, so no amount is hidden.
 */
export function FormPart({
  part,
  title,
  layout,
  actions,
  taxYear,
  ...amounts
}: Amounts & {
  /** The part's printed tag, e.g. `חלק א` */
  part: string;
  title: string;
  layout: readonly FormBlock[];
  taxYear: string;
  /** Buttons shown beside the title */
  actions?: ReactNode;
}): ReactElement {
  const known = new Set(layoutLines(layout).map(line => line.code));
  const unlisted: FormSection = {
    title: 'שדות נוספים (אינם מופיעים בטופס המודפס)',
    lines: amounts.entries
      .filter(entry => !known.has(entry.code) && entry.amount !== 0)
      .map(entry => ({ code: entry.code, label: entry.label || 'לא זוהה קוד' })),
  };
  const comparing = !!amounts.referenceYear;

  return (
    <div className="mx-auto max-w-4xl space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-3 text-lg font-bold">
          <span className="rounded-md border-2 border-foreground px-2 py-0.5">{part}:</span>
          <span className="tracking-wide">{title}</span>
        </h3>
        {actions}
      </div>

      <div
        className={cn(
          comparing ? ROW_GRID_COMPARE : ROW_GRID,
          'sticky top-0 z-10 rounded-lg border border-border bg-card text-xs font-semibold text-muted-foreground',
        )}
      >
        <div className="px-3 py-1.5">סעיף</div>
        <div className="border-s border-border py-1.5 text-center">קוד שדה</div>
        <div className="border-s border-border px-3 py-1.5 text-end">שנת המס {taxYear}</div>
        {comparing && (
          <>
            <div className="border-s border-border px-3 py-1.5 text-end">
              {amounts.referenceYear}
            </div>
            <div className="border-s border-border py-1.5 text-center">שינוי</div>
          </>
        )}
      </div>

      {layout.map(block => {
        if (isFormHeading(block)) {
          return block.level === 1 ? (
            <h4
              key={block.heading}
              className="pt-2 text-center text-base font-bold tracking-widest underline underline-offset-4"
            >
              {block.heading}
            </h4>
          ) : (
            <h5
              key={block.heading}
              className="rounded-lg border border-border bg-muted px-3 py-2 text-sm font-bold tracking-widest"
            >
              {block.heading}
            </h5>
          );
        }
        if (isFormTotal(block)) {
          if (!hasVisibleLine([block.total], amounts)) return null;
          return (
            <div
              key={block.total.code}
              className="overflow-hidden rounded-lg border-2 border-foreground/50 [&>div]:border-t-0"
            >
              <LineRow line={block.total} amounts={amounts} variant="total" />
            </div>
          );
        }
        return <SectionCard key={block.title} section={block} amounts={amounts} />;
      })}

      {unlisted.lines.length > 0 && <SectionCard section={unlisted} amounts={amounts} />}
    </div>
  );
}

/** A boxed field of the form's identification block: small printed caption, value under it */
export function FormBox({
  label,
  value,
  className,
  ltr,
}: {
  label: string;
  value?: string | null;
  className?: string;
  /** Numbers read left to right */
  ltr?: boolean;
}): ReactElement {
  return (
    <div className={cn('border-border px-3 py-2', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        dir={ltr ? 'ltr' : undefined}
        className={cn('min-h-6 font-medium', ltr && 'text-end font-mono tabular-nums')}
      >
        {value || <span className="text-muted-foreground">—</span>}
      </div>
    </div>
  );
}

/** A check box of the paper form with its printed text, ticked when it is the report's answer */
export function CheckOption({
  checked,
  code,
  children,
}: {
  checked: boolean;
  /** The answer's number, as the form prints it before the text */
  code?: number;
  children: ReactNode;
}): ReactElement {
  return (
    <span
      data-checked={checked}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm',
        checked ? 'bg-primary/10 font-semibold text-foreground' : 'text-muted-foreground',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex size-4 shrink-0 items-center justify-center rounded-sm border',
          checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card',
        )}
      >
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
      <span className="sr-only">{checked ? '(מסומן)' : '(לא מסומן)'}</span>
      <span>
        {code !== undefined && <span className="font-mono">{code} - </span>}
        {children}
      </span>
    </span>
  );
}

/** A choice question of the form: its printed question and every answer, the chosen one ticked */
export function ChoiceQuestion({
  question,
  children,
  className,
}: {
  question: string;
  children: ReactNode;
  className?: string;
}): ReactElement {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', className)}>
      <span className="text-sm font-bold">{question}:</span>
      {children}
    </div>
  );
}

/** A blank the form leaves after an answer (a year, a count), filled with the report's value */
export function InlineValue({ value }: { value?: string | number | null }): ReactElement {
  return (
    <span
      dir="ltr"
      className="inline-block min-w-12 border-b border-foreground/50 px-2 text-center font-mono text-sm font-semibold"
    >
      {value === null || value === undefined || value === '' ? '\u00A0' : value}
    </span>
  );
}
