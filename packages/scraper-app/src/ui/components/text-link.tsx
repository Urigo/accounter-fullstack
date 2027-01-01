import type { ComponentProps, ReactElement } from 'react';
import { cn } from './accounter.js';

const LOOK =
  'font-medium text-hc-fg underline decoration-hc-line-emphasis underline-offset-3 hover:decoration-hc-fg hc-focus rounded-hc-xs';

/** A link in a sentence, to a page or a screen. */
export function TextLink({ className, children, ...props }: ComponentProps<'a'>): ReactElement {
  return (
    <a className={cn(LOOK, className)} {...props}>
      {children}
    </a>
  );
}

/** Something to press in a sentence, where a button would break the line. */
export function TextButton({ className, ...props }: ComponentProps<'button'>): ReactElement {
  return <button type="button" className={cn(LOOK, 'cursor-pointer', className)} {...props} />;
}
