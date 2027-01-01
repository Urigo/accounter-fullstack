import { useEffect, useState } from 'react';

/**
 * Whether `condition` has been true for `ms` without a break. For a button whose press cannot be
 * taken back: while it has only just appeared, or moved under the pointer, it takes no press that
 * was meant for what was there before, such as the second one of a double click.
 */
export function useHeldFor(condition: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!condition) {
      return;
    }
    const timer = setTimeout(() => setHeld(true), ms);
    return () => {
      clearTimeout(timer);
      setHeld(false);
    };
  }, [condition, ms]);
  return condition && held;
}
