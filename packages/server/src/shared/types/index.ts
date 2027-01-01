import type { YogaInitialContext } from 'graphql-yoga';
import pg from 'pg';
import type { CorporateTaxRulingComplianceReport } from '../../__generated__/types.js';
import type { env } from '../../environment.js';
import type { IGetChargesByIdsResult } from '../../modules/charges/types.js';
import type { RawAuth } from '../../plugins/auth-plugin.js';
import type { Currency } from '../../shared/enums.js';

export type Environment = typeof env;

export type CurrencySum = {
  credit: number;
  debit: number;
  total: number;
};

export type RawBusinessTransactionsSum = Record<Currency, CurrencySum> & {
  businessId: string;
  /** Ledger fingerprint tuples collected from the records behind this sum */
  fingerprintTuples: string[];
  /**
   * Balance (credit minus debit) before the period in each foreign currency that has one, set only
   * when opening balances were requested. Profit & loss accounts have none.
   */
  foreignOpeningBalances?: Partial<Record<Currency, number>>;
  /**
   * Set on a profit & loss account the income transfer closed. The transfer is in the local currency
   * only, so the account has no closing balance in a foreign one.
   */
  closedByIncomeTransfer?: boolean;
  /**
   * Local-currency balance (credit minus debit) before the period, set only when opening balances
   * were requested. Profit & loss accounts open at zero.
   */
  openingBalance?: number;
  /** The tax year the report counts as: its accounts have the sort codes of that year. */
  reportYear?: number;
};

export type VatExtendedCharge = IGetChargesByIdsResult & {
  vatAfterDeduction: number;
  amountBeforeVAT: number;
  amountBeforeFullVAT: number;
};

export type CorporateTaxRulingComplianceReportProto = Omit<
  CorporateTaxRulingComplianceReport,
  'differences'
> & {
  chargeIds: Set<string>;
};

export interface DocumentSuggestionsProto {
  ownerId?: string;
  counterpartyId?: string;
  amount?: {
    amount: number;
    currency: Currency;
  };
  isIncome?: boolean;
  vat?: {
    amount: number;
    currency: Currency;
  };
}

export type BusinessTransactionProto = {
  amount: number;
  businessId: string;
  counterAccountId?: string;
  currency: Currency;
  details?: string;
  isCredit: boolean;
  ownerID: string;
  foreignAmount: number;
  date: TimelessDateString;
  reference?: string;
  chargeId: string;
};

/**
 * A request-scoped DB client the cleanup plugin is responsible for releasing.
 *
 * `disposeWhenIdle` exists for the abort path: the caller hanging up does not
 * stop the operation already running on this server, so a client that is still
 * serving one is asked to release itself when it can, rather than being pulled
 * out from under a half-written mutation. Optional so a plain `{ dispose }` (as
 * used in tests and ad-hoc registrations) still satisfies the contract.
 *
 * It resolves to `true` when disposal was *deferred* — the client is still live
 * and must stay registered for the end-of-execution pass — and `false` when it
 * disposed on the spot.
 */
export type DisposableDbClient = {
  dispose: () => Promise<void>;
  disposeWhenIdle?: () => Promise<boolean>;
};

/**
 * Per-request DB lifecycle state, shared by `dbCleanupPlugin` and every
 * TenantAwareDBClient the request constructs.
 *
 * It is one object, stored on the context, and only ever **mutated in place**,
 * never replaced. That is load-bearing: graphql-modules does not inject the
 * Yoga context into operation-scoped providers, but a per-module *copy* of it
 * taken when the module context is first built (`merge`, an object spread). A
 * flag the plugin assigns on the context afterwards is invisible to the
 * client; a field changed on an object both sides hold a reference to is not.
 * Once the operation is destroyed, a newly built copy has no state at all, which
 * is how a client constructed by work that outlived its request recognises that
 * it must not hold a connection.
 */
export type DbRequestState = {
  /** Clients to dispose at end of request. Drained and refilled in place. */
  clientsToDispose: DisposableDbClient[];
  /**
   * True while GraphQL execution for this request is running. Read by
   * TenantAwareDBClient (and its watchdog) to tell a request that is merely
   * quiet on the database — fetching a file, waiting on OCR — from one that has
   * gone away.
   */
  executionInFlight: boolean;
  /**
   * Set once the end-of-execution pass has drained `clientsToDispose`. A client
   * constructed after this would register on a list nothing drains any more, so
   * it runs in autoRelease mode instead and never holds a connection between
   * queries.
   */
  disposed: boolean;
  /**
   * Set when the caller left before a streamed (`@defer`) result was all sent, so its remaining
   * resolvers run for nobody. See `RequestAbandonedError`.
   */
  abandoned?: boolean;
  /** Identifies this request in DB log lines. See `requestIdOf`. */
  requestId: string;
  /** The GraphQL operation being executed, for DB log lines. */
  operationName: string | null;
  /** What kind of operation it is; null before execution. See `TenantAwareDBClient.mayWrite`. */
  operationType: 'query' | 'mutation' | 'subscription' | null;
};

/**
 * Per-operation state behind the `graphql-operation` log line, created by `requestLogPlugin`.
 *
 * Like {@link DbRequestState}, only ever mutated in place: `AuthContextProvider` reaches it through a
 * per-module copy of the context, so the identity it records must land on this shared object.
 */
export type RequestLogState = {
  /** `performance.now()` when the operation's parameters were parsed. */
  startedAt: number;
  requestId: string;
  /** Inbound `X-Correlation-Id`, shared by every request of one multi-hop operation (MCP tool run). */
  correlationId: string | null;
  operationName: string | null;
  operationType: 'query' | 'mutation' | 'subscription' | null;
  /** Internal user ID of the authenticated caller, once auth has resolved. Never an email. */
  userId: string | null;
  /** The business the operation ran as (the tenant's write target), once auth has resolved. */
  businessId: string | null;
  /** True once execution started; errors before it (parse, validation, context) count separately. */
  executed: boolean;
  /** Errors returned by execution, counted before Yoga masks them. */
  errorCount: number;
  errorCodes: Set<string>;
  /** Set once the line is written, so it is written exactly once. */
  logged: boolean;
  /** The agent client that sent the request (`X-Agent-Client`), when it named one. */
  agentClient?: string | null;
  /** Root fields of a mutation operation: the record of what the caller asked to change. */
  mutationFields?: string[];
  /** How a `@dryRun` / `@atomic` mutation operation ended. */
  transaction?: { mode: 'dryRun' | 'atomic'; committed: boolean };
  /** Set when a destructive mutation ran because the agent sent a valid confirmation token. */
  confirmed?: boolean;
};

export type AccounterContext = YogaInitialContext & {
  env: Environment;
  pool: pg.Pool;
  rawAuth?: RawAuth;
  /** Per-request DB lifecycle state, created by `dbCleanupPlugin`. See {@link DbRequestState}. */
  dbRequest?: DbRequestState;
  /** Per-operation request-log state, created by `requestLogPlugin`. See {@link RequestLogState}. */
  requestLog?: RequestLogState;
};

/**
 * A calendar day, `yyyy-mm-dd`, with no time of day and no timezone (#4560).
 *
 * Postgres `date` columns (see `pgTypeParsers` and pgtyped's `typesOverrides`) and the GraphQL
 * `TimelessDate` scalar carry this type end to end; the scalar validates the exact format at the
 * API boundary.
 *
 * A pattern rather than a union of every valid day: a union of that size (tens of thousands of
 * literals) makes type-checking every expression that touches a date dramatically slower, and
 * would cap the years it can hold.
 */
export declare type TimelessDateString = `${number}-${number}-${number}`;

/**
 * The value of a Postgres `bit(1)` column, as node-pg reads it and as it must be sent: `'1'` or
 * `'0'`. A JS boolean is sent as `t` / `f`, which `bit` rejects. pgtyped types `bit` as `boolean`
 * by default; `typesOverrides` in `pgconfig.json` maps it to this type instead. Every `bit` column
 * in the schema is `bit(1)`.
 */
export declare type BitString = '0' | '1';

export type * from './ledger.js';
export type * from './utils.js';
