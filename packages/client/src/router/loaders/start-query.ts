import { REPORT_BUSINESS_PARAM } from '../../helpers/report-address.js';
import { canSendAuthenticatedRequests } from '../../providers/urql.js';
import type { UserInfo } from '../../providers/user-context.js';
import { readLoaderUserContext, rememberedUserContext } from './root-loader.js';

/**
 * Starts a screen's query from its route loader, beside the screen's code instead of after the
 * screen has mounted. The loader does not wait for the result: the screen reads the same query with
 * the same variables, and joins the request in flight or finds the answer in the store.
 *
 * `code` is what `start` needs to send it: the screen's module, or the query's compiled document.
 * Import it in the loader, not at the top of the file: the router is in the first chunk of every
 * screen. `start` runs once the code is in and a request can carry credentials. Without a session
 * it does not run: the request would only start the re-login flow, for a screen that has not asked
 * for anything yet.
 *
 * A failure is dropped. The screen asks again when it mounts, and reports; a chunk that failed to
 * load is the route's to report.
 *
 * Returns null at once, for the loader to return.
 */
export function startQuery<TCode>(code: Promise<TCode>, start: (code: TCode) => unknown): null {
  void Promise.all([code, Promise.resolve().then(canSendAuthenticatedRequests)])
    .then(([loaded, canSend]) => (canSend ? start(loaded) : null))
    .catch(() => undefined);
  return null;
}

/**
 * {@link startQuery} for a query whose variables come from the user context (the admin business, the
 * read scope).
 *
 * It uses the context this browser read last ({@link rememberedUserContext}), so the query does not
 * wait a round trip for a new one; on a first visit it waits for the root loader's read. A stale
 * context costs a wasted request: the screen builds its variables from the one it is given.
 */
export function startQueryForUser<TCode>(
  code: Promise<TCode>,
  start: (code: TCode, user: UserInfo['context']) => unknown,
): null {
  const remembered = rememberedUserContext();
  const user = remembered
    ? Promise.resolve()
        .then(canSendAuthenticatedRequests)
        .then(canSend => (canSend ? remembered : null))
    : readLoaderUserContext();
  void Promise.all([code, user])
    .then(([loaded, context]) => (context ? start(loaded, context) : null))
    .catch(() => undefined);
  return null;
}

/**
 * {@link startQuery} for a report: of the business its address names (`?business=`), else of the
 * user's admin business, which `start` is then given.
 */
export function startReportQuery<TCode>(
  code: Promise<TCode>,
  searchParams: URLSearchParams,
  start: (code: TCode, adminBusinessId?: string) => unknown,
): null {
  return searchParams.has(REPORT_BUSINESS_PARAM)
    ? startQuery(code, loaded => start(loaded))
    : startQueryForUser(code, (loaded, user) => start(loaded, user.adminBusinessId));
}
