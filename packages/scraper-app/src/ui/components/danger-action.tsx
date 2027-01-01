import type { ComponentProps, ReactElement } from 'react';
import { AlertDialogAction, cn } from './accounter.js';

/**
 * The button of a dialog that deletes or discards something. The client's own action is the primary
 * button, whose yellow edge and pressed fill are taken off here along with its background. The text
 * takes the surface colour, which reads well on the red of either theme; white does not on the dark
 * theme's.
 */
export function DangerAction({
  className,
  ...props
}: ComponentProps<typeof AlertDialogAction>): ReactElement {
  return (
    <AlertDialogAction
      className={cn(
        'bg-hc-danger text-hc-surface inset-ring-0 hover:bg-hc-danger/90 active:bg-hc-danger/80',
        className,
      )}
      {...props}
    />
  );
}
