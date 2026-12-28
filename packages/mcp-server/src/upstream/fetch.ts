import { withDevAuthHeader } from '../auth/local-dev-auth.js';
import type { AppConfig } from '../config/env.js';

/**
 * The header this server proves itself with to the API. The API takes an assistant's token only
 * together with it, so a token that leaks from an assistant opens nothing when sent to the API
 * directly. Mirrors `MCP_SERVER_SECRET_HEADER` of `packages/server/src/plugins/auth-plugin.ts`.
 */
export const MCP_SERVER_SECRET_HEADER = 'X-MCP-Server-Secret';

/**
 * `fetch` for every call to the API, with what this server itself adds: its own secret, or in local
 * dev-auth mode the user to act as (`auth/local-dev-auth.ts`). The caller's token is not added
 * here; each call passes it on.
 */
export function upstreamFetch(
  { accounterAuth, localDevAuth }: Pick<AppConfig, 'accounterAuth' | 'localDevAuth'>,
  fetchImpl: typeof fetch,
): typeof fetch {
  if (localDevAuth) {
    return withDevAuthHeader(localDevAuth.userId, fetchImpl);
  }
  if (!accounterAuth) {
    return fetchImpl;
  }
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(MCP_SERVER_SECRET_HEADER, accounterAuth.serverSecret);
    // Following a redirect would hand the secret to wherever it leads.
    return fetchImpl(input, { ...init, headers, redirect: 'error' });
  };
}
