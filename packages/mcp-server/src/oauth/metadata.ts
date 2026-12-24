/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728).
 *
 * Clients discover how to authenticate to this MCP server by fetching the
 * well-known document served here. The document points at the authorization
 * server and declares that bearer tokens are accepted via the `Authorization`
 * header only (never query params — see spec §6.5).
 */

/**
 * What a client can ask for at Accounter's own authorization server. The person who connects it
 * decides which they allow. Mirrors `packages/server/src/auth/oauth/scopes.ts`.
 */
export const ACCOUNTER_SCOPES = ['accounter:read', 'accounter:write'] as const;

/** Well-known root path for the protected resource metadata document. */
export const PROTECTED_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource';

/** Path of the MCP endpoint this server exposes as its protected resource. */
export const MCP_RESOURCE_PATH = '/mcp';

/** Inputs for building the metadata document. Kept explicit for testability. */
export interface ProtectedResourceMetadataConfig {
  /** Canonical resource identifier, including the MCP path (for example `<origin>/mcp`). */
  resource: string;
  /** Authorization server issuer URLs. */
  authorizationServers: readonly string[];
  /** What a client can ask for there, when that is known. */
  scopes?: readonly string[];
}

/** Shape of the served metadata document (RFC 9728 subset). */
export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported?: string[];
  bearer_methods_supported: string[];
}

/**
 * Build the protected resource metadata document. Pure and config-driven — no
 * environment-specific values are hardcoded.
 */
export function buildProtectedResourceMetadata(
  config: ProtectedResourceMetadataConfig,
): ProtectedResourceMetadata {
  return {
    resource: config.resource,
    authorization_servers: [...config.authorizationServers],
    ...(config.scopes && { scopes_supported: [...config.scopes] }),
    // Tokens are accepted only in the Authorization header, never query params.
    bearer_methods_supported: ['header'],
  };
}

/** Canonical resource identifier: the public origin plus the resource path. */
export function protectedResourceUrl(
  publicBaseUrl: string,
  resourcePath: string = MCP_RESOURCE_PATH,
): string {
  const base = publicBaseUrl.replace(/\/+$/, '');
  const path = resourcePath.replace(/\/+$/, '');
  if (!path) {
    return base;
  }
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * RFC 9728 serves the metadata for a resource with a path at the well-known
 * root followed by that path: `/.well-known/oauth-protected-resource/mcp`.
 */
export function protectedResourceMetadataPath(resourcePath: string = MCP_RESOURCE_PATH): string {
  const path = resourcePath.replace(/\/+$/, '');
  if (!path) {
    return PROTECTED_RESOURCE_METADATA_PATH;
  }
  return `${PROTECTED_RESOURCE_METADATA_PATH}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Absolute URL of the metadata document, given the MCP public base URL. */
export function protectedResourceMetadataUrl(
  publicBaseUrl: string,
  resourcePath: string = MCP_RESOURCE_PATH,
): string {
  return `${publicBaseUrl.replace(/\/+$/, '')}${protectedResourceMetadataPath(resourcePath)}`;
}
