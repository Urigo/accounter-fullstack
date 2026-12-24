import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Tokens for programs, with an end date.
 *
 * - `personal_access_tokens`: a person's own token for the GraphQL API and the MCP server, for tools
 *   that cannot open a browser to sign in. It acts as that person with what they can do at the moment
 *   of the request, less what the token leaves out: writing (`access`), or some of their businesses
 *   (`business_ids`, NULL for all of them, including ones they join later). It always expires.
 * - `api_keys.expires_at`: until now a key worked until somebody revoked it. Keys that exist keep
 *   working (NULL), and new ones get a date.
 * - `token_hint` and `key_hint`: the last characters of the secret, which is stored only as a hash, so
 *   people can tell their tokens apart.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE accounter_schema.personal_access_tokens;`
 * `ALTER TABLE accounter_schema.api_keys DROP COLUMN expires_at, DROP COLUMN key_hint;`
 */
export default {
  name: '2026-12-24T15-10-00.access-tokens.sql',
  run: ({ sql }) => sql`
    CREATE TABLE accounter_schema.personal_access_tokens (
      id           UUID        NOT NULL DEFAULT uuidv7() CONSTRAINT personal_access_tokens_pk PRIMARY KEY,
      user_id      UUID        NOT NULL
                               CONSTRAINT personal_access_tokens_user_id_fk
                                 REFERENCES accounter_schema.user_accounts (id)
                                 ON UPDATE CASCADE ON DELETE CASCADE,
      name         TEXT        NOT NULL
                               CONSTRAINT personal_access_tokens_name_check
                                 CHECK (CHAR_LENGTH(name) BETWEEN 1 AND 100),
      token_hash   TEXT        NOT NULL CONSTRAINT personal_access_tokens_token_hash_unique UNIQUE,
      token_hint   TEXT        NOT NULL,
      access       TEXT        NOT NULL
                               CONSTRAINT personal_access_tokens_access_check
                                 CHECK (access IN ('READ', 'READ_WRITE')),
      business_ids UUID[]
                               CONSTRAINT personal_access_tokens_business_ids_check
                                 CHECK (CARDINALITY(business_ids) > 0),
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at   TIMESTAMPTZ NOT NULL,
      last_used_at TIMESTAMPTZ,
      revoked_at   TIMESTAMPTZ
    );
    CREATE INDEX personal_access_tokens_user_id_idx ON accounter_schema.personal_access_tokens (user_id);

    COMMENT ON TABLE accounter_schema.personal_access_tokens IS
      'Tokens people create for their own tools. Each acts as its owner, with the same access or less';
    COMMENT ON COLUMN accounter_schema.personal_access_tokens.token_hash IS
      'SHA-256 of the token, in hex. The token itself is shown once and not stored';
    COMMENT ON COLUMN accounter_schema.personal_access_tokens.business_ids IS
      'The businesses the token can reach; NULL for every business of its owner';

    ALTER TABLE accounter_schema.api_keys
      ADD COLUMN expires_at TIMESTAMPTZ,
      ADD COLUMN key_hint TEXT;

    COMMENT ON COLUMN accounter_schema.api_keys.expires_at IS
      'When the key stops working; NULL for keys created before keys had an end date';
    COMMENT ON COLUMN accounter_schema.api_keys.key_hint IS
      'The last characters of the key, to tell keys apart';
  `,
} satisfies MigrationExecutor;
