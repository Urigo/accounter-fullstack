import type { ScraperApiKeyBusinessQuery } from '../gql/index.js';
import { GraphQLRequestError, requestGraphQL } from './http.js';
import { API_KEY_BUSINESS } from './mutations.js';

/** Long enough for a server waking up, short enough to wait for with the form open. */
const TIMEOUT_MS = 10_000;

export type ApiKeyCheck =
  | {
      ok: true;
      latencyMs: number;
      /** The business the key belongs to; missing when the server takes the key but can't say. */
      business?: { accounterId: string; name?: string };
    }
  | { ok: false; latencyMs: number; error: string };

const errorCodes = (error: GraphQLRequestError) =>
  new Set((error.response.errors ?? []).map(e => e.extensions?.code));

/** For an answer that Accounter's GraphQL endpoint can't have given. */
const notTheEndpoint = (serverUrl: string) =>
  `${serverUrl} is not Accounter's GraphQL endpoint. The address includes its path, for example http://localhost:4000/graphql.`;

function describeFailure(error: unknown, serverUrl: string): string {
  // A 2xx is not enough: anything serving a SPA answers an unknown path with index.html and a
  // 200. Only a GraphQL result proves this address is really Accounter's.
  if (error instanceof SyntaxError) return notTheEndpoint(serverUrl);
  if (error instanceof GraphQLRequestError) {
    const { status, body, errors } = error.response;
    if (status === 401 || status === 403 || errorCodes(error).has('UNAUTHENTICATED')) {
      return 'Accounter does not accept this API key. It may have been revoked, or belong to another server.';
    }
    const [first] = errors ?? [];
    if (first) return first.message;
    if (status === 404 || status === 405) return notTheEndpoint(serverUrl);
    return `HTTP ${status}: ${body.slice(0, 200) || 'no answer'}`;
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `${serverUrl} did not answer in ${TIMEOUT_MS / 1000} seconds. Try again in a moment.`;
  }
  // What `fetch` throws when there is no answer at all. Its own message is just "fetch failed".
  if (error instanceof TypeError) {
    return `Could not reach ${serverUrl}. Check the address, and that Accounter is running there.`;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Asks Accounter which business an API key belongs to. That also proves the address and the key
 * are right, which a query anyone may run would not.
 */
export async function checkApiKey(serverUrl: string, apiKey: string): Promise<ApiKeyCheck> {
  const started = performance.now();
  const latencyMs = () => Math.round(performance.now() - started);
  try {
    const data = await requestGraphQL<ScraperApiKeyBusinessQuery | null>({
      url: serverUrl,
      query: API_KEY_BUSINESS,
      variables: {},
      // The header the uploads send: an `Authorization` header is verified another way.
      headers: { 'X-API-Key': apiKey },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!data || !('userContext' in data)) {
      return { ok: false, latencyMs: latencyMs(), error: notTheEndpoint(serverUrl) };
    }
    // A key belongs to one business. With any other number there is none to name.
    const memberships = data.userContext?.memberships ?? [];
    const [membership] = memberships;
    if (!membership || memberships.length > 1) return { ok: true, latencyMs: latencyMs() };
    return {
      ok: true,
      latencyMs: latencyMs(),
      business: {
        accounterId: membership.businessId,
        ...(membership.businessName && { name: membership.businessName }),
      },
    };
  } catch (error) {
    // The server took the key and then couldn't answer: a business whose settings aren't complete
    // yet, or a server from before this question. Uploads don't depend on the answer.
    if (error instanceof GraphQLRequestError) {
      const codes = errorCodes(error);
      if (codes.has('FORBIDDEN') || codes.has('GRAPHQL_VALIDATION_FAILED')) {
        return { ok: true, latencyMs: latencyMs() };
      }
    }
    return { ok: false, latencyMs: latencyMs(), error: describeFailure(error, serverUrl) };
  }
}
