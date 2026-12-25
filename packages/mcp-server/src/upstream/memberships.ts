/**
 * Upstream membership source.
 *
 * The connector never derives business memberships from token claims (spec
 * §6.4, §7.1). Instead it forwards the caller's bearer token to the Accounter
 * GraphQL server and reads the memberships back from the dedicated
 * `myMemberships` query. The server decides at request time what the caller
 * may reach, so this is also where a token that ended early is found out: one
 * whose owner disconnected the assistant, or revoked it.
 *
 * This is a {@link MembershipSource} implementation wired into
 * {@link resolveAuthContext}, replacing the default claims source.
 */

import {
  coerceMembership,
  type BusinessMembership,
  type MembershipSource,
} from '../auth/identity.js';
import {
  createReadOperation,
  UpstreamError,
  type UpstreamGraphQLClient,
} from './graphql-client.js';

/**
 * Read-only query for the authenticated caller's own business memberships.
 *
 * `businessName` is selected so the server's instructions and the tools can name the caller's
 * businesses, and take a name in `business`, without a second upstream round trip — this
 * query already runs on every authenticated request, so the name rides along
 * for free. It is never used for authorization: a name only ever resolves to one of the ids
 * this same answer carries.
 */
export const MY_MEMBERSHIPS_QUERY = /* GraphQL */ `
  query McpMyMemberships {
    myMemberships {
      businessId
      roleId
      businessName
    }
  }
`;

interface MyMembershipsData {
  myMemberships?: unknown;
}

/**
 * Typed, read-only wrapper around `myMemberships`. Maps the GraphQL rows to the
 * internal {@link BusinessMembership} shape via the shared `coerceMembership`.
 *
 * A non-array payload violates the server's non-null `[MyBusinessMembership!]!`
 * contract, so it is treated as an upstream error rather than silently coerced
 * to an empty (unscoped) result. A legitimately empty list maps to `[]`.
 */
const runMyMemberships = createReadOperation<
  MyMembershipsData,
  Record<string, never>,
  BusinessMembership[]
>(MY_MEMBERSHIPS_QUERY, data => {
  // A misbehaving upstream/proxy can return `data: null` (which the client
  // passes through, since only `undefined` is treated as "no data"). Guard it
  // so we raise a sanitized UpstreamError instead of a raw TypeError.
  if (!data || typeof data !== 'object') {
    throw new UpstreamError('UPSTREAM_ERROR', 'Upstream returned an invalid response body', false);
  }
  const rows = data.myMemberships;
  if (!Array.isArray(rows)) {
    throw new UpstreamError(
      'UPSTREAM_ERROR',
      'Upstream myMemberships did not return a list',
      false,
    );
  }
  const memberships: BusinessMembership[] = [];
  for (const row of rows) {
    const membership = coerceMembership(row);
    if (membership) {
      memberships.push(membership);
    }
  }
  return memberships;
});

/**
 * How the server says that the caller has no business whose books they may read: they belong to
 * none yet, or have no role that reads books. An answer, not a failure.
 */
const NO_BUSINESS_CODES: readonly (string | undefined)[] = ['ONBOARDING_REQUIRED', 'FORBIDDEN'];

export interface UpstreamMembershipSourceOptions {
  /** The shared upstream GraphQL client. */
  client: UpstreamGraphQLClient;
  /**
   * The caller's `Authorization` header value (`Bearer <token>`) to forward.
   * Never logged. Omitted ⇒ no header sent (the upstream will reject as 401,
   * which surfaces as an error rather than a silent empty scope).
   */
  authorization?: string;
  /** Correlation id propagated to the upstream call for tracing. */
  correlationId: string;
}

/**
 * Build a {@link MembershipSource} that resolves memberships from the server by
 * forwarding the caller's token to `myMemberships`.
 *
 * Error semantics: any upstream/auth/infra failure throws (the caller lets it
 * surface as 401/5xx) so a failed lookup never degrades into a silent empty
 * scope. It resolves to `[]` only when the server said so: with an empty list,
 * or with one of {@link NO_BUSINESS_CODES}. Someone like that can still connect,
 * and the instructions tell the model why there is nothing to read.
 *
 * The identity is carried entirely by the forwarded token, so the resolved
 * principal is not consulted here.
 *
 * **This call must never send `x-business-scope`** — unlike every tool call,
 * which goes through `ToolExecutionContext.upstream`. This is the query that
 * *discovers* the scope, so scoping it would be circular: it would narrow the
 * very result used to compute the scope, and a stale or not-yet-known business
 * id would be rejected upstream at authentication time, failing the whole
 * request rather than returning an empty list. The context is therefore built
 * inline with only `{ correlationId, authorization }`, and a test locks this in.
 */
export function createUpstreamMembershipSource(
  options: UpstreamMembershipSourceOptions,
): MembershipSource {
  const { client, authorization, correlationId } = options;
  return async () => {
    try {
      return await runMyMemberships(client, {}, { correlationId, authorization });
    } catch (error) {
      if (error instanceof UpstreamError && NO_BUSINESS_CODES.includes(error.answer.graphqlCode)) {
        return [];
      }
      throw error;
    }
  };
}
