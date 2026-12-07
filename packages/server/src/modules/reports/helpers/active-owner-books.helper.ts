import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { isActiveReportOwner } from '../../auth/helpers/report-owner.helper.js';

/**
 * Guarded reading of the active owner's books, for the annual reports (forms 1214, 901א and 6111).
 *
 * Why a guard: the tax computation and everything built on it (`loadAnnualTaxData`,
 * `getShaam6111Data`, the corporate tax rates) reads settings that belong to the *session*: the
 * admin context (tax categories), the tenant's corporate tax rates, the year's business trips.
 * Only the ledger is read per owner. The result is therefore only consistent for the request's
 * active business (the session's write target); for any other business in the read scope it would
 * mix that business's ledger with the active business's settings. Until those reads take the owner
 * as a parameter (see the caveat on `loadAnnualTaxData`), every report that reads the books for a
 * requested owner goes through {@link withActiveOwnerBooks}.
 *
 * Each report has its own issue shape (1214 mapping issues with a rule ID, 901א issues with a code
 * and a severity, 6111 issues with a path), so the helper does not build issues. It returns a
 * neutral {@link ActiveOwnerBooksOutcome} and each caller maps it to its own issue.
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
  /** The error is returned as a `FAILED` outcome (nothing is logged: that is the caller's job). */
  | 'CAPTURE';

export interface ActiveOwnerBooksFailure {
  status: 'FAILED';
  /** What the load threw. */
  error: unknown;
  /**
   * The error's message when it is meant for users (a `GraphQLError`, e.g. "No tax rate for
   * year"); `null` for anything else (a database error, say), whose text must stay out of
   * responses.
   */
  userMessage: string | null;
}

/**
 * The outcome of {@link withActiveOwnerBooks}. `FAILED` only occurs with `loadFailure: 'CAPTURE'`.
 */
export type ActiveOwnerBooksOutcome<T, Failure extends LoadFailureMode = LoadFailureMode> =
  | { status: 'LOADED'; data: T }
  | { status: 'SKIPPED'; reason: ActiveOwnerBooksSkipReason }
  | (Failure extends 'CAPTURE' ? ActiveOwnerBooksFailure : never);

/**
 * Who the books are read for. Either the request (`injector`) and the requested owner, whose
 * check is then {@link isActiveReportOwner}, or an already-bound check, for callers that receive
 * it from outside (and for tests).
 */
export type ActiveOwnerBooksOwner =
  { injector: Injector; ownerId: string } | { isActiveOwner: () => Promise<boolean> };

export interface WithActiveOwnerBooksOptions<
  NoActive extends NoActiveBusinessMode,
  Failure extends LoadFailureMode,
> {
  /**
   * What a request without an active business does. Stated by every caller, so that none changes
   * its behaviour by default.
   */
  noActiveBusiness: NoActive;
  /** What a failing `load` does. Stated by every caller, for the same reason. */
  loadFailure: Failure;
}

/**
 * Runs `load` only when the requested owner is the request's active business, and reports the
 * outcome without interpreting it (see the file comment for why the guard exists):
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
export async function withActiveOwnerBooks<
  T,
  NoActive extends NoActiveBusinessMode,
  Failure extends LoadFailureMode,
>(
  owner: ActiveOwnerBooksOwner,
  load: () => Promise<T>,
  options: WithActiveOwnerBooksOptions<NoActive, Failure>,
): Promise<ActiveOwnerBooksOutcome<T, Failure>> {
  const isActiveOwner =
    'isActiveOwner' in owner
      ? owner.isActiveOwner
      : () => isActiveReportOwner(owner.injector, owner.ownerId);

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
    return {
      status: 'FAILED',
      error,
      userMessage: error instanceof GraphQLError ? error.message : null,
    } as ActiveOwnerBooksOutcome<T, Failure>;
  }
}
