import type { ReactElement, ReactNode } from 'react';
import { cn } from '../../../../lib/utils.js';
import { DOCUMENT_CAPTIONS } from '../financial-statements/document-captions.js';
import { checkbox, FORM_BORDER } from '../tax-form-print-kit/index.js';

/** What forms 1322 and 1325 print the same way. The forms are Hebrew in both languages */

/** The corner and the title of the form, with the draft mark until the year is finalized */
export function FormHeading({
  formNumber,
  year,
  title,
  draft,
}: {
  formNumber: number;
  year: number;
  title: string;
  draft: boolean;
}): ReactElement {
  return (
    <header className="relative mb-2 text-center">
      <div className="absolute end-0 top-0 text-start text-[8pt]">
        <div>דוח שנתי {year}</div>
        <div className="font-bold">{formNumber}</div>
      </div>
      {draft && (
        <span
          className="absolute start-0 top-0 border border-gray-900 px-2 text-xs font-bold tracking-widest"
          data-testid="draft-mark"
        >
          {DOCUMENT_CAPTIONS.draft}
        </span>
      )}
      <p className="text-[10pt] font-bold">{title}</p>
      <h2 className="text-[13pt] font-bold">רווח הון מניירות ערך סחירים לשנת המס {year}</h2>
    </header>
  );
}

/** A box of the form's head: its caption over what it holds */
export function Box({
  caption,
  className,
  children,
}: {
  caption: ReactNode;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className={cn('flex flex-col px-1 py-0.5', FORM_BORDER, className)}>
      <div className="text-center text-[8pt]">{caption}</div>
      <div className="flex grow items-center justify-center text-[9pt] font-semibold">
        {children}
      </div>
    </div>
  );
}

/** One box to tick with its caption */
export function Tick({
  checked,
  children,
}: {
  checked: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <span className="whitespace-nowrap font-normal" data-checked={checked}>
      <span aria-label={checked ? 'מסומן' : 'לא מסומן'} role="img">
        {checkbox(checked)}
      </span>{' '}
      {children}
    </span>
  );
}

/** The form's yes and no boxes */
export function YesNo({ value }: { value: boolean }): ReactElement {
  return (
    <span className="flex justify-center gap-3">
      <Tick checked={value}>כן</Tick>
      <Tick checked={!value}>לא</Tick>
    </span>
  );
}

/** A line to sign on, with its caption under it */
export function SignLine({ caption }: { caption: string }): ReactElement {
  return <div className="w-52 border-t border-gray-900 pt-0.5 text-center">{caption}</div>;
}
