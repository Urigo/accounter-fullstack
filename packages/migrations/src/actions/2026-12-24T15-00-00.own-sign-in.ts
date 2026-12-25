import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * What Accounter needs to sign people in itself, without Auth0: who can sign in as whom, and the
 * sessions they get. Nothing here belongs to a business, so there is no `owner_id` and no row-level
 * security, as in `user_accounts`. The server reads and writes these tables only through
 * `modules/auth/providers`, always for one user or one token.
 *
 * - `user_accounts.email` and `display_name`: the main address and the name of the person, set when they
 *   sign in. The members list reads them, so it needs no call to Auth0.
 * - `user_accounts.opened_at`: when a login first opened the account through these tables. NULL for one
 *   from before them. Until then what Auth0 knows of it, and the invitation it accepted, say whose it
 *   is; afterwards only its logins do.
 * - `user_accounts.is_placeholder`: nobody has signed in to the account yet, which is how the account
 *   of an invitation starts out. Computed, so there is one definition of it.
 * - `user_identities`: the ways a person can prove who they are. `subject` is Google's `sub` claim, the
 *   address itself for links sent by email, or an Auth0 id. Unique, so one identity never opens two
 *   accounts. One the person removes stays, with `removed_at`: without it the next sign-in with the
 *   same address would add it back. The Auth0 id in `user_accounts` gets its row here the first time
 *   the person signs in, so a missing row means that nobody did yet.
 * - `user_identities.email_confirmed`: whether the address was the person's when they signed in. A link
 *   sent there shows that, and so does Google for a mailbox it runs. Google and Auth0 also call an
 *   address verified that somebody could read years ago, so without this it leads nobody to the account.
 * - `user_passkeys`: WebAuthn credentials. Only public keys: nothing here can sign anyone in.
 * - `user_sessions`: one row per signed-in browser. The cookie holds a random token and the table its
 *   SHA-256, so reading the table gives nobody a session.
 * - `auth_flows`: the state of a sign-in in progress (Google's redirect, an emailed link, a passkey
 *   challenge). Kept hashed, short-lived, and deleted by the request that uses it, so each works once.
 * - `auth_rate_limits`: how often an address or a client used a sign-in endpoint in a time window.
 *   Unlogged: losing the counters in a crash is harmless, and they are written on every attempt.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DROP TABLE accounter_schema.auth_rate_limits, accounter_schema.auth_flows,
 *  accounter_schema.user_sessions, accounter_schema.user_passkeys, accounter_schema.user_identities;`
 * `ALTER TABLE accounter_schema.user_accounts DROP COLUMN is_placeholder, DROP COLUMN opened_at,
 *  DROP COLUMN email, DROP COLUMN display_name;`
 */
export default {
  name: '2026-12-24T15-00-00.own-sign-in.sql',
  run: ({ sql }) => sql`
    ALTER TABLE accounter_schema.user_accounts
      ADD COLUMN email TEXT
        CONSTRAINT user_accounts_email_check
          CHECK (email = LOWER(email) AND CHAR_LENGTH(email) BETWEEN 3 AND 320),
      ADD COLUMN display_name TEXT
        CONSTRAINT user_accounts_display_name_check
          CHECK (CHAR_LENGTH(display_name) BETWEEN 1 AND 200),
      ADD COLUMN opened_at TIMESTAMPTZ;
    ALTER TABLE accounter_schema.user_accounts
      ADD COLUMN is_placeholder BOOLEAN
        GENERATED ALWAYS AS (opened_at IS NULL AND auth0_user_id IS NULL AND email IS NULL) VIRTUAL;

    COMMENT ON COLUMN accounter_schema.user_accounts.email IS
      'The main address of the person, shown to be theirs, in lower case. NULL when no login has one';
    COMMENT ON COLUMN accounter_schema.user_accounts.opened_at IS
      'When a login first opened the account. NULL for one from before logins were kept here, and for a placeholder';
    COMMENT ON COLUMN accounter_schema.user_accounts.is_placeholder IS
      'Whether nobody has signed in to the account yet: the account of an invitation that waits';
    COMMENT ON COLUMN accounter_schema.user_accounts.display_name IS
      'The name the sign-in provider gave';

    CREATE TABLE accounter_schema.user_identities (
      id           UUID        NOT NULL DEFAULT uuidv7() CONSTRAINT user_identities_pk PRIMARY KEY,
      user_id      UUID        NOT NULL
                               CONSTRAINT user_identities_user_id_fk
                                 REFERENCES accounter_schema.user_accounts (id)
                                 ON UPDATE CASCADE ON DELETE CASCADE,
      provider     TEXT        NOT NULL
                               CONSTRAINT user_identities_provider_check
                                 CHECK (provider IN ('GOOGLE', 'EMAIL', 'AUTH0')),
      subject      TEXT        NOT NULL
                               CONSTRAINT user_identities_subject_check
                                 CHECK (CHAR_LENGTH(subject) BETWEEN 1 AND 320),
      email        TEXT        NOT NULL
                               CONSTRAINT user_identities_email_check
                                 CHECK (email = LOWER(email) AND CHAR_LENGTH(email) BETWEEN 3 AND 320),
      email_confirmed BOOLEAN  NOT NULL DEFAULT FALSE,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at TIMESTAMPTZ,
      removed_at   TIMESTAMPTZ,
      CONSTRAINT user_identities_provider_subject_unique UNIQUE (provider, subject)
    );
    CREATE INDEX user_identities_user_id_idx ON accounter_schema.user_identities (user_id);
    CREATE INDEX user_identities_email_idx ON accounter_schema.user_identities (email);

    COMMENT ON TABLE accounter_schema.user_identities IS
      'The ways a person signs in: a Google account, or an address that receives sign-in links';
    COMMENT ON COLUMN accounter_schema.user_identities.subject IS
      'What identifies the person to the provider: the sub claim of Google or Auth0, or the address in lower case';
    COMMENT ON COLUMN accounter_schema.user_identities.email IS
      'The address of this identity when it was last used, in lower case';
    COMMENT ON COLUMN accounter_schema.user_identities.email_confirmed IS
      'Whether the address was shown to be the person''s own. Only then do other logins with it open the account';
    COMMENT ON COLUMN accounter_schema.user_identities.removed_at IS
      'When the person removed this way of signing in. It opens no account until they add it back';

    CREATE TABLE accounter_schema.user_passkeys (
      id            UUID        NOT NULL DEFAULT uuidv7() CONSTRAINT user_passkeys_pk PRIMARY KEY,
      user_id       UUID        NOT NULL
                                CONSTRAINT user_passkeys_user_id_fk
                                  REFERENCES accounter_schema.user_accounts (id)
                                  ON UPDATE CASCADE ON DELETE CASCADE,
      credential_id TEXT        NOT NULL CONSTRAINT user_passkeys_credential_id_unique UNIQUE,
      public_key    BYTEA       NOT NULL,
      counter       BIGINT      NOT NULL DEFAULT 0,
      transports    TEXT[]      NOT NULL DEFAULT '{}',
      name          TEXT        NOT NULL
                                CONSTRAINT user_passkeys_name_check
                                  CHECK (CHAR_LENGTH(name) BETWEEN 1 AND 60),
      synced        BOOLEAN     NOT NULL DEFAULT FALSE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at  TIMESTAMPTZ
    );
    CREATE INDEX user_passkeys_user_id_idx ON accounter_schema.user_passkeys (user_id);

    COMMENT ON TABLE accounter_schema.user_passkeys IS
      'Passkeys (WebAuthn credentials) people sign in with. Holds public keys only';
    COMMENT ON COLUMN accounter_schema.user_passkeys.counter IS
      'Signature counter of the authenticator; one that goes backwards means a copied key';
    COMMENT ON COLUMN accounter_schema.user_passkeys.synced IS
      'Whether the authenticator backs the passkey up to other devices';

    CREATE TABLE accounter_schema.user_sessions (
      id           UUID        NOT NULL DEFAULT uuidv7() CONSTRAINT user_sessions_pk PRIMARY KEY,
      token_hash   TEXT        NOT NULL CONSTRAINT user_sessions_token_hash_unique UNIQUE,
      user_id      UUID        NOT NULL
                               CONSTRAINT user_sessions_user_id_fk
                                 REFERENCES accounter_schema.user_accounts (id)
                                 ON UPDATE CASCADE ON DELETE CASCADE,
      method       TEXT        NOT NULL
                               CONSTRAINT user_sessions_method_check
                                 CHECK (method IN ('GOOGLE', 'EMAIL', 'PASSKEY', 'AUTH0')),
      created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at   TIMESTAMPTZ NOT NULL,
      revoked_at   TIMESTAMPTZ,
      ip_address   TEXT,
      user_agent   TEXT
                               CONSTRAINT user_sessions_user_agent_check
                                 CHECK (CHAR_LENGTH(user_agent) <= 400)
    );
    CREATE INDEX user_sessions_user_id_idx ON accounter_schema.user_sessions (user_id);
    CREATE INDEX user_sessions_expires_at_idx ON accounter_schema.user_sessions (expires_at);

    COMMENT ON TABLE accounter_schema.user_sessions IS
      'Signed-in browsers. A session ends when it is revoked, when it expires, or after a week without use';
    COMMENT ON COLUMN accounter_schema.user_sessions.token_hash IS
      'SHA-256 of the random token in the session cookie, in hex';
    COMMENT ON COLUMN accounter_schema.user_sessions.expires_at IS
      'When the session ends however much it is used';

    CREATE TABLE accounter_schema.auth_flows (
      token_hash TEXT        NOT NULL CONSTRAINT auth_flows_pk PRIMARY KEY,
      kind       TEXT        NOT NULL
                             CONSTRAINT auth_flows_kind_check
                               CHECK (kind IN ('GOOGLE', 'EMAIL', 'PASSKEY_SIGN_IN', 'PASSKEY_REGISTRATION')),
      user_id    UUID
                             CONSTRAINT auth_flows_user_id_fk
                               REFERENCES accounter_schema.user_accounts (id)
                               ON UPDATE CASCADE ON DELETE CASCADE,
      data       JSONB       NOT NULL DEFAULT '{}'::JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX auth_flows_expires_at_idx ON accounter_schema.auth_flows (expires_at);

    COMMENT ON TABLE accounter_schema.auth_flows IS
      'Sign-ins in progress. The request that uses a row deletes it, so each works once';
    COMMENT ON COLUMN accounter_schema.auth_flows.user_id IS
      'The signed-in person, when the flow adds a way to sign in to their account';

    CREATE UNLOGGED TABLE accounter_schema.auth_rate_limits (
      bucket       TEXT        NOT NULL,
      window_start TIMESTAMPTZ NOT NULL,
      hits         INTEGER     NOT NULL DEFAULT 1,
      CONSTRAINT auth_rate_limits_pk PRIMARY KEY (bucket, window_start)
    );
    CREATE INDEX auth_rate_limits_window_start_idx ON accounter_schema.auth_rate_limits (window_start);

    COMMENT ON TABLE accounter_schema.auth_rate_limits IS
      'Attempts per sign-in endpoint and caller in a time window. The bucket holds a hash, never an address';
  `,
} satisfies MigrationExecutor;
