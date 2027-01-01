import { type MigrationExecutor } from '../pg-migrator.js';

/**
 * A second step when signing in. A person can set up an authenticator app, and from then on Google or
 * an emailed link is not enough to sign in to their account: they also enter a code of the app, or a
 * recovery code. A passkey stays enough, since it is two steps in one.
 *
 * - `user_authenticator_apps`: the app of a person, one at most. The secret makes the codes, so it is
 *   encrypted with a key that is not in the database. `last_used_step` is the time step of the last
 *   code that was accepted. A code is accepted only when its step is later, so each works once.
 * - `user_recovery_codes`: the codes a person keeps for when the phone is lost. Each works once. They
 *   are random, so a plain hash protects them.
 * - `user_sessions.second_step`: which code came after the login. NULL when none was asked for.
 * - `auth_flows.kind`: a sign-in that waits for its second step, and an app that is being set up.
 *
 * The version before this one neither reads nor writes any of it.
 *
 * The migrator runs forward only. To roll back by hand:
 * `DELETE FROM accounter_schema.auth_flows WHERE kind IN ('SECOND_STEP', 'AUTHENTICATOR_APP');`
 * `ALTER TABLE accounter_schema.auth_flows
 *    DROP CONSTRAINT auth_flows_kind_check,
 *    ADD CONSTRAINT auth_flows_kind_check
 *      CHECK (kind IN ('GOOGLE', 'EMAIL', 'PASSKEY_SIGN_IN', 'PASSKEY_REGISTRATION'));`
 * `ALTER TABLE accounter_schema.user_sessions DROP COLUMN second_step;`
 * `DROP TABLE accounter_schema.user_recovery_codes, accounter_schema.user_authenticator_apps;`
 */
export default {
  name: '2027-01-01T16-00-00.second-step.sql',
  run: ({ sql }) => sql`
    CREATE TABLE accounter_schema.user_authenticator_apps (
      user_id          UUID        NOT NULL
                                   CONSTRAINT user_authenticator_apps_pk PRIMARY KEY
                                   CONSTRAINT user_authenticator_apps_user_id_fk
                                     REFERENCES accounter_schema.user_accounts (id)
                                     ON UPDATE CASCADE ON DELETE CASCADE,
      secret_encrypted TEXT        NOT NULL,
      last_used_step   BIGINT      NOT NULL,
      created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at     TIMESTAMPTZ
    );

    COMMENT ON TABLE accounter_schema.user_authenticator_apps IS
      'The authenticator app that makes the codes a person signs in with after their login';
    COMMENT ON COLUMN accounter_schema.user_authenticator_apps.secret_encrypted IS
      'What the codes are made from, encrypted with CREDENTIALS_ENCRYPTION_KEY';
    COMMENT ON COLUMN accounter_schema.user_authenticator_apps.last_used_step IS
      'The 30-second step of the last code that was accepted. An earlier one, or the same, is refused';

    CREATE TABLE accounter_schema.user_recovery_codes (
      user_id   UUID        NOT NULL
                            CONSTRAINT user_recovery_codes_user_id_fk
                              REFERENCES accounter_schema.user_accounts (id)
                              ON UPDATE CASCADE ON DELETE CASCADE,
      code_hash TEXT        NOT NULL,
      used_at   TIMESTAMPTZ,
      CONSTRAINT user_recovery_codes_pk PRIMARY KEY (user_id, code_hash)
    );

    COMMENT ON TABLE accounter_schema.user_recovery_codes IS
      'Codes that each stand in for the authenticator app once, for when it is lost';
    COMMENT ON COLUMN accounter_schema.user_recovery_codes.code_hash IS
      'SHA-256 of the code, in hex';

    ALTER TABLE accounter_schema.user_sessions
      ADD COLUMN second_step TEXT
        CONSTRAINT user_sessions_second_step_check
          CHECK (second_step IN ('AUTHENTICATOR_APP', 'RECOVERY_CODE'));

    COMMENT ON COLUMN accounter_schema.user_sessions.second_step IS
      'Which code the person entered after their login. NULL when none was asked for';

    ALTER TABLE accounter_schema.auth_flows
      DROP CONSTRAINT auth_flows_kind_check,
      ADD CONSTRAINT auth_flows_kind_check
        CHECK (kind IN (
          'GOOGLE', 'EMAIL', 'PASSKEY_SIGN_IN', 'PASSKEY_REGISTRATION', 'SECOND_STEP', 'AUTHENTICATOR_APP'
        ));
  `,
} satisfies MigrationExecutor;
