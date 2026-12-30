import type { AnchorHTMLAttributes, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils.js';

/**
 * The landing page's building blocks, drawn from the Honeycomb tokens. Each one
 * follows the Honeycomb component of the same name (Button, Tag, SectionHead,
 * Card); see `styles/honeycomb/README.md` for why they are rebuilt here.
 */

const BUTTON_VARIANTS = {
  primary:
    'bg-hc-primary text-hc-on-primary inset-ring inset-ring-hc-primary-edge hover:bg-hc-primary-hover active:bg-hc-primary-pressed',
  secondary:
    'bg-hc-surface text-hc-fg inset-ring inset-ring-hc-line hover:bg-hc-hover active:bg-hc-pressed',
  ghost: 'text-hc-fg-2 hover:bg-hc-neutral hover:text-hc-fg active:bg-hc-neutral-pressed',
} as const;

const BUTTON_SIZES = {
  md: 'h-8.5 px-3.5',
  // Larger than any Honeycomb control: a page-level call to action, not an app button.
  lg: 'h-11 px-5 text-sm',
} as const;

export type ButtonVariant = keyof typeof BUTTON_VARIANTS;

export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: keyof typeof BUTTON_SIZES = 'md',
): string {
  return cn(
    'hc-control hc-focus inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-hc-md whitespace-nowrap transition-colors select-none [&_svg]:size-4',
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
  );
}

type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof BUTTON_SIZES;
};

export function ButtonLink({
  variant,
  size,
  className,
  children,
  ...props
}: ButtonLinkProps): ReactElement {
  return (
    <a className={cn(buttonClass(variant, size), className)} {...props}>
      {children}
    </a>
  );
}

const TAG_TONES = {
  neutral: 'bg-hc-neutral text-hc-fg-2',
  accent: 'bg-hc-accent-soft text-hc-on-accent',
  outline: 'bg-hc-surface text-hc-fg inset-ring inset-ring-hc-line',
  success: 'bg-hc-success-bg text-hc-success',
  warning: 'bg-hc-warning-bg text-hc-warning',
  borage: 'bg-hc-borage-bg text-hc-borage',
} as const;

export type TagTone = keyof typeof TAG_TONES;

export function Tag({
  tone = 'neutral',
  mono = false,
  className,
  children,
}: {
  tone?: TagTone;
  mono?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center gap-1 rounded-hc-sm px-2 whitespace-nowrap',
        mono ? 'hc-code-small' : 'hc-label font-normal',
        TAG_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Honeycomb's SectionHead: a small label, then a rule that runs to the edge. */
export function RuleLabel({
  children,
  meta,
}: {
  children: ReactNode;
  meta?: ReactNode;
}): ReactElement {
  return (
    <div className="flex items-center gap-3">
      <span className="hc-overline shrink-0 text-hc-fg-3">{children}</span>
      <span aria-hidden="true" className="h-px min-w-0 flex-1 bg-hc-line" />
      {meta ? <span className="hc-body-dense shrink-0 text-hc-fg-3">{meta}</span> : null}
    </div>
  );
}

type SectionProps = {
  id?: string;
  /** `canvas` is the page; `surface` is the white sheet laid on it; `dark` flips the theme. */
  tone?: 'canvas' | 'surface' | 'dark';
  className?: string;
  children: ReactNode;
};

export function Section({ id, tone = 'canvas', className, children }: SectionProps): ReactElement {
  return (
    <section
      id={id}
      data-theme={tone === 'dark' ? 'dark' : undefined}
      className={cn(
        'scroll-mt-14 border-b border-hc-line text-hc-fg',
        tone === 'surface' ? 'bg-hc-surface' : 'bg-hc-canvas',
        className,
      )}
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-20 sm:px-6 lg:py-24">{children}</div>
    </section>
  );
}

export function SectionHeading({
  title,
  description,
  className,
}: {
  title: string;
  description?: string;
  className?: string;
}): ReactElement {
  return (
    <div className={className}>
      <h2 className="max-w-3xl font-hc-serif text-3xl leading-tight font-normal text-balance text-hc-fg sm:text-4xl rtl:font-medium">
        {title}
      </h2>
      {description ? (
        <p className="mt-4 max-w-2xl font-hc-serif text-lg text-pretty text-hc-fg-2">
          {description}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A section whose heading stands in a column of its own, beside what it introduces. For the
 * sections that are a list to read down; the ones built around a panel keep the heading on top.
 */
export function SplitSection({
  heading,
  children,
  after,
  ...section
}: Omit<SectionProps, 'children'> & {
  heading: { title: string; description?: string };
  children: ReactNode;
  /** Shown under the two columns, across the section's whole width. */
  after?: ReactNode;
}): ReactElement {
  return (
    <Section {...section}>
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-12">
        <SectionHeading {...heading} className="lg:sticky lg:top-24 lg:col-span-4 lg:self-start" />
        <div className="min-w-0 lg:col-span-8">{children}</div>
      </div>
      {after}
    </Section>
  );
}

/** Figures and identifiers read left to right in either language. */
export function Ltr({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span dir="ltr" className={cn('inline-block', className)}>
      {children}
    </span>
  );
}
