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
} from 'relay-runtime';
import { getRelayEnvironment, useCurrentRelayEnvironment } from './environment.js';
import { wasSentRecently } from './network.js';

declare const dataTypes: unique symbol;

/**
 * A Relay copy of a urql query (`src/relay/mirrored/`, written by `mirror-relay-documents.ts`),
 * typed with the urql query's own result and variables.
 */
export type MirroredQuery<Data, Variables> = GraphQLTaggedNode & {
  readonly [dataTypes]?: [Data, Variables];
};

/** How long a result fetched for a screen that has not mounted yet is kept in the store. */
const PRELOAD_HOLD_MS = 30_000;

/**
 * Fetches a mirrored query, for a route loader, and keeps the result in the store long enough for
 * the screen to read it there instead of asking again.
 */
export async function fetchMirroredQuery<Data, Variables extends object>(
  query: MirroredQuery<Data, Variables>,
  variables: Variables,
  networkCacheConfig?: CacheConfig,
  environment: Environment = getRelayEnvironment(),
): Promise<Data> {
  const operation = createOperationDescriptor(getRequest(query), variables);
  const hold = environment.retain(operation);
  setTimeout(() => hold.dispose(), PRELOAD_HOLD_MS);
  return (await fetchQuery(environment, query, variables, {
    fetchPolicy: 'network-only',
    networkCacheConfig,
  }).toPromise()) as Data;
}

/** Same as `QUIET_REQUEST` in `network.ts`, which this module does not import. */
const QUIET = { metadata: { quiet: true } };

export type MirroredQueryResult<Data> = {
  /** The data, from the store or the server; undefined until there is any. */
  data: Data | undefined;
  /** Whether a request for it is under way. */
  fetching: boolean;
  /** The failure of the last request, when it left nothing to show. */
  error: Error | undefined;
};

type Plan = {
  operation: OperationDescriptor;
  /** What the store has for it when the component asks: undefined when something is missing. */
  stored: unknown;
  /** Whether the stored data was fetched recently enough to show without asking again. */
  fresh: boolean;
};

type OwnResult = {
  operation: OperationDescriptor;
  /** What the read before this one showed, for `keepPreviousData`. */
  previousData?: unknown;
} & Partial<MirroredQueryResult<unknown>>;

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

function plan(environment: Environment, query: GraphQLTaggedNode, variables: object): Plan {
  const operation = createOperationDescriptor(getRequest(query), variables);
  const available = environment.check(operation).status === 'available';
  const stored = available ? environment.lookup(operation.fragment).data : undefined;
  const fresh =
    available && wasSentRecently(operation.request.node.params.name, operation.request.variables);
  return { operation, stored, fresh };
}

/**
 * Reads a mirrored query through Relay, in the shape urql's `useQuery` gives: `[result, refetch]`.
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
 * failures to the caller: they show in `error`, with no toast.
 */
export function useMirroredQuery<Data, Variables extends object>(
  query: MirroredQuery<Data, Variables>,
  variables: Variables,
  {
    pause = false,
    keepPreviousData = false,
    quiet = false,
  }: { pause?: boolean; keepPreviousData?: boolean; quiet?: boolean } = {},
): [MirroredQueryResult<Data>, () => Promise<void>] {
  const environment = useCurrentRelayEnvironment();
  const variablesKey = JSON.stringify(stableCopy(variables));
  // The value, not the object, decides when this is a new read.
  const current = useMemo(
    () => plan(environment, query, JSON.parse(variablesKey) as object),
    [environment, query, variablesKey],
  );
  const [own, setOwn] = useState<OwnResult | null>(null);

  useEffect(() => {
    if (pause) {
      return;
    }
    const { operation, fresh } = current;
    const hold = environment.retain(operation);
    const updates = environment.subscribe(environment.lookup(operation.fragment), snapshot => {
      if (!snapshot.isMissingData) {
        setOwn(previous => ({ ...resultOf(previous, operation), data: snapshot.data }));
      }
    });
    const request = fresh
      ? null
      : fetchQuery(environment, query, operation.request.variables, {
          fetchPolicy: 'network-only',
          networkCacheConfig: quiet ? QUIET : undefined,
        }).subscribe({
          start: () => setOwn(previous => ({ ...resultOf(previous, operation), fetching: true })),
          next: () => {
            const { data } = environment.lookup(operation.fragment);
            setOwn(previous => ({
              ...resultOf(previous, operation),
              data,
              fetching: false,
              error: undefined,
            }));
          },
          error: (error: Error) =>
            setOwn(previous => ({ ...resultOf(previous, operation), error, fetching: false })),
        });
    return () => {
      request?.unsubscribe();
      updates.dispose();
      hold.dispose();
    };
  }, [environment, query, current, pause, quiet]);

  const refetch = useCallback(async (): Promise<void> => {
    const { operation } = current;
    setOwn(previous => ({ ...resultOf(previous, operation), fetching: true }));
    try {
      await fetchQuery(environment, query, operation.request.variables, {
        fetchPolicy: 'network-only',
        networkCacheConfig: quiet ? QUIET : undefined,
      }).toPromise();
      const { data } = environment.lookup(operation.fragment);
      setOwn(previous => ({
        ...resultOf(previous, operation),
        data,
        fetching: false,
        error: undefined,
      }));
    } catch (error) {
      setOwn(previous => ({
        ...resultOf(previous, operation),
        error: error instanceof Error ? error : new Error(String(error)),
        fetching: false,
      }));
    }
  }, [environment, query, current, quiet]);

  // A result of an earlier read (other variables, another environment) is not this one's.
  const mine = own?.operation === current.operation ? own : null;
  const earlier = keepPreviousData ? resultOf(own, current.operation).previousData : undefined;
  const data = (mine && 'data' in mine ? mine.data : (current.stored ?? earlier)) as
    Data | undefined;
  const result: MirroredQueryResult<Data> = {
    data,
    fetching: pause ? false : (mine?.fetching ?? !current.fresh),
    error: data === undefined ? mine?.error : undefined,
  };
  return [result, refetch];
}
