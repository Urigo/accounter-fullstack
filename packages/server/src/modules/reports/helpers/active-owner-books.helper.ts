import { GraphQLError } from 'graphql';

/**
 * Guarded reading of the active owner's books, for form 973 (the taxable income of Part F).
 *
 * Why the guard is still needed: the tax computation (`loadAnnualTaxData`) reads the ledger, tax
 * categories, tax rates and business trips of the requested owner (#5207), but the summary of a
 * trip (`businessTripSummary`) still converts its expenses with the currencies of the session's
 * admin context. When the active business keeps its books in another currency than the owner, the
 * owner's excess trip expenses are silently missing from its taxable income. The guard can go once
 * the summary reads the trip owner's currencies.
 *
 * The helper does not build issues. It returns a neutral {@link ActiveOwnerBooksOutcome} and the
 * caller maps it to its own issue.
 */

/** Why the books were not read. */
export type ActiveOwnerBooksSkipReason =
  /** The requested owner is not the request's active business. */
  | 'NOT_ACTIVE_OWNER'
  /**
   * The request has no active business at all (the check failed with `FORBIDDEN`). Only reported
   * when the caller asked for `noActiveBusiness: 'SKIP'`.
   */
  | 'NO_ACTIVE_BUSINESS';

/** How the guard treats a request that has no active business. */
export type NoActiveBusinessMode =
  /** The `FORBIDDEN` error propagates. */
  | 'THROW'
  /** The books are skipped with reason `NO_ACTIVE_BUSINESS`. */
  | 'SKIP';

/** How the guard treats a failing load. */
export type LoadFailureMode =
  /** The error propagates unchanged. */
  | 'THROW'
  /**
   * The error is returned as a `FAILED` outcome. Nothing is logged and no message is chosen: both
   * are the caller's job (what is safe to show differs per report).
   */
  | 'CAPTURE';

export interface ActiveOwnerBooksFailure {
  status: 'FAILED';
  /** What the load threw. */
  error: unknown;
}

/**
 * The outcome of {@link withActiveOwnerBooks}. `FAILED` only occurs with `loadFailure: 'CAPTURE'`.
 */
export type ActiveOwnerBooksOutcome<T, Failure extends LoadFailureMode = LoadFailureMode> =
  | { status: 'LOADED'; data: T }
  | { status: 'SKIPPED'; reason: ActiveOwnerBooksSkipReason }
  | (Failure extends 'CAPTURE' ? ActiveOwnerBooksFailure : never);

export interface WithActiveOwnerBooksOptions<Failure extends LoadFailureMode> {
  /**
   * What a request without an active business does. Stated by every caller, so that none changes
   * its behaviour by default.
   */
  noActiveBusiness: NoActiveBusinessMode;
  /** What a failing `load` does. Stated by every caller, for the same reason. */
  loadFailure: Failure;
}

/**
 * Runs `load` only when the requested owner is the request's active business, and reports the
 * outcome without interpreting it (see the file comment for why the guard exists). Callers pass
 * `() => isActiveReportOwner(injector, ownerId)` (or a check they were given):
 *
 * - `LOADED` with the data of `load`.
 * - `SKIPPED` with `NOT_ACTIVE_OWNER` when the owner is another business, or with
 *   `NO_ACTIVE_BUSINESS` when the request has none (`noActiveBusiness: 'SKIP'`; with `'THROW'` the
 *   `FORBIDDEN` error propagates).
 * - `FAILED` when `load` throws (`loadFailure: 'CAPTURE'`; with `'THROW'` it propagates).
 *
 * Any other failure of the active-owner check (no auth context, say) always propagates: it is not
 * a reason to skip.
 */
export async function withActiveOwnerBooks<T, Failure extends LoadFailureMode>(
  isActiveOwner: () => Promise<boolean>,
  load: () => Promise<T>,
  options: WithActiveOwnerBooksOptions<Failure>,
): Promise<ActiveOwnerBooksOutcome<T, Failure>> {
  let active: boolean;
  try {
    active = await isActiveOwner();
  } catch (error) {
    if (
      options.noActiveBusiness === 'SKIP' &&
      error instanceof GraphQLError &&
      error.extensions.code === 'FORBIDDEN'
    ) {
      return { status: 'SKIPPED', reason: 'NO_ACTIVE_BUSINESS' };
    }
    throw error;
  }
  if (!active) {
    return { status: 'SKIPPED', reason: 'NOT_ACTIVE_OWNER' };
  }

  if (options.loadFailure === 'THROW') {
    return { status: 'LOADED', data: await load() };
  }
  try {
    return { status: 'LOADED', data: await load() };
  } catch (error) {
    return { status: 'FAILED', error } as ActiveOwnerBooksOutcome<T, Failure>;
  }
}
