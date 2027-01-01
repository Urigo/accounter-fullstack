import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createOperationDescriptor,
  fetchQuery,
  getRequest,
  stableCopy,
  type CacheConfig,
  type Environment,
  type GraphQLTaggedNode,
  type OperationDescriptor,
  type OperationType,
} from 'relay-runtime';
import { answerError } from '../helpers/response-error.js';
import { getRelayEnvironment, useCurrentRelayEnvironment } from './environment.js';
import { errorsInAnswer, wasSentBeforeSave, wasSentRecently } from './network.js';

/** How long a result fetched for a screen that has not mounted yet is kept in the store. */
const PRELOAD_HOLD_MS = 30_000;

/**
 * Fetches a query, for a route loader, and keeps the result in the store long enough for the screen
 * to read it there instead of asking again.
 */
export async function fetchSectionQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  networkCacheConfig?: CacheConfig,
  environment: Environment = getRelayEnvironment(),
): Promise<TQuery['response']> {
  const operation = createOperationDescriptor(getRequest(query), variables);
  const hold = environment.retain(operation);
  setTimeout(() => hold.dispose(), PRELOAD_HOLD_MS);
  return (await fetchQuery(environment, query, variables, {
    fetchPolicy: 'network-only',
    networkCacheConfig,
  }).toPromise()) as TQuery['response'];
}

/** Same as `QUIET_REQUEST` in `network.ts`, which this module does not import. */
const QUIET = { metadata: { quiet: true } };

/**
 * Fetches a query nobody is reading yet, for a prefetch: a section the user is about to open reads
 * it from the store with no request of its own (`useSectionQuery` takes data sent for less than
 * `FRESH_MS` as it is). Nothing is sent when the same query and variables went out a moment ago,
 * or are on their way: then it returns null. Otherwise it resolves once the data has arrived, or
 * the request failed, which raises no toast: the section asks again when it opens, and reports.
 */
export function prefetchSectionQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  environment: Environment = getRelayEnvironment(),
): Promise<void> | null {
  // `wasSentRecently` compares in Relay's form of the variables, where a variable left out is null:
  // `{ from: undefined }` and `{ from: null }` are one request.
  if (wasSentRecently(query, variables)) {
    return null;
  }
  const operation = createOperationDescriptor(getRequest(query), variables);
  const hold = environment.retain(operation);
  setTimeout(() => hold.dispose(), PRELOAD_HOLD_MS);
  return new Promise(resolve => {
    fetchQuery(environment, query, operation.request.variables, {
      fetchPolicy: 'network-only',
      networkCacheConfig: QUIET,
    }).subscribe({
      // Its first part is what the section shows first; deferred parts follow on their own.
      next: () => resolve(),
      error: () => resolve(),
      complete: () => resolve(),
    });
  });
}

export type SectionQueryResult<Data> = {
  /** The data, from the store or the server; undefined until there is any. */
  data: Data | undefined;
  /** Whether a request for it is under way. */
  fetching: boolean;
  /**
   * The failure of the last request, when it left nothing to show; with `quiet`, always, errors
   * beside data included.
   */
  error: Error | undefined;
  /** Whether parts of its answer (`@defer`, `@stream`) are still to come. */
  hasNext: boolean;
};

type Plan = {
  operation: OperationDescriptor;
  /** What the store has for it when the component asks: undefined when something is missing. */
  stored: unknown;
  /** Whether the stored data was fetched recently enough to show without asking again. */
  fresh: boolean;
};

/** What went wrong with a part of the query's answer, if anything. */
function partialFailure(query: GraphQLTaggedNode, variables: object): Error | undefined {
  const errors = errorsInAnswer(query, variables);
  return errors.length > 0 ? answerError(errors) : undefined;
}

type OwnResult = {
  operation: OperationDescriptor;
  /** What the read before this one showed, for `keepPreviousData`. */
  previousData?: unknown;
} & Partial<SectionQueryResult<unknown>>;

/** The result of `operation`, started afresh when `previous` belongs to another read. */
function resultOf(previous: OwnResult | null, operation: OperationDescriptor): OwnResult {
  if (previous?.operation === operation) {
    return previous;
  }
  return {
    operation,
    previousData: previous && 'data' in previous ? previous.data : previous?.previousData,
  };
}

/** What the store has for the operation now, and whether that can be shown without asking again. */
function inStore(
  environment: Environment,
  query: GraphQLTaggedNode,
  operation: OperationDescriptor,
): Pick<Plan, 'stored' | 'fresh'> {
  const { variables } = operation.request;
  const available = environment.check(operation).status === 'available';
  const stored = available ? environment.lookup(operation.fragment).data : undefined;
  // An answer that brought errors is asked for again, so the section can report them, or recover.
  const fresh =
    available && wasSentRecently(query, variables) && errorsInAnswer(query, variables).length === 0;
  return { stored, fresh };
}

function plan(
  environment: Environment,
  query: GraphQLTaggedNode,
  variables: object,
  asAnswered: boolean,
): Plan {
  const operation = createOperationDescriptor(getRequest(query), variables);
  return asAnswered
    ? { operation, stored: undefined, fresh: false }
    : { operation, ...inStore(environment, query, operation) };
}

/**
 * Reads the query of a section (a tab, a card) through Relay, in the shape urql's `useQuery` gives:
 * `[result, refetch]`. Its fragments are read by the components that declare them (`useFragment`).
 *
 * What the store has is shown at once. It is used as it is when it was fetched in the last 30
 * seconds (as by the route loader); older data shows while a request brings it up to date, and with
 * nothing stored the request is the only source. Later changes in the store (a refetch, an edit
 * written into it) show as they happen.
 *
 * It needs no `<RelayProvider>`: it reads the current environment itself. The variables need not be
 * memoized; a change in their value is a new read, which shows nothing of the last one, unless
 * `keepPreviousData` is set (as urql does): then the last read's data stays until the new one is in,
 * for a section whose own controls change the variables (a year, an account). `quiet` leaves
 * failures to the caller: they show in `error`, with no toast, also when only a part of the answer
 * failed (a field that is null for its error). `unscoped` sends the request
 * without the business scope, for what is about the user rather than one business's books.
 *
 * `asAnswered` returns each answer as the server gave it and does not follow the store, neither for
 * what it had before nor for later changes: for a screen that copies the data into a draft the user
 * edits, where a change to an object it shows (a renamed business) must not start the draft over.
 */
export function useSectionQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  {
    pause = false,
    keepPreviousData = false,
    quiet = false,
    unscoped = false,
    asAnswered = false,
  }: {
    pause?: boolean;
    keepPreviousData?: boolean;
    quiet?: boolean;
    unscoped?: boolean;
    asAnswered?: boolean;
  } = {},
): [SectionQueryResult<TQuery['response']>, () => Promise<void>] {
  const environment = useCurrentRelayEnvironment();
  const networkCacheConfig = useMemo(
    () => (quiet || unscoped ? { metadata: { quiet, unscoped } } : undefined),
    [quiet, unscoped],
  );
  const variablesKey = JSON.stringify(stableCopy(variables));
  // The value, not the object, decides when this is a new read.
  const current = useMemo(
    () => plan(environment, query, JSON.parse(variablesKey) as object, asAnswered),
    [environment, query, variablesKey, asAnswered],
  );
  const [own, setOwn] = useState<OwnResult | null>(null);

  useEffect(() => {
    if (pause) {
      return;
    }
    const { operation } = current;
    const hold = environment.retain(operation);
    // Another query can bring an object this one reads too, without the fields its fragments need,
    // which `isMissingData` does not see. Until its own answer is in, only the whole of it counts.
    let answered = current.stored !== undefined;
    const updates = asAnswered
      ? null
      : environment.subscribe(environment.lookup(operation.fragment), snapshot => {
          answered ||= environment.check(operation).status !== 'missing';
          if (answered && !snapshot.isMissingData) {
            setOwn(previous => ({ ...resultOf(previous, operation), data: snapshot.data }));
          }
        });
    // The answer to a request sent elsewhere (a route loader's) can arrive after this was rendered
    // and before it gets here. There is no request left to join then, and asking would send it twice.
    const arrived =
      current.fresh || asAnswered || environment.isRequestActive(operation.request.identifier)
        ? null
        : inStore(environment, query, operation);
    if (arrived?.fresh) {
      setOwn(previous => ({
        ...resultOf(previous, operation),
        data: arrived.stored,
        fetching: false,
        error: undefined,
        hasNext: false,
      }));
    }
    const fresh = current.fresh || arrived?.fresh;
    const request = fresh
      ? null
      : fetchQuery(environment, query, operation.request.variables, {
          fetchPolicy: 'network-only',
          networkCacheConfig,
        }).subscribe({
          start: () =>
            setOwn(previous => ({
              ...resultOf(previous, operation),
              fetching: true,
              hasNext: true,
            })),
          next: () => {
            answered = true;
            const { data } = environment.lookup(operation.fragment);
            setOwn(previous => ({
              ...resultOf(previous, operation),
              data,
              fetching: false,
              error: partialFailure(query, operation.request.variables),
            }));
          },
          complete: () =>
            setOwn(previous => ({ ...resultOf(previous, operation), hasNext: false })),
          error: (error: Error) =>
            setOwn(previous => ({
              ...resultOf(previous, operation),
              error,
              fetching: false,
              hasNext: false,
            })),
        });
    return () => {
      request?.unsubscribe();
      updates?.dispose();
      hold.dispose();
    };
  }, [environment, query, current, pause, networkCacheConfig, asAnswered]);

  const refetch = useCallback(async (): Promise<void> => {
    const { operation } = current;
    /** `answered` at the first part of the answer, `ended` once no part is still to come. */
    const ask = () => {
      const answered = Promise.withResolvers<void>();
      const ended = Promise.withResolvers<void>();
      fetchQuery(environment, query, operation.request.variables, {
        fetchPolicy: 'network-only',
        networkCacheConfig,
      }).subscribe({
        next: () => answered.resolve(),
        error: (error: Error) => {
          answered.reject(error);
          ended.resolve();
        },
        complete: () => {
          answered.resolve();
          ended.resolve();
        },
      });
      return { answered: answered.promise, ended: ended.promise };
    };
    setOwn(previous => ({ ...resultOf(previous, operation), fetching: true }));
    try {
      // Relay joins a request to the same one already under way. When that was sent before the
      // save this refetch is to show, its answer is from before the save too: ask again, once its
      // deferred parts are in, or the second request would join it as well.
      const first = ask();
      await first.answered;
      if (wasSentBeforeSave(query, operation.request.variables)) {
        await first.ended;
        await ask().answered;
      }
      const { data } = environment.lookup(operation.fragment);
      setOwn(previous => ({
        ...resultOf(previous, operation),
        data,
        fetching: false,
        error: partialFailure(query, operation.request.variables),
      }));
    } catch (error) {
      setOwn(previous => ({
        ...resultOf(previous, operation),
        error: error instanceof Error ? error : new Error(String(error)),
        fetching: false,
      }));
    }
  }, [environment, query, current, networkCacheConfig]);

  // A result of an earlier read (other variables, another environment) is not this one's.
  const mine = own?.operation === current.operation ? own : null;
  // Once this read has failed, the last one's data would pass for its answer.
  const earlier =
    keepPreviousData && !mine?.error ? resultOf(own, current.operation).previousData : undefined;
  const data = (mine && 'data' in mine ? mine.data : (current.stored ?? earlier)) as
    TQuery['response'] | undefined;
  const result: SectionQueryResult<TQuery['response']> = {
    data,
    fetching: pause ? false : (mine?.fetching ?? !current.fresh),
    error: data === undefined || quiet ? mine?.error : undefined,
    hasNext: !pause && (mine?.hasNext ?? !current.fresh),
  };
  return [result, refetch];
}
