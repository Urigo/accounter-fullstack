import { getOperationAST, Kind, type DocumentNode } from 'graphql';
import { isAsyncIterable, Plugin } from 'graphql-yoga';
import { getLogger, serializeError } from '../observability/log.js';
import type { AccounterContext, DbRequestState } from '../shared/types/index.js';
import { requestIdOf } from './correlation-id-plugin.js';

const { log } = getLogger(import.meta.url);

export function dbCleanupPlugin(): Plugin<AccounterContext> {
  return {
    onContextBuilding({ context }) {
      // Cast to AccounterContext to avoid potential readonly issues or type mismatches
      // during initial context building phase.
      const accounterContext = context as AccounterContext;
      // One object, only ever mutated in place: DB clients see a per-module copy
      // of the context, which shares this reference but not later assignments.
      // See `DbRequestState`.
      const state: DbRequestState = {
        clientsToDispose: [],
        executionInFlight: false,
        disposed: false,
        requestId: requestIdOf(accounterContext.request),
        operationName: null,
        operationType: null,
      };
      accounterContext.dbRequest = state;

      // Dispose when the client goes away.
      //
      // `onExecuteDone` below only runs when execution *completes*. A request
      // the client cancels mid-flight (urql aborts the previous query on every
      // keystroke of a search box) rejects with an AbortError instead, so the
      // hook never fires and the request-scoped connection is never released:
      // it stays checked out of the pool, holding an open transaction, until
      // the process restarts. Postgres reports these as `idle in transaction`
      // with `wait_event = ClientRead`. Enough of them and the pool is gone and
      // every subsequent request hangs forever in `pool.connect()`.
      //
      // The abort is handled with `disposeWhenIdle` rather than `dispose`,
      // because the caller hanging up does not stop the operation this server is
      // already running — nothing can cancel the promise chain a resolver is on.
      // A document upload whose caller timed out mid-OCR still has a Cloudinary
      // upload and an INSERT ahead of it; pulling its connection there fails the
      // write with "TenantAwareDBClient is already disposed" and loses the work
      // for good. Deferring costs the pool a connection until the operation
      // finishes (or the watchdog reclaims it); yanking it costs the user a
      // document.
      const signal = accounterContext.request?.signal;
      if (signal) {
        if (signal.aborted) {
          void disposeClients(state, { whenIdle: true });
          return;
        }
        signal.addEventListener('abort', () => void disposeClients(state, { whenIdle: true }), {
          once: true,
        });
      }
    },
    onExecute({ args }) {
      const state = (args.contextValue as AccounterContext).dbRequest;
      if (state) {
        // Marks the window in which a quiet DB client belongs to a live request
        // rather than a leak. See `TenantAwareDBClient.operationInFlight`.
        state.executionInFlight = true;
        // Names the operation in DB log lines (leak reclaimed, session killed),
        // so a leak can be traced to the request that caused it.
        state.operationName = args.operationName ?? operationNameOf(args.document) ?? 'anonymous';
        // Credentials that only read write nothing outside a mutation.
        state.operationType = operationTypeOf(args.document, args.operationName);
      }

      return {
        async onExecuteDone({ result }) {
          // If the result is an async iterable (stream/defer), wrap it.
          // This allows us to defer cleanup until the entire stream is consumed or the connection is closed.
          // Standard onExecuteDone fires before the stream is completely consumed.
          if (Symbol.asyncIterator in result) {
            const originalIterator = result[Symbol.asyncIterator]();

            result[Symbol.asyncIterator] = () => ({
              next: async () => {
                const next = await originalIterator.next();
                if (next.done) {
                  await endExecution(state);
                }
                return next;
              },
              return: async () => {
                // If the stream is cancelled/closed early
                markAbandoned(state);
                await endExecution(state);
                return originalIterator.return
                  ? originalIterator.return()
                  : { done: true, value: undefined };
              },
              throw: async e => {
                markAbandoned(state);
                await endExecution(state);
                return originalIterator.throw
                  ? originalIterator.throw(e)
                  : { done: true, value: undefined };
              },
              [Symbol.asyncIterator]() {
                return this;
              },
            });
          } else {
            // Regular execution (single response), clean up immediately.
            // CRITICAL: Must await to ensure connections are released before response is sent.
            // Without await, connections accumulate under load faster than they're freed.
            await endExecution(state);
          }
        },
      };
    },
    onResultProcess({ result, resultProcessor }) {
      // A streamed (`@defer`) result Yoga can't send, because the request's `Accept` header has no
      // streaming type, is answered with a 406 and dropped unread. Its end never comes, so the
      // wrapper above never ends execution, and nothing aborts the request either: the 406 response
      // finished normally. The request's client would keep its connection, transaction open, until
      // the watchdog reclaimed it as a leak. Cancelling the stream ends execution through that
      // wrapper. Yoga picks its result processor before user plugins run, so a missing one here
      // means the 406.
      //
      // A caller that hangs up needs nothing here, even before the stream starts: the HTTP adapter
      // cancels the response body, and Yoga closes the result with it.
      if (resultProcessor || !isAsyncIterable(result)) {
        return;
      }
      void result[Symbol.asyncIterator]()
        .return?.()
        ?.catch(error => {
          log('error', 'db-refused-stream-cancel-failed', { error: serializeError(error) });
        });
    },
  };
}

/** The stream was closed before its end, so nobody gets what its resolvers are still loading. */
function markAbandoned(state: DbRequestState | undefined) {
  if (state && !state.disposed) {
    state.abandoned = true;
  }
}

/** Execution is over: nothing is in flight any more, so disposal is unconditional. */
async function endExecution(state: DbRequestState | undefined) {
  if (!state) {
    return;
  }
  state.executionInFlight = false;
  // Set before draining, so a client constructed while disposal is still
  // running is covered too. From here on nothing will dispose a newly
  // registered client, so TenantAwareDBClient must not hold a connection.
  state.disposed = true;
  await disposeClients(state);
}

function operationNameOf(document: DocumentNode | undefined): string | undefined {
  for (const definition of document?.definitions ?? []) {
    if (definition.kind === Kind.OPERATION_DEFINITION && definition.name) {
      return definition.name.value;
    }
  }
  return undefined;
}

function operationTypeOf(
  document: DocumentNode | undefined,
  operationName: string | null | undefined,
): DbRequestState['operationType'] {
  return (document && getOperationAST(document, operationName)?.operation) ?? null;
}

async function disposeClients(state: DbRequestState, options?: { whenIdle?: boolean }) {
  // Drained in place (never reassigned), so every holder of the state object
  // keeps seeing the live list. Emptying it first prevents double disposal.
  const clients = state.clientsToDispose.splice(0);

  const settled = await Promise.allSettled(
    clients.map(client =>
      options?.whenIdle && client.disposeWhenIdle ? client.disposeWhenIdle() : client.dispose(),
    ),
  );

  // End-of-execution disposal is final: whatever happened, there is no later
  // pass to hand these to, and the watchdog is the backstop for a failure.
  if (!options?.whenIdle) {
    return;
  }

  // A client that only *deferred* its disposal is still live and still owns a
  // connection, so it goes back on the list for the end-of-execution pass to
  // finish the job. So does one whose deferral *failed*: a rejection released
  // nothing, and dropping it here would strand a checked-out connection with
  // nothing left to release it.
  const unreleased = clients.filter((_, index) => {
    const outcome = settled[index];
    return outcome?.status !== 'fulfilled' || outcome.value === true;
  });
  if (unreleased.length) {
    state.clientsToDispose.unshift(...unreleased);
  }
}
