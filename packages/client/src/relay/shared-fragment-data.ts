/**
 * Data a Relay query read through a copy of a urql fragment (`sharedFragments_*`, spread with
 * `@relay(mask: false)`), typed for the component urql screens share that reads that fragment.
 *
 * The copy holds the urql fragment's fields (`shared-fragments.test.ts` keeps it so), so only the
 * type changes: the urql fragment's type is masked, and Relay's lists are read-only.
 */
export function asUrqlFragment<T>(data: unknown): T {
  return data as T;
}
