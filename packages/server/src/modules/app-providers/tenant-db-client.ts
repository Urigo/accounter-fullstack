import { AsyncLocalStorage } from 'node:async_hooks';
import { GraphQLError } from 'graphql';
import { CONTEXT, Inject, Injectable, Optional, Scope } from 'graphql-modules';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { RequestAbandonedError } from '../../observability/abandoned-request.js';
import { getLogger, LOG_SCOPES, serializeError } from '../../observability/log.js';
import { resolveWriteTargetBusinessId } from '../../shared/helpers/auth-scope.js';
import {
  isReadOnlyAuth,
  isReadOnlyTransactionError,
  readOnlyWriteError,
} from '../../shared/helpers/read-only-role.js';
import type { AuthContext } from '../../shared/types/auth.js';
import type { DbRequestState } from '../../shared/types/index.js';
import { AuthContextProvider } from '../auth/providers/auth-context.provider.js';
import { commitMayHaveApplied, transactionOutcomeUnknown } from './commit-outcome.js';
import { DBProvider } from './db.provider.js';
import { SessionLock } from './session-lock.js';

// The DB client's lines (leaks, disposal, connection errors) share the `db` module with the pool's.
const { log } = getLogger(import.meta.url, { module: LOG_SCOPES.db });

/**
 * Statements that may modify data (or session/schema state). Used to decide
 * whether a stand-alone query must be committed immediately (durability before
 * the response) or may stay in the request-scoped read transaction. Word-bound
 * so column names like `updated_at` don't match. False positives only cost an
 * extra COMMIT + re-BEGIN; false negatives are still committed at request end.
 */
const DATA_MODIFYING_SQL =
  /\b(insert|update|delete|merge|truncate|create|alter|drop|grant|revoke|copy|call|do|refresh|lock|setval|set_config|vacuum|cluster|reindex)\b/i;

export function isDataModifyingQuery(text: string): boolean {
  return DATA_MODIFYING_SQL.test(text);
}

/**
 * How many times a read is sent again after failing only because another statement aborted the
 * session. Each attempt runs on a newer session than the last, so this only runs out when several
 * statements of one request fail one after another.
 */
const MAX_ABORTED_SESSION_RETRIES = 5;

/** Postgres 25P02: a statement ran in a transaction that an earlier statement had already failed. */
/**
 * The statement's first non-blank line, cut to 120 characters, for the leak watchdog. Unlike
 * `text.trim().split('\n')[0]` it copies only that line, not the whole statement.
 */
function firstLine(text: string): string {
  let start = 0;
  while (start < text.length && text.charCodeAt(start) <= 32) {
    start++;
  }
  const newline = text.indexOf('\n', start);
  const end = Math.min(newline === -1 ? text.length : newline, start + 120);
  return text.slice(start, end).trimEnd();
}

function isAbortedTransactionError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === '25P02';
}

/**
 * Switches pg's pipeline mode on a checked-out connection. pg reads the flag on every query, so it
 * can change while nothing is queued on the connection: when a session takes the connection, and
 * again before it goes back to the pool, so other borrowers get the ordinary one-at-a-time mode.
 */
function setPipelineMode(client: PoolClient, on: boolean): void {
  (client as PoolClient & { pipeline: boolean }).pipeline = on;
}

/**
 * What `transaction()` keeps for the code running inside one of its scopes.
 *
 * `siblings` orders the work issued directly in the scope: a nested scope holds it exclusively
 * for as long as its savepoint is open, and a stand-alone write holds it shared. Reads do not take
 * it, and neither does what a callback sends on the connection it is handed. Each scope has its
 * own, so a nested scope never waits for the scope that contains it.
 *
 * A scope whose callback returned closes when the writes and nested scopes under way in it are
 * done, so they are saved with it. One whose callback failed closes at once, and whatever is still
 * under way in it goes down with it: see {@link scopeIsOver}.
 */
interface TransactionScope {
  siblings: SessionLock;
  /** The scope this one is nested in, or null for the outermost. */
  parent: TransactionScope | null;
  /** 1 for the outermost scope, 2 for one nested in it, and so on. Names a nested one's savepoint. */
  depth: number;
  /**
   * Set when the callback of a nested scope has returned. What the scope starts from then on takes
   * its turn in the scope around it: see {@link siblingsOf}.
   */
  returned: boolean;
  /** Set when a nested scope is rolled back to its savepoint. */
  undone: boolean;
  /**
   * The outermost scope this one is part of: its own for the outermost, shared by every scope
   * nested in it. `ended` is set when that transaction is about to be committed or rolled back.
   *
   * Work started inside a transaction can outlive it: a call that was not awaited, or the
   * resolvers still running when a failed operation is rolled back. It still carries the scope,
   * so without this a write it issued afterwards would open a session of its own and be saved,
   * outside the transaction it was written for and after that one was rolled back.
   */
  root: { ended: boolean };
}

function newScope(parent: TransactionScope | null): TransactionScope {
  return {
    siblings: new SessionLock(),
    parent,
    depth: parent ? parent.depth + 1 : 1,
    returned: false,
    undone: false,
    root: parent ? parent.root : { ended: false },
  };
}

/**
 * What orders the work issued in `scope`: its own `siblings` or, once its callback has returned,
 * those of the nearest scope around it whose callback has not.
 */
function siblingsOf(scope: TransactionScope): SessionLock {
  let current = scope;
  while (current.returned && current.parent) {
    current = current.parent;
  }
  return current.siblings;
}

/**
 * Whether it is too late for `scope` to change anything: its transaction has ended, or this scope
 * or one around it was rolled back to its savepoint.
 */
function scopeIsOver(scope: TransactionScope): boolean {
  if (scope.root.ended) {
    return true;
  }
  for (let current: TransactionScope | null = scope; current; current = current.parent) {
    if (current.undone) {
      return true;
    }
  }
  return false;
}

function ensureNotOver(scope: TransactionScope): void {
  if (scopeIsOver(scope)) {
    throw transactionEnded();
  }
}

/** The error for a write that belongs to a transaction which is already over. */
function transactionEnded(): GraphQLError {
  return new GraphQLError(
    'This write belongs to a database transaction that has already ended, so it was not run: it could no longer be saved or undone with the rest.',
    { extensions: { code: 'TRANSACTION_ENDED' } },
  );
}

/** How closing a session went; see `endSession`. */
type SessionEnd =
  { outcome: 'done' } | { outcome: 'not-committed' } | { outcome: 'unknown'; error: unknown };

/** The error for work whose commit did not happen, or no longer can: its connection was lost. */
function transactionNotCommitted(): GraphQLError {
  return new GraphQLError('The transaction could not be committed; nothing was saved.', {
    extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
  });
}

/**
 * Clients currently holding a checked-out pooled connection, so a leaked one
 * can be found and reclaimed. A client that is never disposed holds that
 * connection *and* an open transaction forever: Postgres reports it as `idle
 * in transaction` with `wait_event = ClientRead`, and the pool loses the slot
 * permanently. Once the leak count reaches the pool's `max`, every request
 * hangs in `pool.connect()`.
 *
 * Membership is tied to holding a connection rather than to the client's
 * lifetime, so the set stays bounded by the pool size no matter how many
 * clients are constructed or whether anything disposes them.
 */
const connectionHolders = new Set<TenantAwareDBClient>();

export interface TenantDbClientStats {
  /** Clients holding a checked-out connection right now. */
  holdingConnection: number;
  /** Longest any holder has gone without issuing a query. */
  maxIdleMs: number;
}

export function getTenantDbClientStats(): TenantDbClientStats {
  const now = Date.now();
  let maxIdleMs = 0;

  for (const client of connectionHolders) {
    maxIdleMs = Math.max(maxIdleMs, now - client.lastActivityAt);
  }

  return { holdingConnection: connectionHolders.size, maxIdleMs };
}

export interface WatchdogOptions {
  /** Force-dispose a client idle for longer than this. */
  maxIdleMs: number;
  /**
   * Ceiling for a client whose GraphQL operation is *still executing*.
   *
   * A request can legitimately go quiet on the database for minutes while it
   * does external work — a document upload fetches the file, pushes it to
   * Cloudinary and waits on OCR before it writes anything. Reclaiming its client
   * on the plain idle rule would leave the request alive but its database
   * connection gone, so the write at the end fails with "already disposed" after
   * all that work. Such a client is therefore given a longer rope; it is not
   * exempt, because the flag saying it is executing lives on a request context
   * that a missed hook could leave set forever.
   *
   * Defaults to {@link maxIdleMs} when unset.
   */
  activeMaxIdleMs?: number;
  /**
   * Ceiling for a client whose caller has already hung up.
   *
   * Disposal is deferred for these (the operation keeps running and still has to
   * write), so this is what bounds that deferral. It is deliberately much
   * tighter than {@link activeMaxIdleMs}: an aborted request that is genuinely
   * still working keeps issuing queries and never comes near it, while one whose
   * execution died with the connection — a query urql cancelled on the next
   * keystroke — goes silent immediately and is reclaimed within a sweep or two
   * rather than being held for the full active ceiling.
   *
   * Must stay above the statement timeout: a long query only bumps activity at
   * its start and end, so a shorter ceiling would reclaim a connection mid-query.
   */
  abortedMaxIdleMs?: number;
  /** How often to sweep. */
  intervalMs: number;
  onLeak?: (info: {
    idleMs: number;
    lastQuery: string | null;
    operationInFlight: boolean;
    requestAborted: boolean;
    /** The GraphQL operation that owns the client, when known. */
    operationName: string | null;
    /** The request that owns the client, when known. */
    requestId: string | null;
  }) => void;
}

/**
 * Last line of defence against a connection leak.
 *
 * Disposal is driven by request lifecycle hooks, and the whole class of bug
 * this guards against is a hook that does not fire. So the watchdog trusts no
 * hook: it sweeps every live client and reclaims any that has gone quiet for
 * longer than a request could plausibly stay quiet.
 *
 * The predicate is *idle* time (since the last query), not total age — a slow
 * but healthy request keeps querying, while a leaked client never issues
 * another statement, so its idle time grows without bound.
 */
export function startTenantDbClientWatchdog(options: WatchdogOptions): { stop: () => void } {
  const activeMaxIdleMs = Math.max(options.activeMaxIdleMs ?? options.maxIdleMs, options.maxIdleMs);
  const abortedMaxIdleMs = options.abortedMaxIdleMs ?? options.maxIdleMs;

  const timer = setInterval(() => {
    const now = Date.now();
    for (const client of connectionHolders) {
      const operationInFlight = client.operationInFlight;
      const requestAborted = client.requestAborted;
      // An aborted request is on the short leash whether or not it is still
      // executing — that is the whole point of the tighter ceiling.
      const limit = requestAborted
        ? abortedMaxIdleMs
        : operationInFlight
          ? activeMaxIdleMs
          : options.maxIdleMs;
      if (now - client.lastActivityAt < limit) {
        continue;
      }

      const info = {
        idleMs: now - client.lastActivityAt,
        lastQuery: client.lastQuery,
        operationInFlight,
        requestAborted,
        operationName: client.operationName,
        requestId: client.requestId,
      };
      options.onLeak?.(info);
      void client.dispose().catch(error => {
        log('error', 'db-watchdog-dispose-failed', {
          error: serializeError(error),
          operationName: client.operationName,
          requestId: client.requestId,
        });
      });
    }
  }, options.intervalMs);

  // Never hold the event loop open just to sweep.
  timer.unref();

  return { stop: () => clearInterval(timer) };
}

/**
 * TenantAwareDBClient enforces Row-Level Security (RLS) by setting PostgreSQL
 * session variables on a request-scoped transaction.
 *
 * RLS Enforcement:
 * - app.current_business_id: Set to the authenticated user's active business
 * - app.current_user_id: Set to the authenticated user's ID (or NULL for API keys)
 * - app.auth_type: Set to the request's `AuthType`, such as 'session' or 'apiKey'
 *
 * **Usage:**
 * Inject into Operation-scoped providers via constructor DI:
 *
 * @example
 * @Injectable({ scope: Scope.Operation })
 * class BusinessesProvider {
 *   constructor(private db: TenantAwareDBClient) {}
 *
 *   async getBusinesses() {
 *     return this.db.query('SELECT * FROM businesses')
 *   }
 * }
 *
 * Session model (request-scoped):
 * - The first query checks out one pooled connection and opens a transaction
 *   with the RLS variables set once. Subsequent read queries reuse it — one
 *   round trip per query instead of BEGIN/SET/query/COMMIT for each.
 * - Data-modifying stand-alone queries and explicit `transaction()` scopes are
 *   committed immediately on success, so a mutation response always reflects
 *   durable state. The read session re-opens lazily on the next query.
 * - A failed statement aborts the surrounding transaction (Postgres 25P02), so
 *   errors roll the session back and the next query starts a fresh one. Only
 *   uncommitted read-only work is discarded — writes were already committed.
 * - `dispose()` (invoked by dbCleanupPlugin at request/stream end) commits any
 *   open read session and releases the connection back to the pool.
 * - A query sent with credentials that only read runs in `READ ONLY` transactions: Postgres
 *   refuses a write with 25006.
 *
 * Read-only members:
 * - When the caller's role is read-only (`demo_viewer`, see `read-only-role.ts`), every
 *   transaction this client opens is `READ ONLY`. Postgres then refuses whatever writes: a
 *   statement, a function that writes, a row lock. This is the second layer under the plugin
 *   that refuses mutations, and the one that covers a query that stores something on the way.
 * - Such a refusal reaches the caller as a `READ_ONLY_ROLE` error ({@link readOnlyWriteError}),
 *   with the database's own error as its cause.
 * - It covers only what goes through this client. A provider that takes the pool itself
 *   (`DBProvider`) is not covered.
 *
 * Transaction Management:
 * - Supports nested transactions via SAVEPOINTs
 * - Automatically rolls back on error, together with the scopes still open inside
 * - Automatically releases connection on dispose
 *
 * **DO NOT** access from Yoga context - use DI injection instead.
 *
 * @throws {GraphQLError} UNAUTHENTICATED if auth context is null
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TenantAwareDBClient {
  /**
   * Reads hold it shared and run concurrently, pipelined on the one connection; everything that
   * changes the session holds it exclusively. See {@link SessionLock}.
   */
  private mutex = new SessionLock();
  /** Opening the session, shared by the reads that all need it at once. */
  private sessionOpening: Promise<PoolClient> | null = null;
  /** Bumped every time a session (transaction) opens, to tell one session from the next. */
  private sessionGeneration = 0;
  /**
   * The newest session a failed read has left aborted, by its {@link sessionGeneration}; 0 until
   * one has. See {@link sessionAborted}.
   */
  private abortedGeneration = 0;
  /**
   * Set while code runs inside a `transaction()` scope. Each scope carries a lock for what runs
   * directly inside it: see {@link TransactionScope}.
   */
  private storage = new AsyncLocalStorage<TransactionScope>();
  private activeClient: PoolClient | null = null;
  private sessionOpen = false;
  /** The latest `transaction()` that was given the session. */
  private latestTransaction: TransactionScope['root'] | null = null;
  private isDisposed = false;
  private disposalRequested = false;
  private lateReadLogged = false;
  private authContext: AuthContext | null = null;
  private authContextInitialized = false;
  private clientErrorListener: ((error: Error) => void) | null = null;
  /**
   * The owning request's lifecycle state, captured by reference at
   * construction. Read through this reference — never through the injected
   * context, which is a per-module copy that misses later assignments and is
   * emptied when the operation is destroyed. See `DbRequestState`.
   */
  private readonly request: DbRequestState | null;

  /** Timestamp of the last query issued, for leak detection. See the watchdog. */
  public lastActivityAt = Date.now();
  /** First line of the last statement issued, to identify a leak's origin. */
  public lastQuery: string | null = null;

  public get holdsConnection(): boolean {
    return this.activeClient !== null;
  }

  /**
   * Whether the GraphQL operation that owns this client is still executing.
   *
   * Set by `dbCleanupPlugin` around execution. It is what tells a request that
   * has gone quiet on the database — because it is fetching a file or waiting on
   * OCR — apart from one that has gone away.
   */
  public get operationInFlight(): boolean {
    return this.request?.executionInFlight === true;
  }

  /**
   * Whether the caller of the owning request has hung up. Set when a deferred
   * disposal is recorded; puts the client on the watchdog's short leash, which
   * is what bounds the deferral.
   */
  public get requestAborted(): boolean {
    return this.disposalRequested;
  }

  /** The GraphQL operation that owns this client, for log lines. */
  public get operationName(): string | null {
    return this.request?.operationName ?? null;
  }

  /** The request that owns this client, for log lines. */
  public get requestId(): string | null {
    return this.request?.requestId ?? null;
  }

  /**
   * Credentials that only read (an access token, an assistant) get read-only transactions, so a
   * query that also stores something cannot change the books with them. Their mutations are refused
   * by the auth directives, except the few that such credentials may run, which do write.
   *
   * A read-only member gets them for everything: no mutation of theirs runs at all.
   */
  private get mayWrite(): boolean {
    if (isReadOnlyAuth(this.authContext)) {
      return false;
    }
    return !this.authContext?.readOnly || this.request?.operationType === 'mutation';
  }

  /** Names the request this client belongs to, on every log line it writes. */
  private get logFields(): { operationName: string | null; requestId: string | null } {
    return { operationName: this.operationName, requestId: this.requestId };
  }

  /**
   * Per-operation mode: commit and release the connection after every
   * top-level query/transaction (the pre-request-scoped behavior). Defaults to
   * true for direct constructions outside the GraphQL request lifecycle (no
   * CONTEXT injection — test harnesses, scripts) where nothing calls
   * dispose(): a held connection would otherwise leak from the pool, keep
   * table locks, and block pool.end().
   */
  public autoRelease: boolean;

  constructor(
    private dbProvider: DBProvider,
    private authContextProvider: AuthContextProvider,
    @Optional() @Inject(CONTEXT) context?: GraphQLModules.GlobalContext,
  ) {
    // Register for end-of-request disposal (commit + release of the
    // request-scoped connection). dbCleanupPlugin drains this list once the
    // response — including any @defer/@stream tail — is fully sent.
    const request = context?.dbRequest ?? null;
    this.request = request;
    if (request && !request.disposed) {
      request.clientsToDispose.push(this);
      this.autoRelease = false;
      return;
    }

    // Nothing will ever dispose this client, so it must not hold a connection
    // between queries: commit and release after each one instead.
    this.autoRelease = true;
    if (context) {
      // A context without live request state is work that outlived its
      // request: either the end-of-execution pass already ran (`disposed`), or
      // the operation was destroyed and graphql-modules built this client a
      // fresh, empty context. Registered, it would hold its connection (and an
      // open transaction) until the watchdog or Postgres killed it. Without
      // context at all (direct construction — scripts, test harnesses) this is
      // the expected mode and not worth a line.
      log('warn', 'db-client-outside-live-request', {
        detail: 'running in autoRelease mode',
        ...this.logFields,
      });
    }
  }

  /**
   * The connection as the callback of `scope` gets it. Every `query` records activity at its
   * start and its end, as {@link query} does, and is refused once the scope is over: the connection
   * is no longer the scope's by then.
   */
  private connectionFor(scope: TransactionScope, client: PoolClient): PoolClient {
    return new Proxy(client, {
      get: (target, property) => {
        if (property === 'query') {
          return (...args: unknown[]) => {
            if (scopeIsOver(scope)) {
              return Promise.reject(transactionEnded());
            }
            const [config] = args;
            const text =
              typeof config === 'string'
                ? config
                : String((config as { text?: unknown } | null)?.text ?? '');
            this.markActivity(text);
            const result: unknown = (target.query as (...queryArgs: unknown[]) => unknown)(...args);
            // Promise form: record completion too. The callback and Submittable
            // forms return no promise; their start is recorded above.
            return result instanceof Promise
              ? result.finally(() => this.markActivity(text))
              : result;
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  /** Records query activity so the watchdog can tell a busy client from a leaked one. */
  private markActivity(text: string): void {
    this.lastActivityAt = Date.now();
    this.lastQuery = firstLine(text);
  }

  /**
   * Execute a query with RLS enforcement on the request-scoped session.
   * Data-modifying statements are committed immediately.
   */
  public async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T> & { rowCount: number }> {
    this.ensureNotDisposed(text);
    await this.ensureAuthContext();

    if (!this.authContext) {
      throw new GraphQLError(
        'Auth context not available. TenantAwareDBClient requires active authentication.',
        { extensions: { code: 'UNAUTHENTICATED' } },
      );
    }

    // Inside an explicit transaction() scope — run on its client directly.
    const scope = this.storage.getStore();
    if (scope && scopeIsOver(scope) && isDataModifyingQuery(text)) {
      // A read is left alone: it changes nothing.
      throw transactionEnded();
    }
    if (scope && !scope.root.ended && this.transactionLost) {
      // The way below waits for the session's lock, which this very scope holds until it ends.
      throw transactionNotCommitted();
    }
    // A read that outlived its transaction joins the one that is open by now, which may be waiting
    // for it. With none open it is a read of the request like any other, and takes the lock: the
    // connection must not be handed back while it is in flight.
    if (scope && this.inTransaction && this.activeClient) {
      const client = this.activeClient;
      const run = async () => {
        this.markActivity(text);
        const result = await client.query<T>(text, params);
        this.markActivity(text);
        return { ...result, rowCount: result.rowCount ?? 0 };
      };
      if (!isDataModifyingQuery(text)) {
        return run();
      }
      // A write waits for a nested scope that is open beside it: issued in the middle of that
      // scope's savepoint, it would be undone with it if the nested scope rolled back.
      return siblingsOf(scope).runShared(() => {
        ensureNotOver(scope);
        return run();
      });
    }

    try {
      return await this.queryOnSession<T>(text, params);
    } finally {
      // A disposal deferred while this operation was in flight (a client-side
      // abort) comes due once the work it was protecting has landed.
      this.disposeIfRequested();
    }
  }

  private async queryOnSession<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T> & { rowCount: number }> {
    if (!this.autoRelease && !isDataModifyingQuery(text)) {
      return this.readOnSession<T>(text, params);
    }
    return this.mutex.runExclusive(async () => {
      this.ensureNotDisposed(text);
      const client = await this.ensureSession();
      const generation = this.sessionGeneration;
      try {
        this.markActivity(text);
        const result = await client.query<T>(text, params);
        this.markActivity(text);
        if (isDataModifyingQuery(text)) {
          await this.commitSession(client, generation);
        } else if (this.autoRelease) {
          // A read has its answer already, whatever becomes of the session.
          await this.endSession('COMMIT');
        }
        return { ...result, rowCount: result.rowCount ?? 0 };
      } catch (error) {
        // The failed statement aborted the transaction; roll back so the next
        // query gets a fresh session instead of 25P02 errors.
        await this.endSession('ROLLBACK');
        throw this.asRefusedWrite(error);
      } finally {
        if (this.autoRelease) {
          this.releaseClient();
        }
      }
    });
  }

  /**
   * A read on the request's session, alongside any other reads in flight: the connection is in
   * pipeline mode, so they go out without waiting for each other's results.
   *
   * A failed statement aborts the whole transaction, so the reads pipelined behind it fail too,
   * with 25P02. The session is rolled back once, by whatever takes it next (see
   * {@link sessionAborted}), and a read that failed only because of that is run again on a fresh
   * session. The statement that failed for its own reason fails as before, so callers that expect
   * and handle an error still see only their own. See {@link MAX_ABORTED_SESSION_RETRIES}.
   *
   * A write or `transaction()` that was already waiting for these reads goes first: the retry, and
   * the failed read's own error, come after it.
   */
  private async readOnSession<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
    retries = 0,
  ): Promise<QueryResult<T> & { rowCount: number }> {
    const release = await this.mutex.acquireShared();
    let generation: number | null = null;
    let failure: unknown;
    try {
      this.ensureNotDisposed(text);
      const client = await this.ensureSessionShared();
      generation = this.sessionGeneration;
      this.markActivity(text);
      const result = await client.query<T>(text, params);
      this.markActivity(text);
      return { ...result, rowCount: result.rowCount ?? 0 };
    } catch (error) {
      failure = error;
      if (generation !== null) {
        // Recorded while this read still holds the lock: a write or transaction() that is already
        // waiting takes the session before the rollback below gets its turn.
        this.abortedGeneration = Math.max(this.abortedGeneration, generation);
      }
    } finally {
      release();
    }

    if (generation !== null) {
      // Readers take an open session as it is, so the retry below, or the next read to arrive,
      // needs this rollback to have happened.
      await this.mutex.runExclusive(async () => {
        if (this.sessionAborted) {
          await this.endSession('ROLLBACK');
        }
      });
    }
    if (retries < MAX_ABORTED_SESSION_RETRIES && isAbortedTransactionError(failure)) {
      // The 25P02 stops here, so this is the only trace of it: the read runs again in full, and
      // the statement that aborted the session is logged as its own request error.
      log('warn', 'db-read-retried-after-aborted-session', {
        attempt: retries + 1,
        maxAttempts: MAX_ABORTED_SESSION_RETRIES,
        ...this.logFields,
      });
      return this.readOnSession<T>(text, params, retries + 1);
    }
    // A statement that reads by its text can still write: a function, a row lock.
    throw this.asRefusedWrite(failure);
  }

  /**
   * {@link ensureSession} for a holder of the shared lock: concurrent reads that find no open
   * session wait for one opening instead of each opening their own. Nothing can close the session
   * meanwhile, since closing it needs the lock exclusively.
   */
  private ensureSessionShared(): Promise<PoolClient> {
    if (this.activeClient && this.sessionOpen) {
      return Promise.resolve(this.activeClient);
    }
    this.sessionOpening ??= this.ensureSession().finally(() => {
      this.sessionOpening = null;
    });
    return this.sessionOpening;
  }

  /** Whether a `transaction()` has the session open: until just before it commits or rolls back. */
  private get inTransaction(): boolean {
    return this.latestTransaction?.ended === false;
  }

  /**
   * Whether a read has failed on the open session, which leaves its transaction aborted: Postgres
   * refuses every further statement on it with 25P02.
   *
   * The failed read asks for a rollback, but only after it lets go of the lock, so a write or
   * `transaction()` that was already waiting is served first. That is why {@link ensureSession}
   * rolls an aborted session back before handing it to anyone.
   */
  private get sessionAborted(): boolean {
    return this.sessionOpen && this.abortedGeneration === this.sessionGeneration;
  }

  /**
   * Whether the running `transaction()` has lost its connection. Postgres has rolled it back by
   * then, and nothing more can join it: a statement or a nested scope that belongs to it fails.
   */
  private get transactionLost(): boolean {
    return this.inTransaction && !this.activeClient;
  }

  /**
   * Execute a function within a transaction block.
   * Handles nested transactions using SAVEPOINTs. The outermost scope is
   * committed immediately on success. A scope that rejects has saved nothing.
   */
  public async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    this.ensureNotDisposed();
    await this.ensureAuthContext();

    if (!this.authContext) {
      throw new GraphQLError(
        'Auth context not available. TenantAwareDBClient requires active authentication.',
        { extensions: { code: 'UNAUTHENTICATED' } },
      );
    }

    const parent = this.storage.getStore();
    if (parent) {
      ensureNotOver(parent);
      // Nested scopes opened side by side (`Promise.all` of two transactional provider calls) run
      // one after the other. Their savepoints live on one connection and are named by depth, so
      // interleaved they would release or roll back each other's work.
      return siblingsOf(parent).runExclusive(() => {
        // The scope around this one can end while it waits for its turn.
        ensureNotOver(parent);
        if (this.transactionLost) {
          // It would open a session of its own, outside the transaction it is part of.
          throw transactionNotCommitted();
        }
        const scope = newScope(parent);
        return this.storage.run(scope, () => this.executeTransactionInternal(scope, fn));
      });
    }

    return this.mutex.runExclusive(() => {
      this.ensureNotDisposed();
      const scope = newScope(null);
      return this.storage.run(scope, () => this.executeTransactionInternal(scope, fn));
    });
  }

  private async executeTransactionInternal<T>(
    scope: TransactionScope,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const { parent } = scope;
    const client = await this.ensureSession();
    ensureNotOver(scope);
    const generation = this.sessionGeneration;
    this.latestTransaction = scope.root;

    try {
      let result: T;

      // The callback queries the raw connection, bypassing query(), so its
      // statements must record activity too: otherwise a long transaction looks
      // idle to the watchdog from its first statement on.
      const trackedClient = this.connectionFor(scope, client);

      // Use a savepoint for all nested scopes (depth > 1) to isolate failures
      // and allow partial success/failure within the shared transaction.
      if (parent) {
        const savepointName = `sp_${scope.depth}`;
        // Outside the `try`: only a savepoint that this scope opened is rolled back to. One that an
        // earlier scope of the same depth opened goes by the same name.
        await client.query(`SAVEPOINT ${savepointName}`);
        ensureNotOver(scope);
        try {
          result = await fn(trackedClient);
          scope.returned = true;
          await scope.siblings.runExclusive(() => {
            ensureNotOver(scope);
            return client.query(`RELEASE SAVEPOINT ${savepointName}`);
          });
        } catch (error) {
          // A scope that is over by now was undone with the one around it, savepoint included.
          if (!scopeIsOver(scope)) {
            scope.undone = true;
            await client.query(`ROLLBACK TO SAVEPOINT ${savepointName}`);
          }
          throw error;
        }
      } else {
        result = await fn(trackedClient);
        // Once what is under way in it is done, nothing joins the transaction any more.
        await scope.siblings.runExclusive(() => {
          scope.root.ended = true;
        });
        // Outermost scope: commit promptly — explicit transactions are used by
        // mutations whose success response must reflect durable state.
        await this.commitSession(client, generation);
      }

      return result;
    } catch (error) {
      // Nested savepoint rollbacks are handled above; an error reaching the
      // outermost scope rolls back the whole session, whatever is still open in it.
      if (!parent) {
        scope.root.ended = true;
        await this.endSession('ROLLBACK');
      }
      throw this.asRefusedWrite(error);
    } finally {
      if (!parent) {
        if (this.autoRelease) {
          this.releaseClient();
        }
        this.disposeIfRequested();
      }
    }
  }

  /**
   * Ensure the request-scoped session is open: one pooled connection for the
   * whole request, with an open transaction carrying the RLS variables.
   * Called holding the lock exclusively, or shared through {@link ensureSessionShared}.
   */
  private async ensureSession(): Promise<PoolClient> {
    if (this.sessionAborted) {
      // Only ever true for an exclusive holder: readers are handed an open session as it is, by
      // ensureSessionShared, and never get here with one.
      await this.endSession('ROLLBACK');
    }

    if (!this.activeClient) {
      const client = await this.dbProvider.pool.connect();

      // The wait for a connection can outlast the request: under a saturated
      // pool it runs up to `connectionTimeoutMillis`, and `dispose()` with no
      // connection yet only marks the client disposed. A connection that
      // arrives after that has nothing left to release it, so it would sit
      // checked out, `idle in transaction`, until Postgres ended the session —
      // and every such slot makes the next request wait longer, which makes
      // the next leak likelier. The watchdog would not help: it calls
      // `dispose()`, which returns at once for a disposed client. Hand the
      // connection straight back instead.
      if (this.isDisposed) {
        client.release();
        throw new Error('TenantAwareDBClient is already disposed');
      }

      // pg removes its own idle-client error handler while a client is checked
      // out, leaving the borrower responsible for it. Without a listener here,
      // a connection reset — including Postgres terminating the session via
      // `idle_in_transaction_session_timeout` — emits an unhandled 'error'
      // event, which surfaces as an uncaughtException and takes down the whole
      // process. Absorb it and let the pool discard the connection instead.
      const onClientError = (error: Error & { code?: string }) => {
        // One line, no pg stack: the stack says nothing about who held the
        // connection, while the operation and last query do.
        log('error', 'db-checked-out-client-error', {
          detail: 'discarding connection',
          code: error.code ?? null,
          message: error.message,
          idleMs: Date.now() - this.lastActivityAt,
          lastQuery: this.lastQuery ?? null,
          ...this.logFields,
        });
        this.sessionOpen = false;
        // Hand the connection back to the pool as destroyed. Merely dropping
        // our own reference would leave the pool counting it as checked out
        // forever — losing the slot permanently, which is precisely the leak
        // this class exists to prevent.
        this.releaseClient(true);
      };
      // Bound to this request's log context: the socket's own events run in the context of
      // whichever request opened the pooled connection.
      const boundOnClientError = AsyncLocalStorage.bind(onClientError);
      client.on('error', boundOnClientError);
      this.clientErrorListener = boundOnClientError;
      // A request's reads overlap on its connection. Per-query sessions (autoRelease) await each
      // query in turn, so they keep the ordinary mode.
      setPipelineMode(client, !this.autoRelease);
      this.activeClient = client;
      connectionHolders.add(this);
    }

    if (!this.sessionOpen) {
      const client = this.activeClient;
      try {
        // Setting the RLS variables below is not a write: `set_config` is allowed in both.
        await client.query(this.mayWrite ? 'BEGIN' : 'BEGIN READ ONLY');
        await this.setRLSVariables(client);
        this.sessionOpen = true;
        this.sessionGeneration++;
      } catch (error) {
        // A failed BEGIN/RLS setup leaves the connection in an unknown state —
        // discard it entirely rather than returning it to the pool.
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback errors (e.g. if connection closed)
        }
        this.releaseClient(true);
        throw error;
      }
    }

    return this.activeClient;
  }

  /**
   * Close the open transaction (COMMIT or ROLLBACK). The connection is kept
   * for the next session unless the close itself fails, in which case the
   * connection state is unknown and it is destroyed.
   *
   * Says what became of a COMMIT: `done`, `not-committed` (Postgres rolled it back, or it was never
   * sent), or `unknown` (the connection failed while it was in flight, so it may have been applied).
   */
  private async endSession(mode: 'COMMIT' | 'ROLLBACK'): Promise<SessionEnd> {
    if (!this.activeClient || !this.sessionOpen) {
      return { outcome: 'done' };
    }
    this.sessionOpen = false;
    try {
      const result = await this.activeClient.query(mode);
      // Postgres answers COMMIT with ROLLBACK when an earlier statement had already failed the
      // transaction: no error is raised, and nothing is saved.
      return mode === 'COMMIT' && result?.command === 'ROLLBACK'
        ? { outcome: 'not-committed' }
        : { outcome: 'done' };
    } catch (error) {
      log('error', 'db-end-session-failed', {
        mode,
        error: serializeError(error),
        ...this.logFields,
      });
      this.releaseClient(true);
      return mode === 'COMMIT' && commitMayHaveApplied(error)
        ? { outcome: 'unknown', error }
        : { outcome: 'not-committed' };
    }
  }

  /**
   * Commit what a stand-alone write or an outermost `transaction()` did. A commit that did not
   * happen is an error, never a success: the caller would report work that was not saved.
   *
   * The session to commit must be the one the work ran on, `generation` of `client`. If the
   * connection was lost in the meantime, Postgres has already rolled the work back, and there is
   * no open session left to say so: `endSession` would have nothing to do and report success.
   */
  private async commitSession(client: PoolClient, generation: number): Promise<void> {
    const lost =
      this.activeClient !== client || !this.sessionOpen || this.sessionGeneration !== generation;
    if (lost) {
      throw transactionNotCommitted();
    }
    const end = await this.endSession('COMMIT');
    if (end.outcome === 'unknown') {
      // It may be saved: a caller must neither redo the work nor undo what depends on it
      throw transactionOutcomeUnknown(end.error);
    }
    if (end.outcome === 'not-committed') {
      throw transactionNotCommitted();
    }
  }

  private releaseClient(destroy = false): void {
    connectionHolders.delete(this);
    if (this.activeClient) {
      if (this.clientErrorListener) {
        this.activeClient.removeListener('error', this.clientErrorListener);
        this.clientErrorListener = null;
      }
      try {
        setPipelineMode(this.activeClient, false);
        this.activeClient.release(destroy);
      } catch (e) {
        log('error', 'db-release-client-failed', { error: serializeError(e), ...this.logFields });
      }
      this.activeClient = null;
    }
  }

  /**
   * A write that Postgres refused in a read-only member's transaction, as the error the caller is
   * meant to see; any other error as it is.
   */
  private asRefusedWrite(error: unknown): unknown {
    return isReadOnlyAuth(this.authContext) && isReadOnlyTransactionError(error)
      ? readOnlyWriteError(error)
      : error;
  }

  /**
   * Set PostgreSQL session variables for Row-Level Security.
   */
  private async setRLSVariables(client: PoolClient): Promise<void> {
    if (!this.authContext) {
      throw new GraphQLError('Unauthenticated', {
        extensions: {
          code: 'UNAUTHENTICATED',
        },
      });
    }

    const { tenant, user, authType, activeReadScope } = this.authContext ?? {};

    // Write-target: the single business this request owns / writes to, derived
    // from the primary tenant business and the active scope. The auth context
    // already re-points `tenant.businessId` to this value; resolving it here
    // again keeps the RLS session correct as defense-in-depth.
    const businessIdValue = resolveWriteTargetBusinessId(tenant?.businessId, activeReadScope);

    if (!businessIdValue) {
      throw new Error('Missing businessId in AuthContext');
    }

    // API keys use a non-UUID identifier (e.g. "api-key:<id>") for app-level tracing.
    // The DB helper get_current_user_id() casts app.current_user_id to UUID and handles
    // empty string via NULLIF(..., ''), so we pass '' for API key sessions to avoid a
    // runtime cast error while explicitly clearing the setting.
    const userIdValue = authType === 'apiKey' ? '' : (user?.userId ?? null);

    // Read scope: the businesses this request may read from, serialized as a
    // Postgres array literal ('{uuid1,uuid2}') for get_current_business_scope().
    // When empty/absent we pass '' so the DB helper falls back to the single
    // write-target business. Writes remain pinned to app.current_business_id.
    const readScopeValue =
      activeReadScope && activeReadScope.businessIds.length > 0
        ? `{${activeReadScope.businessIds.map(id => `"${id.replace(/"/g, '\\"')}"`).join(',')}}`
        : '';

    await client.query(
      `
      SELECT
        set_config('app.current_business_id', $1, true),
        set_config('app.current_user_id', $2, true),
        set_config('app.auth_type', $3, true),
        set_config('app.current_business_scope', $4, true);
      `,
      [businessIdValue, userIdValue, authType, readScopeValue],
    );
  }

  /**
   * Hand the pooled connection back for the duration of long *non-database*
   * work, without ending the client's life.
   *
   * Document ingestion is the motivating case: between one query and the next it
   * downloads a file, uploads it to Cloudinary and waits on OCR — minutes during
   * which the connection would otherwise sit checked out and `idle in
   * transaction`, occupying a pool slot and pinning the oldest transaction
   * snapshot. Any open read session is committed (writes commit as they go
   * anyway) and a fresh one opens lazily on the next query.
   *
   * A no-op inside an explicit `transaction()` scope, whose atomicity depends on
   * keeping the connection, and a no-op once disposed.
   */
  public async releaseIdleConnection(): Promise<void> {
    // Checked before touching the mutex: inside a transaction() scope the mutex
    // is already held by this same async context, so acquiring it would deadlock.
    if (this.isDisposed || this.storage.getStore() || !this.activeClient) {
      return;
    }

    await this.mutex.runExclusive(async () => {
      if (this.isDisposed || this.inTransaction || !this.activeClient) {
        return;
      }
      await this.endSession('COMMIT');
      this.releaseClient();
    });
  }

  /**
   * Dispose, but not out from under a request that is still running.
   *
   * Used for client-side aborts: the HTTP connection going away says nothing
   * about the mutation still executing on this server, and JavaScript cannot
   * cancel the promise chain it is running on. Disposing there is what turned a
   * timed-out document upload into an "already disposed" failure at the final
   * INSERT — minutes of fetching and OCR thrown away at the last step, with the
   * charge left untouched.
   *
   * So while the operation is in flight the disposal is only *recorded*; the
   * work finishes and writes, and the client is released at the next natural
   * point — the end-of-execution hook, or the completion of its final query. The
   * watchdog remains the backstop for a request that never completes at all.
   *
   * @returns whether disposal was deferred (`true`) rather than performed.
   */
  public async disposeWhenIdle(): Promise<boolean> {
    if (this.isDisposed) return false;

    if (!this.operationInFlight) {
      await this.dispose();
      return false;
    }

    this.disposalRequested = true;
    return true;
  }

  /** Run a disposal that was deferred by {@link disposeWhenIdle}, if it is now due. */
  private disposeIfRequested(): void {
    if (!this.disposalRequested || this.isDisposed || this.operationInFlight) {
      return;
    }
    this.disposalRequested = false;
    void this.dispose().catch(error => {
      log('error', 'db-deferred-dispose-failed', {
        error: serializeError(error),
        ...this.logFields,
      });
    });
  }

  /**
   * End-of-request cleanup: commit any open read session and release the
   * connection. Invoked by dbCleanupPlugin once the response (including any
   * deferred stream) is fully sent; safe to call manually for direct
   * constructions.
   */
  public async dispose(): Promise<void> {
    if (this.isDisposed) return;

    if (!this.activeClient) {
      this.markDisposed();
      return;
    }

    // Use a timeout to prevent hanging indefinitely if a query is stuck
    // holding the mutex — we don't want to block the request handler.
    const TIMEOUT_MS = 5000;
    const lock = this.mutex.acquire();
    let release: (() => void) | undefined;

    try {
      release = await Promise.race([
        lock,
        new Promise<() => void>((_, reject) =>
          setTimeout(() => reject(new Error('Timeout acquiring mutex')), TIMEOUT_MS),
        ),
      ]);
    } catch (e) {
      log('warn', 'db-dispose-mutex-timeout', {
        detail: 'connection may be in use; cleanup deferred until it is released',
        error: serializeError(e),
        ...this.logFields,
      });
      // Mark disposed to prevent further usage, and schedule cleanup for when
      // the in-flight operation finishes — otherwise the held connection would
      // leak from the pool. That is when the lock asked for above is granted.
      this.markDisposed();
      void lock
        .then(async releaseLock => {
          try {
            await this.endSession('ROLLBACK');
            this.releaseClient();
          } finally {
            releaseLock();
          }
        })
        .catch(e2 => {
          log('error', 'db-deferred-cleanup-failed', {
            error: serializeError(e2),
            ...this.logFields,
          });
        });
      return;
    }

    try {
      if (this.isDisposed) return;

      // Any uncommitted residue is read-only (writes commit promptly), but
      // COMMIT keeps a missed write-classification durable as a safety net.
      await this.endSession('COMMIT');
      this.releaseClient();
      this.markDisposed();
    } finally {
      release();
    }
  }

  private markDisposed(): void {
    this.isDisposed = true;
    connectionHolders.delete(this);
  }

  /**
   * @param text the statement about to run, when there is one. A read whose caller has left is
   * expected here, and logged once per request; anything else is a fault. See
   * {@link RequestAbandonedError}.
   */
  private ensureNotDisposed(text?: string) {
    if (!this.isDisposed) {
      return;
    }
    if (this.request?.abandoned && text !== undefined && !isDataModifyingQuery(text)) {
      if (!this.lateReadLogged) {
        this.lateReadLogged = true;
        log('info', 'db-read-after-caller-left', { query: firstLine(text), ...this.logFields });
      }
      throw new RequestAbandonedError();
    }
    throw new Error('TenantAwareDBClient is already disposed');
  }

  /**
   * Lazy initialization of auth context on first use.
   * This ensures the async provider is called only when needed.
   */
  private async ensureAuthContext(): Promise<void> {
    if (this.authContextInitialized) {
      return;
    }
    if (!this.authContextProvider) {
      throw new GraphQLError(
        'Auth context not available. TenantAwareDBClient requires active authentication.',
        { extensions: { code: 'UNAUTHENTICATED' } },
      );
    }
    this.authContext = await this.authContextProvider.getAuthContext();
    this.authContextInitialized = true;
  }
}
