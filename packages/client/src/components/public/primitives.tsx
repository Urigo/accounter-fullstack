import {
  useEffect,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type ElementType,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils.js';

export type PublicTone = 'ink' | 'paper' | 'mist';
export type PublicButtonVariant = 'primary' | 'secondary' | 'ghost';

export function publicButtonClass(
  variant: PublicButtonVariant = 'primary',
  className?: string,
): string {
  return cn('pub-btn', `pub-btn--${variant}`, className);
}

type PublicButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: PublicButtonVariant;
};

export function PublicButton({
  variant = 'primary',
  className,
  type = 'button',
  ...props
}: PublicButtonProps): ReactElement {
  return <button type={type} className={publicButtonClass(variant, className)} {...props} />;
}

type PublicLinkButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: PublicButtonVariant;
};

export function PublicLinkButton({
  variant = 'primary',
  className,
  children,
  ...props
}: PublicLinkButtonProps): ReactElement {
  return (
    <a className={publicButtonClass(variant, className)} {...props}>
      {children}
    </a>
  );
}

type SectionShellProps = HTMLAttributes<HTMLElement> & {
  id?: string;
  tone?: PublicTone;
  as?: 'section' | 'div' | 'footer' | 'header';
  containerClassName?: string;
  children: ReactNode;
};

export function SectionShell({
  id,
  tone = 'paper',
  as = 'section',
  className,
  containerClassName,
  children,
  ...rest
}: SectionShellProps): ReactElement {
  const Tag = as as ElementType;
  return (
    <Tag
      id={id}
      data-pub-tone={tone}
      className={cn('scroll-mt-24 py-20 sm:py-24 lg:py-32', className)}
      {...rest}
    >
      <div className={cn('pub-container', containerClassName)}>{children}</div>
    </Tag>
  );
}

export function DisplayHeading({
  as: Tag = 'h2',
  size = 'h2',
  className,
  children,
  id,
}: {
  as?: 'h1' | 'h2' | 'h3' | 'h4';
  size?: 'display' | 'h2' | 'h3';
  className?: string;
  children: ReactNode;
  id?: string;
}): ReactElement {
  return (
    <Tag id={id} className={cn(size === 'display' ? 'pub-display' : `pub-${size}`, className)}>
      {children}
    </Tag>
  );
}

export function Lede({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return <p className={cn('pub-lede', className)}>{children}</p>;
}

export function FigureCaption({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}): ReactElement {
  return <figcaption className={cn('pub-caption mt-3', className)}>{children}</figcaption>;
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

/** Copies a value to the clipboard and says so for a moment. Where the clipboard is refused it does nothing. */
export function CopyButton({
  value,
  label,
  copiedLabel,
  iconOnly = false,
  className,
}: {
  value: string;
  label: string;
  copiedLabel: string;
  iconOnly?: boolean;
  className?: string;
}): ReactElement {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return (): void => window.clearTimeout(timer);
  }, [copied]);

  const shown = copied ? copiedLabel : label;

  return (
    <button
      type="button"
      aria-label={shown}
      title={shown}
      className={publicButtonClass(
        'ghost',
        cn(iconOnly ? 'pub-btn--icon' : 'pub-btn--sm', className),
      )}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
    >
      {copied ? (
        <Check className="text-[var(--pub-accent-fg)]" aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {iconOnly ? null : <span>{shown}</span>}
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </button>
  );
}
