import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from 'react';

/** What a screen shows while its chunk loads: set by the route (`withSuspense` in `config.tsx`). */
export const ScreenFallbackContext = createContext<ReactNode>(null);

/**
 * A screen loaded from its own chunk, like `React.lazy`, but without suspending.
 *
 * A component that suspends shows again only through a Suspense retry, and React holds back a
 * retry until 300 ms after the fallback it replaced appeared (`FALLBACK_THROTTLE_MS`). So with
 * `React.lazy` every screen came in up to 300 ms after its chunk had loaded, and whatever its
 * first render showed (rows whose data was already in, say) waited with it. Here the screen shows
 * its fallback, and a state update renders the screen as soon as the chunk is in.
 *
 * The chunk is requested on the first render. A chunk that fails to load is thrown to the route's
 * error element, as `React.lazy` does; the next mount tries again.
 */
// Typed like `React.lazy`, which takes any component.
// oxlint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyScreen<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
): ComponentType<ComponentProps<T>> & { preload: () => Promise<unknown> } {
  type P = ComponentProps<T>;
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  const start = (): Promise<ComponentType<P>> => {
    if (!pending) {
      const request = load().then(
        module => {
          loaded = module.default;
          return module.default;
        },
        (error: unknown) => {
          pending = undefined;
          throw error;
        },
      );
      // Whoever mounted the screen handles a failure; this keeps it from also being reported as
      // unhandled when nobody is mounted to see it.
      request.catch(() => undefined);
      pending = request;
    }
    return pending;
  };

  function LazyScreen(props: P): ReactNode {
    const fallback = useContext(ScreenFallbackContext);
    const [screen, setScreen] = useState<ComponentType<P> | undefined>(() => loaded);
    const [error, setError] = useState<Error | null>(null);
    if (!screen) {
      void start();
    }

    useEffect(() => {
      if (screen) {
        return;
      }
      let mounted = true;
      start().then(
        // A transition, so the screen renders in slices rather than in one long task.
        component => mounted && startTransition(() => setScreen(() => component)),
        (failure: unknown) =>
          mounted && setError(failure instanceof Error ? failure : new Error(String(failure))),
      );
      return () => {
        mounted = false;
      };
    }, [screen]);

    if (error) {
      throw error;
    }
    const Screen = screen;
    return Screen ? <Screen {...props} /> : fallback;
  }
  // Once this settles, the screen's first render is the screen itself, with no fallback before it.
  return Object.assign(LazyScreen, { preload: start });
}
