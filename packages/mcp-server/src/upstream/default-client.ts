import { env, type AppConfig } from '../config/env.js';
import { getServiceVersion } from '../version.js';
import { upstreamFetch } from './fetch.js';
import { UpstreamGraphQLClient } from './graphql-client.js';

let cached: UpstreamGraphQLClient | undefined;

/**
 * Build the client for this server's own reads (the membership lookup) as a configuration calls
 * for. The caller's bearer token is forwarded per call.
 */
export function createUpstreamClient(
  config: Pick<AppConfig, 'upstream' | 'accounterAuth' | 'localDevAuth'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): UpstreamGraphQLClient {
  return new UpstreamGraphQLClient({
    endpoint: config.upstream.graphqlUrl,
    timeoutMs: config.upstream.timeoutMs,
    // What this client sends is the membership lookup that precedes every call a model makes.
    // "(memberships)" tells it apart from the model's own operations in the server's request log.
    agentClient: `accounter-mcp/${getServiceVersion()} (memberships)`,
    fetchImpl: upstreamFetch(config, fetchImpl),
  });
}

/**
 * The process-wide upstream GraphQL client, configured from the environment
 * (endpoint + timeout budget). Lazily created and memoized.
 */
export function getUpstreamClient(): UpstreamGraphQLClient {
  cached ??= createUpstreamClient(env);
  return cached;
}

/** Test-only: reset the memoized client. */
export function resetUpstreamClient(): void {
  cached = undefined;
}
