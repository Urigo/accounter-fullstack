import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRelayEnvironment } from 'react-relay';
import {
  getFragment,
  getSelector,
  type GraphQLTaggedNode,
  type IEnvironment,
  type SingularReaderSelector,
} from 'relay-runtime';

/** The selector of a fragment on one record; null when the reference is. */
export function singularSelector(
  fragment: GraphQLTaggedNode,
  fragmentRef: unknown,
): SingularReaderSelector | null {
  const selector = getSelector(getFragment(fragment), fragmentRef);
  if (selector && selector.kind !== 'SingularReaderSelector') {
    throw new Error('useStoreFragments reads single records, not a plural fragment');
  }
  return selector as SingularReaderSelector | null;
}

/** What the store has of a fragment: null while any of it is missing. */
export function readSelector<TData>(
  environment: IEnvironment,
  selector: SingularReaderSelector | null,
): TData | null {
  if (!selector) {
    return null;
  }
  const snapshot = environment.lookup(selector);
  return snapshot.isMissingData ? null : (snapshot.data as TData);
}

/**
 * Reads one fragment for each of a list of records, from the store and without suspending: an
 * entry is null until that record's data is all there, then the data, kept current as the store
 * changes. For the `@defer`red part of each row, which arrives after the rows themselves.
 *
 * `useFragment` suspends while deferred data is on its way, and a component that suspends shows
 * again only through a Suspense retry, which React holds back until 300 ms after the last fallback
 * it showed (`FALLBACK_THROTTLE_MS`). Reading here, in the component that shows the rows, also
 * spares the rows a second render: data already in the store is there on the first.
 */
export function useStoreFragments<TData>(
  fragment: GraphQLTaggedNode,
  fragmentRefs: readonly unknown[],
): readonly (TData | null)[] {
  const environment = useRelayEnvironment();
  const selectors = useMemo(
    () => fragmentRefs.map(ref => singularSelector(fragment, ref)),
    [fragment, fragmentRefs],
  );
  // Bumped when the store changes any of the records, to read them again.
  const [version, setVersion] = useState(0);
  const readAgain = useCallback(() => setVersion(v => v + 1), []);
  const data = useMemo(() => {
    void version;
    return selectors.map(selector => readSelector<TData>(environment, selector));
  }, [environment, selectors, version]);
  useSelectorSubscriptions(
    selectors,
    useMemo(() => data.map(entry => entry === null), [data]),
    readAgain,
  );
  return data;
}

/**
 * Calls `onChange` whenever the store changes what any of the selectors read, and once at the
 * start if something arrived between the render and the subscriptions. `shownMissing` says, for
 * each selector, whether the render showed it as missing.
 */
export function useSelectorSubscriptions(
  selectors: readonly (SingularReaderSelector | null)[],
  shownMissing: readonly boolean[],
  onChange: () => void,
): void {
  const environment = useRelayEnvironment();
  const shown = useRef(shownMissing);
  useEffect(() => {
    shown.current = shownMissing;
  }, [shownMissing]);

  useEffect(() => {
    const subscriptions = selectors.flatMap(selector =>
      selector ? [environment.subscribe(environment.lookup(selector), onChange)] : [],
    );
    const missedUpdate = selectors.some(
      (selector, index) =>
        selector && shown.current[index] !== environment.lookup(selector).isMissingData,
    );
    if (missedUpdate) {
      onChange();
    }
    return () => {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
    };
  }, [environment, selectors, onChange]);
}
