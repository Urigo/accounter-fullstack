import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * Storage of Accounter's own OAuth server, which signs AI assistants in to the MCP server.
 *
 * - `oauth_records`: what `oidc-provider` keeps between requests (registered clients, requests that
 *   wait for a person, codes, grants, refresh tokens), one row per record. `id` is the SHA-256 of the
 *   record's identifier, because for a code or a refresh token the identifier is the secret itself.
 *   `user_id` ties a person's grants and tokens to their account, to list and revoke them.
 *   `redirect_uri`, on a grant, is where the person saw their answer go when they allowed the app: an
 *   app may register several such addresses, and only this one tells the person which app it is.
 * - `oauth_signing_keys`: the keys access tokens are signed with, encrypted with
 *   CREDENTIALS_ENCRYPTION_KEY. The server creates the first one itself, so there is nothing to set up.
 *
 * Neither belongs to a business, so neither has row-level security.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE accounter_schema.oauth_records, accounter_schema.oauth_signing_keys;`
 */
export default {
  name: '2026-12-24T15-20-00.oauth-server.sql',
  run: ({ sql }) => sql`
    CREATE TABLE accounter_schema.oauth_records (
      model       TEXT        NOT NULL,
      id          TEXT        NOT NULL,
      payload     JSONB       NOT NULL,
      grant_id    TEXT,
      user_id     UUID
                              CONSTRAINT oauth_records_user_id_fk
                                REFERENCES accounter_schema.user_accounts (id)
                                ON UPDATE CASCADE ON DELETE CASCADE,
      redirect_uri TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      consumed_at TIMESTAMPTZ,
      expires_at  TIMESTAMPTZ NOT NULL,
      CONSTRAINT oauth_records_pk PRIMARY KEY (model, id)
    );
    CREATE INDEX oauth_records_grant_id_idx ON accounter_schema.oauth_records (grant_id)
      WHERE grant_id IS NOT NULL;
    CREATE INDEX oauth_records_user_id_idx ON accounter_schema.oauth_records (user_id)
      WHERE user_id IS NOT NULL;
    CREATE INDEX oauth_records_expires_at_idx ON accounter_schema.oauth_records (expires_at);

    COMMENT ON TABLE accounter_schema.oauth_records IS
      'Records of the OAuth server that AI assistants sign in through: clients, codes, grants and refresh tokens';
    COMMENT ON COLUMN accounter_schema.oauth_records.id IS
      'SHA-256 of the identifier of the record, in hex: for codes and tokens the identifier is the secret';
    COMMENT ON COLUMN accounter_schema.oauth_records.redirect_uri IS
      'On a grant: where the app sent the person back to when they allowed it';

    CREATE TABLE accounter_schema.oauth_signing_keys (
      kid                   TEXT        NOT NULL CONSTRAINT oauth_signing_keys_pk PRIMARY KEY,
      private_key_encrypted TEXT        NOT NULL,
      created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    COMMENT ON TABLE accounter_schema.oauth_signing_keys IS
      'Keys that sign access tokens for the MCP server. The newest signs, and the others only verify';
  `,
} satisfies MigrationExecutor;
