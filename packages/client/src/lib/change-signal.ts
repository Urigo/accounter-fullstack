import { useEffect, useRef } from 'react';

type ChangeSignal = {
  /** Call after the change was made. */
  notify: () => void;
  /** Calls `listener` at every change. Returns the function that stops it. */
  subscribe: (listener: () => void) => () => void;
  /** Calls `onChange` at every change, wherever in the app it is made, while mounted. */
  useOnChange: (onChange: () => void) => void;
};

/**
 * Tells the screens that show a figure derived from something that it changed, so they read it
 * again. A module-level subscription list rather than a provider: what makes the change (a dialog,
 * a page) and what shows the figure (the header) sit under different roots.
 */
export function createChangeSignal(): ChangeSignal {
  const listeners = new Set<() => void>();

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    notify: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe,
    useOnChange: onChange => {
      const latest = useRef(onChange);
      useEffect(() => {
        latest.current = onChange;
      });
      useEffect(() => subscribe(() => latest.current()), []);
    },
  };
}
