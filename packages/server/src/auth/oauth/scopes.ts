/** What an app can ask for. The person it asks may allow it only to read. */
export const READ_SCOPE = 'accounter:read';
export const WRITE_SCOPE = 'accounter:write';

/** The claim of an access token that names its grant: the id of its row in `oauth_records`. */
export const GRANT_CLAIM = 'grant_id';

export type RequestedScopes = {
  /** Those of ours: always reading, and maybe writing. */
  access: string[];
  /** The ones that OAuth itself defines, such as `offline_access`. */
  other: string[];
};

/** Splits a request's `scope`. One that names none of ours asks for everything. */
export function parseScopes(scope: string | undefined): RequestedScopes {
  const requested = [...new Set(scope?.split(' ').filter(Boolean))];
  const readOnly = requested.includes(READ_SCOPE) && !requested.includes(WRITE_SCOPE);
  return {
    access: readOnly ? [READ_SCOPE] : [READ_SCOPE, WRITE_SCOPE],
    other: requested.filter(name => name !== READ_SCOPE && name !== WRITE_SCOPE),
  };
}
