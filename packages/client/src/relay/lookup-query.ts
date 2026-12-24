import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  createOperationDescriptor,
  fetchQuery,
  getRequest,
  stableCopy,
  type Environment,
  type GraphQLTaggedNode,
  type OperationDescriptor,
  type OperationType,
  type Subscription,
} from 'relay-runtime';
import { mutationGeneration } from '../helpers/mutation-generation.js';
import { getRelayEnvironment, useCurrentRelayEnvironment } from './environment.js';
import type { GraphQLError } from './incremental-delivery.js';

/**
 * Queries whose answers change only when someone edits them: the signed-in user's context, the
 * business's years and the lists the pickers offer. Many components read the same one, so each is
 * read once and shared, and its answer is reused:
 *
 * - for five minutes, so a change someone else made still shows within minutes;
 * - until any mutation is answered, by either GraphQL client: an edit anywhere may change a list.
 *
 * Past that, the next component to mount shows what is there while a request brings it up to date.
 * An answer with errors is never reused. The answers live in Relay's store, so they follow it (a
 * business renamed on its page is renamed in the pickers), and are dropped with it when the user or
 * the business scope changes.
 */
export const LOOKUP_TTL_MS = 5 * 60 * 1000;

/** Why a lookup has no answer, or only part of one. */
export class LookupError extends Error {
  readonly graphQLErrors: readonly GraphQLError[];
  /** Set when the server could not be reached. */
  readonly networkError: Error | undefined;

  constructor({
    graphQLErrors = [],
    networkError,
  }: {
    graphQLErrors?: readonly GraphQLError[];
    networkError?: Error;
  }) {
    super(networkError?.message ?? graphQLErrors[0]?.message ?? 'Request failed');
    this.name = 'LookupError';
    this.graphQLErrors = graphQLErrors;
    this.networkError = networkError;
  }
}

type LookupState = {
  data: unknown;
  /** Whether a request the readers should wait for is under way. */
  fetching: boolean;
  error: LookupError | undefined;
  /** Moves on when a request readers wait for is sent, and when any request is settled. */
  steps: number;
};

type Pending = {
  generation: number;
  promise: Promise<unknown>;
  /** Drops this request; whoever waits for it waits for `replacement` instead. */
  replaceWith: (replacement: Promise<unknown>) => void;
};

const NOT_READ: LookupState = { data: undefined, fetching: false, error: undefined, steps: 0 };

/** One lookup query with one set of variables, in one store. */
class Lookup {
  private state = NOT_READ;
  private readonly operation: OperationDescriptor;
  private readonly listeners = new Set<() => void>();
  private pending: Pending | null = null;
  /** The last answer without errors: when it was asked for, and after which mutation. */
  private answered: { sentAt: number; generation: number } | null = null;

  constructor(
    private readonly environment: Environment,
    private readonly query: GraphQLTaggedNode,
    variables: object,
  ) {
    this.operation = createOperationDescriptor(getRequest(query), variables);
    // Kept for as long as the store itself: there are few of these, and they are read again and
    // again by components that come and go.
    environment.retain(this.operation);
    environment.subscribe(environment.lookup(this.operation.fragment), snapshot => {
      if (!snapshot.isMissingData) {
        this.set({ data: snapshot.data });
      }
    });
  }

  readonly getState = (): LookupState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Whether a component that mounts now has to ask the server. */
  needsRead(): boolean {
    const now = this.pending ?? this.answered;
    if (!now || now.generation !== mutationGeneration()) {
      return true;
    }
    return !this.pending && Date.now() - this.answered!.sentAt >= LOOKUP_TTL_MS;
  }

  /** The answer: the one there is, the one on its way, or a new one. Rejects with a `LookupError`. */
  ensure(): Promise<unknown> {
    if (this.needsRead()) {
      return this.read();
    }
    return this.pending?.promise ?? Promise.resolve(this.state.data);
  }

  /**
   * Asks the server, whatever there is. In the `background`, readers are not told to wait: they
   * keep what they have until the answer replaces it.
   */
  read({ background = false }: { background?: boolean } = {}): Promise<unknown> {
    const errors: GraphQLError[] = [];
    const sentAt = Date.now();
    const generation = mutationGeneration();
    const earlier = this.pending;

    let settle!: { resolve: (value: unknown) => void; reject: (error: LookupError) => void };
    const promise = new Promise<unknown>((resolve, reject) => {
      settle = { resolve, reject };
    });
    // Not every reader waits for the promise; the state says the same.
    promise.catch(() => undefined);
    // Before the new request: Relay would join it to the one in flight, whose answer may be from
    // before the edit this read is to show.
    earlier?.replaceWith(promise);

    let subscription: Subscription | undefined;
    this.pending = {
      generation,
      promise,
      replaceWith: replacement => {
        subscription?.unsubscribe();
        settle.resolve(replacement);
      },
    };
    // Nothing changes for the readers when a background read starts, so they are not told.
    if (!background || this.state.data === undefined || this.state.fetching) {
      this.set({ fetching: true, steps: this.state.steps + 1 });
    }

    const finish = (error: LookupError | undefined): void => {
      this.pending = null;
      if (error) {
        this.answered = null;
      } else {
        this.answered = { sentAt, generation };
      }
      this.set({ fetching: false, error, steps: this.state.steps + 1 });
    };

    fetchQuery(this.environment, this.query, this.operation.request.variables, {
      fetchPolicy: 'network-only',
      networkCacheConfig: {
        metadata: { onErrors: (received: GraphQLError[]) => errors.push(...received) },
      },
    }).subscribe({
      start: started => {
        subscription = started;
      },
      complete: () => {
        this.set({ data: this.environment.lookup(this.operation.fragment).data });
        finish(errors.length > 0 ? new LookupError({ graphQLErrors: errors }) : undefined);
        settle.resolve(this.state.data);
      },
      error: (cause: Error) => {
        const error = new LookupError(
          errors.length > 0 ? { graphQLErrors: errors } : { networkError: cause },
        );
        finish(error);
        settle.reject(error);
      },
    });
    return promise;
  }

  private set(change: Partial<LookupState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const lookups = new WeakMap<Environment, Map<string, Lookup>>();

function lookupOf(environment: Environment, query: GraphQLTaggedNode, variables: object): Lookup {
  let ofEnvironment = lookups.get(environment);
  if (!ofEnvironment) {
    ofEnvironment = new Map();
    lookups.set(environment, ofEnvironment);
  }
  const key = `${getRequest(query).params.name}:${JSON.stringify(stableCopy(variables))}`;
  let lookup = ofEnvironment.get(key);
  if (!lookup) {
    lookup = new Lookup(environment, query, variables);
    ofEnvironment.set(key, lookup);
  }
  return lookup;
}

export type LookupResult<Data> = {
  /** The answer; undefined until there is one. It can be shown while `fetching` renews it. */
  data: Data | undefined;
  fetching: boolean;
  /** Why the last request failed. A field error can come with `data` for the rest. */
  error: LookupError | undefined;
};

const subscribeToNothing = (): (() => void) => () => undefined;
const notRead = (): LookupState => NOT_READ;

/**
 * Reads a lookup query, in the shape urql's `useQuery` gives: `[result, refresh]`. `refresh` asks
 * the server whatever there is. While `pause` is set it reads nothing and has no data. It needs no
 * `<RelayProvider>`.
 */
export function useLookupQuery<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
  { pause = false }: { pause?: boolean } = {},
): [LookupResult<TQuery['response']>, () => void] {
  const environment = useCurrentRelayEnvironment();
  const variablesKey = JSON.stringify(stableCopy(variables));
  const lookup = useMemo(
    () => (pause ? null : lookupOf(environment, query, JSON.parse(variablesKey) as object)),
    [environment, query, variablesKey, pause],
  );
  // What this component's own effect is about to do, so that `fetching` is already set in the
  // render before it.
  const plan = useMemo(
    () => ({ reads: lookup?.needsRead() ?? false, after: lookup?.getState().steps }),
    [lookup],
  );
  const state = useSyncExternalStore(
    lookup?.subscribe ?? subscribeToNothing,
    lookup?.getState ?? notRead,
  );

  useEffect(() => {
    void lookup?.ensure().catch(() => undefined);
  }, [lookup]);

  const refresh = useCallback(() => {
    void lookup?.read().catch(() => undefined);
  }, [lookup]);

  const result = {
    data: state.data as TQuery['response'] | undefined,
    fetching: state.fetching || (plan.reads && plan.after === state.steps),
    error: state.error,
  };
  return [result, refresh];
}

/**
 * The answer of a lookup query, for a route loader: the same read the components share. Rejects
 * with a `LookupError` when there is none.
 */
export function readLookup<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): Promise<TQuery['response']> {
  return lookupOf(getRelayEnvironment(), query, variables).ensure() as Promise<TQuery['response']>;
}

/**
 * Starts reading a lookup query before the component that shows it renders. Never rejects: that
 * component reports a failure.
 */
export function prefetchLookup<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): Promise<void> {
  return readLookup(query, variables).then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Reads a lookup query again without telling its readers to wait: what they show stays until the
 * answer replaces it, and stays if there is none.
 */
export function refreshLookup<TQuery extends OperationType>(
  query: GraphQLTaggedNode,
  variables: TQuery['variables'],
): Promise<void> {
  return lookupOf(getRelayEnvironment(), query, variables)
    .read({ background: true })
    .then(
      () => undefined,
      () => undefined,
    );
}
