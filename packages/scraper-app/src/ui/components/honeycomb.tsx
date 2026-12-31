import { useId, type ReactElement, type ReactNode } from 'react';
import { cn } from './accounter.js';

/**
 * The parts of Honeycomb, Hive's design system, that Accounter's own components don't cover. Hive's
 * packages are unpublished, so these are its small building blocks redone with Tailwind on the
 * same tokens (see `packages/client/src/styles/honeycomb/README.md`).
 */

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const DOT_TONES: Record<Tone, string> = {
  neutral: 'bg-hc-fg-3',
  info: 'bg-hc-info',
  success: 'bg-hc-success',
  warning: 'bg-(--hc-status-warning-fill)',
  danger: 'bg-hc-danger',
};

export function Dot({
  tone = 'neutral',
  pulse = false,
  label,
}: {
  tone?: Tone;
  pulse?: boolean;
  /** Read out where the dot stands alone; beside its word it says nothing more. */
  label?: string;
}): ReactElement {
  return (
    <span
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      className={cn(
        'inline-block size-[7px] shrink-0 rounded-full',
        DOT_TONES[tone],
        pulse && 'animate-pulse',
      )}
    />
  );
}

/** A state, as a dot and a word. */
export function Status({
  tone = 'neutral',
  pulse = false,
  className,
  children,
}: {
  tone?: Tone;
  pulse?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <span
      className={cn(
        'hc-body-dense inline-flex items-center gap-1.5 whitespace-nowrap text-hc-fg',
        className,
      )}
    >
      <Dot tone={tone} pulse={pulse} />
      {children}
    </span>
  );
}

/** A property of a thing: the kind of a row, a card's bank, an unsaved edit. */
export function Tag({
  tone = 'neutral',
  mono = false,
  children,
}: {
  tone?: 'neutral' | 'accent';
  mono?: boolean;
  children: ReactNode;
}): ReactElement {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-hc-sm px-2',
        mono ? 'hc-code-small' : 'hc-label',
        tone === 'accent' ? 'bg-hc-accent-soft text-hc-on-accent' : 'bg-hc-neutral text-hc-fg-2',
      )}
    >
      {children}
    </span>
  );
}

/** How many there are, beside the name of what is counted. */
export function Count({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="hc-label inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-hc-xs border border-hc-line-subtle bg-hc-raised px-1 tabular-nums text-hc-fg-2">
      {children}
    </span>
  );
}

const BANNER_TONES: Record<Tone, string> = {
  neutral: 'border-hc-line bg-hc-inset',
  info: 'border-(--hc-status-info-edge) bg-hc-info-bg',
  success: 'border-(--hc-status-success-edge) bg-hc-success-bg',
  warning: 'border-(--hc-status-warning-edge) bg-hc-warning-bg',
  danger: 'border-(--hc-status-danger-edge) bg-hc-danger-bg',
};

/**
 * Something that stays true until it is dealt with. What just happened is a toast instead.
 *
 * `title` says it in one line and `children` what to do about it; `actions` go at the end.
 */
export function Banner({
  tone = 'info',
  title,
  actions,
  role,
  label,
  className,
  children,
}: {
  tone?: Tone;
  title?: ReactNode;
  actions?: ReactNode;
  role?: 'alert' | 'status';
  /** Names the banner as a region of the page. */
  label?: string;
  className?: string;
  children?: ReactNode;
}): ReactElement {
  const Element = label ? 'section' : 'div';
  return (
    <Element
      role={role}
      aria-label={label}
      className={cn('rounded-hc-md border px-3.5 py-3', BANNER_TONES[tone], className)}
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 gap-2.5">
          <span className="flex h-5 items-center">
            <Dot tone={tone} />
          </span>
          <div className="min-w-0 flex-1 text-sm leading-5 text-hc-fg">
            {title && <p className="font-semibold wrap-anywhere">{title}</p>}
            {children && <div className={cn('text-hc-fg-2', title && 'mt-0.5')}>{children}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </Element>
  );
}

/** A screen's title and what it is for. Its actions sit at the end. */
export function PageHead({
  title,
  children,
  actions,
}: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}): ReactElement {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="max-w-[47.5rem] min-w-0">
        <h1 className="hc-voice-display text-hc-fg">{title}</h1>
        {children && <p className="mt-2 text-sm text-hc-fg-2">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The name of a part of a screen, with a rule to its end and what belongs beside it. */
export function SectionHead({
  title,
  level = 2,
  children,
}: {
  title: ReactNode;
  level?: 2 | 3;
  children?: ReactNode;
}): ReactElement {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex min-h-[18px] items-center gap-3">
      <Heading className="hc-overline shrink-0 text-hc-fg-3">{title}</Heading>
      <span aria-hidden="true" className="h-px flex-1 bg-hc-line-subtle" />
      {children && (
        <div className="hc-body-dense flex items-center gap-2 text-hc-fg-3">{children}</div>
      )}
    </div>
  );
}

/** One choice of a few, shown side by side. */
export function SegmentedControl<Value extends string>({
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  disabled?: boolean;
  onChange: (value: Value) => void;
}): ReactElement {
  // Radios of the same name are one group on the whole page.
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex h-9 items-center gap-0.5 rounded-hc-md bg-(--hc-bg-track) p-[3px]"
    >
      {options.map(option => (
        <label
          key={option.value}
          className={cn(
            'hc-control flex h-full cursor-pointer items-center rounded-hc-sm px-3 whitespace-nowrap text-hc-fg-2 transition-colors hover:text-hc-fg',
            'has-checked:bg-(--hc-bg-track-thumb) has-checked:text-hc-fg has-checked:shadow-hc-lift',
            'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-hc-focus',
            'has-disabled:cursor-default has-disabled:opacity-60',
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            value={option.value}
            checked={option.value === value}
            disabled={disabled}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export type StepState = 'waiting' | 'active' | 'done' | 'warning' | 'error' | 'off';

const STEP_BARS: Record<StepState, string> = {
  waiting: 'bg-hc-line',
  active: 'bg-hc-info animate-pulse',
  done: 'bg-hc-success',
  warning: 'bg-(--hc-status-warning-fill)',
  error: 'bg-hc-danger',
  off: 'bg-hc-line-subtle',
};

const STEP_WORDS: Record<StepState, string> = {
  waiting: 'waiting',
  active: 'in progress',
  done: 'done',
  warning: 'done, with a warning',
  error: 'failed',
  off: 'not read',
};

export type Step = {
  key: string;
  label: string;
  state: StepState;
  /** What it did so far, such as `12 new`. */
  detail?: string | undefined;
};

/** Steps that follow each other, each a bar with its name and what it did. */
export function Steps({ steps, label }: { steps: readonly Step[]; label: string }): ReactElement {
  return (
    <ol
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-1.5 gap-y-3"
    >
      {steps.map(step => (
        <li key={step.key} className="min-w-0">
          <span
            aria-hidden="true"
            className={cn('block h-[3px] rounded-full', STEP_BARS[step.state])}
          />
          <span
            className={cn(
              'hc-label mt-1.5 block truncate',
              step.state === 'active' ? 'text-hc-fg' : 'text-hc-fg-2',
            )}
            title={step.label}
          >
            {step.label}
            <span className="sr-only">: {STEP_WORDS[step.state]}</span>
          </span>
          <span className="hc-label block h-4 truncate tabular-nums text-hc-fg-3">
            {step.detail}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A setting: what it does, and its control at the end of the row. */
export function SettingRow({
  title,
  description,
  htmlFor,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** The control's id, so that a click anywhere on the text reaches it. */
  htmlFor: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-hc-line-subtle py-3 last:border-b-0">
      <div className="min-w-0 flex-1 basis-72">
        <label htmlFor={htmlFor} className="block cursor-pointer text-sm font-medium text-hc-fg">
          {title}
        </label>
        {description && (
          <p id={`${htmlFor}-description`} className="mt-0.5 text-sm text-hc-fg-2">
            {description}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}
