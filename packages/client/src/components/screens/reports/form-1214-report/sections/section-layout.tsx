import type { ReactElement, ReactNode } from 'react';
import { language } from '../../../../../i18n/index.js';
import { cn } from '../../../../../lib/utils.js';
import { Card, CardContent, CardHeader } from '../../../../ui/card.js';

/**
 * A part of form 1214 on the page; `id` is its stable anchor (`#shareholders`, ...). `letter` is
 * the part's letter on the printed form, and `title` its heading there.
 */
export function Section({
  id,
  letter,
  title,
  subtitle,
  description,
  className,
  children,
}: {
  id: string;
  letter?: string;
  title: string;
  /** The smaller print the form puts beside the heading. */
  subtitle?: string;
  /** What the page adds about the part (not the form's text). */
  description?: ReactNode;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Card id={id} className={cn('scroll-mt-4', className)}>
      <CardHeader>
        <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-lg leading-tight font-semibold">
          {letter && <PartLetter letter={letter} />}
          <span>{title}</span>
          {subtitle && (
            <span className="text-sm font-normal text-muted-foreground">{subtitle}</span>
          )}
        </h2>
        {description && (
          <p dir="auto" className="text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** The letter of a part of the form (א, ב, ... יח), as a badge. */
export function PartLetter({ letter }: { letter: string }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md bg-gray-900 px-1.5 text-sm font-semibold text-gray-50"
    >
      {letter}
    </span>
  );
}

/** The code of a line (or the position of a field) in the transmitted file. */
export function CodeChip({ code, title }: { code: string; title?: string }): ReactElement {
  return (
    <span
      dir="ltr"
      title={title}
      className="inline-flex h-6 min-w-10 shrink-0 items-center justify-center rounded border bg-muted px-1 font-mono text-xs text-muted-foreground"
    >
      {code}
    </span>
  );
}

/**
 * Text of the printed form: Hebrew in both interface languages. In English its translation, when
 * there is one, is added under it.
 */
export function FormText({ he, en }: { he: ReactNode; en?: string }): ReactElement {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span lang="he">{he}</span>
      {language !== 'he' && en && (
        <span dir="ltr" className="text-xs font-normal text-muted-foreground">
          {en}
        </span>
      )}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }): ReactElement {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** A money amount, or `-` when there is none. */
export function formatNumber(value: number | null | undefined): string {
  return value == null ? '-' : numberFormat.format(value);
}
