import { getOperationName, type Exchange, type Operation, type OperationResult } from 'urql';
import { filter, map, merge, pipe, share, tap } from 'wonka';

/**
 * The urql queries whose answers change only when someone edits them: the signed-in user's
 * context, the admin context's years, and the lists the pickers offer. Every other query keeps
 * going to the network each time.
 */
export const LOOKUP_QUERIES: ReadonlySet<string> = new Set([
  'UserContext',
  'BusinessYearRange',
  'AllBusinesses',
  'AllCountries',
  'AllSortCodes',
  'AllTags',
  'AllTaxCategories',
  'AllFinancialEntities',
  'AllAdminBusinesses',
  'AllFinancialAccounts',
  'AllSecurityBusinesses',
  'AllClients',
]);

/** How long an answer is reused, so a change someone else made still shows within minutes. */
export const LOOKUP_CACHE_TTL_MS = 5 * 60 * 1000;

type Entry = { result: OperationResult; storedAt: number };

/**
 * A cache for the queries named in `queries`, and only those. urql has no cache otherwise (see
 * `getUrqlClient`), so a screen fetched every list again each time it mounted.
 *
 * - A `cache-first` request (the default) for a query answered less than `ttlMs` ago gets that
 *   answer, synchronously, without a request.
 * - Any other policy (`network-only`, used by explicit refreshes) goes to the network, and its
 *   answer replaces the stored one.
 * - Every mutation clears the whole cache: an edit anywhere may change one of the lists, and the
 *   next read fetches them again.
 *
 * The cache belongs to one client. A new client (a business scope switch, a sign-out) starts empty.
 */
export function lookupCacheExchange(
  queries: ReadonlySet<string> = LOOKUP_QUERIES,
  ttlMs: number = LOOKUP_CACHE_TTL_MS,
  now: () => number = Date.now,
): Exchange {
  return ({ forward }) =>
    operations$ => {
      const cache = new Map<number, Entry>();
      const answeredFromCache = new WeakSet<Operation>();

      const isLookup = (operation: Operation): boolean =>
        operation.kind === 'query' && queries.has(getOperationName(operation.query) ?? '');

      const cachedEntry = (operation: Operation): Entry | undefined => {
        if (!isLookup(operation) || operation.context.requestPolicy !== 'cache-first') {
          return undefined;
        }
        const entry = cache.get(operation.key);
        if (entry && now() - entry.storedAt < ttlMs) {
          return entry;
        }
        cache.delete(operation.key);
        return undefined;
      };

      const shared$ = share(operations$);

      const cached$ = pipe(
        shared$,
        filter(operation => {
          if (cachedEntry(operation)) {
            answeredFromCache.add(operation);
            return true;
          }
          return false;
        }),
        map((operation): OperationResult => ({
          ...cache.get(operation.key)!.result,
          operation,
          stale: false,
        })),
      );

      const forwarded$ = pipe(
        shared$,
        filter(operation => !answeredFromCache.has(operation)),
        forward,
        tap(result => {
          const { operation } = result;
          if (operation.kind === 'mutation') {
            cache.clear();
          } else if (isLookup(operation) && result.data && !result.error && !result.hasNext) {
            cache.set(operation.key, { result, storedAt: now() });
          }
        }),
      );

      return merge([cached$, forwarded$]);
    };
}
