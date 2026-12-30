import { useState, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils.js';
import { CollapsibleContent } from '../../../ui/collapsible.js';

/**
 * The content of a step's `Collapsible`. It is rendered when the step is first opened and from then
 * on only hidden: a plain `CollapsibleContent` unmounts when it closes, and with it goes anything
 * typed there and not saved yet, along with the question about unsaved changes.
 */
export function StepDetails({
  open,
  className,
  children,
}: {
  /** Whether the step is open, as its `Collapsible` is told */
  open: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  const [wasOpened, setWasOpened] = useState(open);
  if (open && !wasOpened) {
    setWasOpened(true);
  }
  return (
    <CollapsibleContent
      forceMount={wasOpened || undefined}
      className={cn('data-[state=closed]:hidden', className)}
    >
      {children}
    </CollapsibleContent>
  );
}
