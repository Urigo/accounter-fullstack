import { Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type { ClientInfo } from '../../../auth/client-info.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import type { BusinessMembership } from '../../../shared/types/auth.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import { writeAuditEntry } from '../../common/providers/insert-audit-log.provider.js';
import type { AuditAction } from '../../common/types/audit-events.js';
import type {
  IAddImpliedLoginsQuery,
  ICompleteAccountQuery,
  ICountOtherWaysInQuery,
  IDeletePasskeyQuery,
  IFindAccountByAuth0IdQuery,
  IFindAccountByEmailQuery,
  IFindLoginQuery,
  IGetAccountQuery,
  IGetAccountUseQuery,
  IGetPasskeyByCredentialIdQuery,
  IInsertAccountQuery,
  IInsertPasskeyQuery,
  IIsAddressInUseQuery,
  IListAddressesQuery,
  IListLoginsQuery,
  IListMembershipsQuery,
  IListPasskeysQuery,
  IListSignInsQuery,
  ILockAccountQuery,
  ILockSignInsQuery,
  IRemoveLoginQuery,
  IRenamePasskeyQuery,
  ISaveLoginQuery,
  IUnlinkAuth0IdQuery,
  IUpdateMainAddressQuery,
  IUsePasskeyQuery,
} from '../types.js';

type Queryable = Parameters<typeof writeAuditEntry>[1];

/**
 * An account from when people signed in with Auth0 has the id that Auth0 gave them. For a login with
 * Google that is this and the `sub` Google itself gives, so the login still finds the account.
 */
const AUTH0_GOOGLE_PREFIX = 'google-oauth2|';

const lockSignIns = sql<ILockSignInsQuery>`
  SELECT PG_ADVISORY_XACT_LOCK(HASHTEXTEXTENDED('user-account:' || $key!, 0));
`;

const lockAccount = sql<ILockAccountQuery>`
  SELECT id FROM accounter_schema.user_accounts WHERE id = $userId! FOR UPDATE;
`;

const getAccount = sql<IGetAccountQuery>`
  SELECT id, email, display_name
  FROM accounter_schema.user_accounts
  WHERE id = $userId!;
`;

const findLogin = sql<IFindLoginQuery>`
  SELECT id, user_id, removed_at
  FROM accounter_schema.user_identities
  WHERE provider = $provider!
    AND subject = $subject!;
`;

const findAccountByAuth0Id = sql<IFindAccountByAuth0IdQuery>`
  SELECT id FROM accounter_schema.user_accounts WHERE auth0_user_id = $auth0UserId!;
`;

const listMemberships = sql<IListMembershipsQuery>`
  SELECT business_id, role_id
  FROM accounter_schema.business_users
  WHERE user_id = $userId!
  ORDER BY updated_at DESC;
`;

// Only addresses that were shown to be the person's own. An account from before logins were kept here
// has none yet, so there an invitation it accepted counts: that took a verified address. (One that was
// replaced by another counts as accepted too, but by nobody: its account is still a placeholder.) An
// account with a workspace comes first, then the one the address is the main one of. Someone who no
// longer lets a mailbox open their account does not want its other logins to either.
const findAccountByEmail = sql<IFindAccountByEmailQuery>`
  SELECT ua.id
  FROM accounter_schema.user_accounts ua
  LEFT JOIN LATERAL (
    SELECT TRUE AS found FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id LIMIT 1
  ) membership ON TRUE
  WHERE ua.id IN (
    SELECT id FROM accounter_schema.user_accounts WHERE email = $email!
    UNION
    SELECT user_id FROM accounter_schema.user_identities
    WHERE email = $email! AND email_confirmed AND removed_at IS NULL
    UNION
    SELECT i.user_id FROM accounter_schema.invitations i
    JOIN accounter_schema.business_users bu
      ON bu.user_id = i.user_id AND bu.business_id = i.business_id
    JOIN accounter_schema.user_accounts invited ON invited.id = i.user_id
    WHERE LOWER(i.email) = $email!
      AND i.accepted_at IS NOT NULL
      AND invited.opened_at IS NULL
  )
  AND NOT ua.is_placeholder
  AND NOT EXISTS (
    SELECT 1 FROM accounter_schema.user_identities removed
    WHERE removed.user_id = ua.id
      AND removed.provider = 'EMAIL'
      AND removed.subject = $email!
      AND removed.removed_at IS NOT NULL
  )
  ORDER BY (membership.found IS TRUE) DESC, (ua.email IS NOT DISTINCT FROM $email!) DESC, ua.created_at
  LIMIT 1;
`;

const getAccountUse = sql<IGetAccountUseQuery>`
  SELECT
    EXISTS (
      SELECT 1 FROM accounter_schema.business_users WHERE user_id = $userId!
    ) AS "has_membership!",
    EXISTS (
      SELECT 1
      FROM accounter_schema.super_admins sa
      JOIN accounter_schema.user_accounts ua ON ua.id = $userId!
      WHERE sa.user_id = ua.id
         OR (sa.user_id IS NULL AND sa.auth0_user_id = ua.auth0_user_id)
    ) AS "is_super_admin!";
`;

const isAddressInUse = sql<IIsAddressInUseQuery>`
  SELECT (
    EXISTS (
      SELECT 1 FROM accounter_schema.user_accounts WHERE id = $userId! AND email = $email!
    )
    OR EXISTS (
      SELECT 1 FROM accounter_schema.user_identities
      WHERE user_id = $userId! AND email = $email! AND removed_at IS NULL
    )
  ) AS "in_use!";
`;

const insertAccount = sql<IInsertAccountQuery>`
  INSERT INTO accounter_schema.user_accounts (email, display_name, opened_at)
  VALUES ($email, $displayName, NOW())
  RETURNING id;
`;

// An address stays confirmed while the login is used again in ways that do not confirm it, until the
// login is removed.
const saveLogin = sql<ISaveLoginQuery>`
  INSERT INTO accounter_schema.user_identities AS login
    (user_id, provider, subject, email, email_confirmed, last_used_at)
  VALUES ($userId!, $provider!, $subject!, $email!, $emailConfirmed!, NOW())
  ON CONFLICT (provider, subject) DO UPDATE
  SET user_id = EXCLUDED.user_id,
      email = EXCLUDED.email,
      email_confirmed = EXCLUDED.email_confirmed
        OR (login.email_confirmed AND login.email = EXCLUDED.email AND login.removed_at IS NULL),
      last_used_at = EXCLUDED.last_used_at,
      removed_at = NULL
  RETURNING id;
`;

const unlinkAuth0Id = sql<IUnlinkAuth0IdQuery>`
  UPDATE accounter_schema.user_accounts
  SET auth0_user_id = NULL
  WHERE id = $userId!
    AND auth0_user_id = $auth0UserId!;
`;

// Fills in what the account does not know yet and leaves the rest. A member from before logins were
// kept here gets the address of the login even when it may not be theirs any more: it is what the
// business knows them by, and a link sent there finds them.
const completeAccount = sql<ICompleteAccountQuery>`
  UPDATE accounter_schema.user_accounts ua
  SET email = COALESCE(
        ua.email,
        $ownEmail,
        CASE
          WHEN ua.opened_at IS NULL
            AND EXISTS (
              SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id
            )
          THEN $email!
        END
      ),
      opened_at = COALESCE(ua.opened_at, NOW()),
      display_name = COALESCE(ua.display_name, $displayName)
  WHERE ua.id = $userId!;
`;

// The account's main address and the login with Google it had at Auth0 open it whether or not they
// were used here. Listing them is what lets the person see that, and remove them.
const addImpliedLogins = sql<IAddImpliedLoginsQuery>`
  INSERT INTO accounter_schema.user_identities (user_id, provider, subject, email, email_confirmed)
  SELECT ua.id, 'EMAIL', ua.email, ua.email, TRUE
  FROM accounter_schema.user_accounts ua
  WHERE ua.id = $userId!
    AND ua.email IS NOT NULL
  UNION ALL
  SELECT ua.id, 'GOOGLE', SPLIT_PART(ua.auth0_user_id, '|', 2), ua.email, FALSE
  FROM accounter_schema.user_accounts ua
  WHERE ua.id = $userId!
    AND ua.email IS NOT NULL
    AND STARTS_WITH(ua.auth0_user_id, 'google-oauth2|')
  ON CONFLICT (provider, subject) DO NOTHING;
`;

// A login of the provider AUTH0 is from when people signed in there. It opens nothing any more.
const listLogins = sql<IListLoginsQuery>`
  SELECT id, provider, email, created_at, last_used_at
  FROM accounter_schema.user_identities
  WHERE user_id = $userId!
    AND provider <> 'AUTH0'
    AND removed_at IS NULL
  ORDER BY created_at;
`;

const listAddresses = sql<IListAddressesQuery>`
  SELECT email AS "email!"
  FROM accounter_schema.user_accounts
  WHERE id = $userId!
    AND email IS NOT NULL
  UNION
  SELECT email
  FROM accounter_schema.user_identities
  WHERE user_id = $userId!
    AND email_confirmed
    AND removed_at IS NULL;
`;

const removeLogin = sql<IRemoveLoginQuery>`
  UPDATE accounter_schema.user_identities
  SET removed_at = NOW()
  WHERE id = $id!
    AND user_id = $userId!
    AND removed_at IS NULL
  RETURNING provider, subject, email;
`;

// The main address goes with the login that was removed, unless another one was shown to have it too.
const updateMainAddress = sql<IUpdateMainAddressQuery>`
  UPDATE accounter_schema.user_accounts ua
  SET email = (
    SELECT ui.email FROM accounter_schema.user_identities ui
    WHERE ui.user_id = ua.id AND ui.email_confirmed AND ui.removed_at IS NULL
    ORDER BY (ui.email IS NOT DISTINCT FROM ua.email) DESC, ui.created_at
    LIMIT 1
  )
  WHERE ua.id = $userId!
    AND ua.email = $removedEmail!;
`;

const countOtherWaysIn = sql<ICountOtherWaysInQuery>`
  SELECT (
    SELECT COUNT(*) FROM accounter_schema.user_identities
    WHERE user_id = $userId!
      AND removed_at IS NULL
      AND provider = ANY ($providers!::text[])
      AND id <> $exceptId!::uuid
  ) + (
    SELECT COUNT(*) FROM accounter_schema.user_passkeys
    WHERE user_id = $userId!
      AND id <> $exceptId!::uuid
  ) AS "count!";
`;

const listSignIns = sql<IListSignInsQuery>`
  SELECT id, created_at, HOST(ip_address) AS ip_address,
    details ->> 'method' AS "method!",
    details ->> 'second_step' AS second_step,
    details ->> 'user_agent' AS user_agent
  FROM accounter_schema.audit_logs
  WHERE user_id = $userId!
    AND action = 'USER_LOGIN'
  ORDER BY created_at DESC
  LIMIT 20;
`;

const listPasskeys = sql<IListPasskeysQuery>`
  SELECT id, credential_id, transports, name, synced, created_at, last_used_at
  FROM accounter_schema.user_passkeys
  WHERE user_id = $userId!
  ORDER BY created_at;
`;

const getPasskeyByCredentialId = sql<IGetPasskeyByCredentialIdQuery>`
  SELECT id, user_id, credential_id, public_key, counter, transports
  FROM accounter_schema.user_passkeys
  WHERE credential_id = $credentialId!;
`;

const insertPasskey = sql<IInsertPasskeyQuery>`
  INSERT INTO accounter_schema.user_passkeys
    (user_id, credential_id, public_key, counter, transports, name, synced)
  VALUES
    ($userId!, $credentialId!, $publicKey!, $counter!, $transports!::text[], $name!, $synced!)
  ON CONFLICT (credential_id) DO NOTHING
  RETURNING id;
`;

const usePasskey = sql<IUsePasskeyQuery>`
  UPDATE accounter_schema.user_passkeys
  SET counter = $counter!, last_used_at = NOW()
  WHERE id = $id!
    AND user_id = $userId!
  RETURNING id;
`;

const renamePasskey = sql<IRenamePasskeyQuery>`
  UPDATE accounter_schema.user_passkeys
  SET name = $name!
  WHERE id = $id!
    AND user_id = $userId!
  RETURNING id;
`;

const deletePasskey = sql<IDeletePasskeyQuery>`
  DELETE FROM accounter_schema.user_passkeys
  WHERE id = $id!
    AND user_id = $userId!
  RETURNING name;
`;

export type LoginProvider = 'GOOGLE' | 'EMAIL';

/**
 * How sure it is that the address of a login belongs to whoever signed in with it:
 * - `CURRENT`: they opened a link sent there, or signed in at Google, which runs the mailbox.
 * - `EARLIER`: they could read its mail when they made the login. By now somebody else may.
 */
export type EmailProof = 'CURRENT' | 'EARLIER';

/** A login that was just proven to belong to whoever is asking. */
export type ProvenLogin = {
  provider: LoginProvider;
  /** Google's `sub`, or the email address itself. */
  subject: string;
  email: string;
  emailProof: EmailProof;
  displayName?: string | null;
};

type Login = {
  provider: LoginProvider;
  subject: string;
  displayName: string | null;
  /** The id that an account from before may have for this login. See {@link AUTH0_GOOGLE_PREFIX}. */
  auth0UserId: string | null;
  email: string;
  /**
   * The address, when it is certainly theirs now. Two logins with the same one are the same person's.
   * Any other login opens only the account it already belongs to.
   */
  ownEmail: string | null;
};

function toAuth0Id(provider: LoginProvider, subject: string): string | null {
  return provider === 'GOOGLE' ? `${AUTH0_GOOGLE_PREFIX}${subject}` : null;
}

function toLogin({ provider, subject, emailProof, ...proven }: ProvenLogin): Login {
  const email = proven.email.trim().toLowerCase();
  return {
    provider,
    subject,
    displayName: proven.displayName?.trim().slice(0, 200) || null,
    auth0UserId: toAuth0Id(provider, subject),
    email,
    ownEmail: emailProof === 'CURRENT' ? email : null,
  };
}

const toMembership = (row: { business_id: string; role_id: string }): BusinessMembership => ({
  businessId: row.business_id,
  roleId: row.role_id,
});

export type OpenedAccount = {
  userId: string;
  /** Whether this login opened no account before, and an existing one was found for it. */
  connected: boolean;
};

/** A login or a passkey, named the way its owner would recognize it. */
export type WayIn = { kind: LoginProvider | 'PASSKEY'; label: string };

/** A passkey that was checked and is not saved yet. */
export type NewPasskey = {
  userId: string;
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  name: string;
  synced: boolean;
};

/**
 * People and the ways they sign in. An account (`user_accounts`) is a person; memberships, sessions
 * and tokens hang on it. A login or a passkey opens exactly one account.
 *
 * On the raw pool: nothing here belongs to a business. Every method is about one account, which the
 * caller must have authenticated.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class UserAccountsProvider {
  constructor(private db: DBProvider) {}

  public async get(userId: string) {
    const [account] = await getAccount.run({ userId }, this.db.pool);
    return account ?? null;
  }

  /** Makes changes to how the person signs in wait for each other, until the transaction ends. */
  public async lock(userId: string, client: PoolClient): Promise<void> {
    await lockAccount.run({ userId }, client);
  }

  /** The businesses the person belongs to, the last one that changed first. */
  public async listMemberships(userId: string): Promise<BusinessMembership[]> {
    return (await listMemberships.run({ userId }, this.db)).map(toMembership);
  }

  /** Every address that was shown to be the person's: the main one, and those of their logins. */
  public async listAddresses(userId: string, client?: PoolClient): Promise<string[]> {
    const rows = await listAddresses.run({ userId }, client ?? this.db.pool);
    return rows.map(({ email }) => email);
  }

  /**
   * The account a login opens. One nobody used before is connected to the account that has the same
   * address, or gets an account of its own. Null when nobody used it before and its address may not
   * be the person's any more: it must not lead to an account then, nor make one that the owner of the
   * address would later land in.
   */
  public open(
    proven: ProvenLogin,
    from: ClientInfo,
    outer?: PoolClient,
  ): Promise<OpenedAccount | null> {
    const login = toLogin(proven);
    const { ownEmail, displayName } = login;
    return this.inTransaction(outer, async client => {
      await this.lockSignIns(login, client);
      const known = await this.lockOwner(login, client);
      if (known?.removed) {
        throw new SignInError('METHOD_REMOVED');
      }

      let userId = known?.userId ?? null;
      // An account with a workspace wins over an empty one the person also made, by signing in with
      // another login before they accepted an invitation sent to the same address.
      if (ownEmail && (!userId || !(await this.isInUse(userId, client)))) {
        const byEmail = await this.lockAccountByEmail(ownEmail, client);
        if (byEmail && (!userId || (await this.isInUse(byEmail, client)))) {
          userId = byEmail;
        }
      }
      if (!userId) {
        if (!ownEmail) {
          return null;
        }
        const [created] = await insertAccount.run({ email: ownEmail, displayName }, client);
        await this.connect(login, created.id, null, client);
        return { userId: created.id, connected: false };
      }

      const connected = known?.userId !== userId;
      await this.connect(login, userId, known?.userId ?? null, client);
      if (connected) {
        await this.audit(client, 'SIGN_IN_METHOD_ADDED', userId, {
          client: from,
          details: {
            method: login.provider,
            reason: 'same_verified_email',
            ...(known ? { previous_user_id: known.userId } : {}),
          },
        });
      }
      return { userId, connected };
    });
  }

  /**
   * Adds a login to the account of the person who is signed in and just proved it is theirs. False
   * for one nobody used before whose address may not be theirs any more. `check` runs once the
   * account is locked, and nothing is added if it throws.
   */
  public add(
    userId: string,
    proven: ProvenLogin,
    from: ClientInfo,
    check?: (client: PoolClient) => Promise<void>,
  ): Promise<boolean> {
    const login = toLogin(proven);
    return this.db.transaction(async client => {
      await this.lockSignIns(login, client);
      const known = await this.lockOwner(login, client);
      if (!known && !login.ownEmail) {
        return false;
      }
      const previous = known && known.userId !== userId ? known.userId : null;
      if (previous && (await this.keepsLogin(previous, login, !!known?.removed, client))) {
        throw new SignInError('METHOD_IN_USE');
      }
      await lockAccount.run({ userId }, client);
      await check?.(client);
      await this.connect(login, userId, previous, client);
      await this.audit(client, 'SIGN_IN_METHOD_ADDED', userId, {
        client: from,
        details: {
          method: login.provider,
          reason: 'added_while_signed_in',
          ...(previous ? { previous_user_id: previous } : {}),
        },
      });
      return true;
    });
  }

  /**
   * Whether a login must stay where it is, though whoever is asking proved it is theirs. One that
   * works stays with an account in use. A mailbox that was removed stays while something else in the
   * account has its address: were it free again, the address would lead back into that account.
   */
  private async keepsLogin(
    userId: string,
    login: Login,
    removed: boolean,
    client: PoolClient,
  ): Promise<boolean> {
    if (!removed) {
      return this.isInUse(userId, client);
    }
    if (login.provider !== 'EMAIL') {
      return false;
    }
    const [use] = await isAddressInUse.run({ userId, email: login.subject }, client);
    return use.in_use;
  }

  public listLogins(userId: string) {
    return listLogins.run({ userId }, this.db.pool);
  }

  public listPasskeys(userId: string) {
    return listPasskeys.run({ userId }, this.db.pool);
  }

  /**
   * Removes a login or a passkey from the person's account. Null when the account has no such one.
   * Never the last that works: `offered` are the providers this server lets people sign in with.
   */
  public async removeWayIn(
    params: {
      userId: string;
      id: string;
      offered: readonly LoginProvider[];
      from: ClientInfo;
    },
    outer?: PoolClient,
  ): Promise<WayIn | null> {
    const { userId, id } = params;
    return this.inTransaction(outer, async client => {
      // Two removals at once must not each count the other as what is left, and a sign-in that is
      // under way must see the removal or be seen by it.
      await lockAccount.run({ userId }, client);
      const [{ count }] = await countOtherWaysIn.run(
        { userId, exceptId: id, providers: [...params.offered] },
        client,
      );

      const removed =
        (await this.removeLogin(userId, id, client)) ??
        (await this.removePasskey(userId, id, client));
      if (!removed) {
        return null;
      }
      if (Number(count) === 0) {
        // Thrown inside the transaction, so the removal above is undone.
        throw new SignInError('LAST_METHOD');
      }
      await this.audit(client, 'SIGN_IN_METHOD_REMOVED', userId, {
        client: params.from,
        details: { method: removed.kind },
      });
      return removed;
    });
  }

  private async removeLogin(userId: string, id: string, client: PoolClient): Promise<WayIn | null> {
    const [login] = await removeLogin.run({ userId, id }, client);
    if (!login) {
      return null;
    }
    const provider = login.provider as LoginProvider;
    const auth0UserId = toAuth0Id(provider, login.subject);
    if (auth0UserId) {
      await unlinkAuth0Id.run({ userId, auth0UserId }, client);
    }
    await updateMainAddress.run({ userId, removedEmail: login.email }, client);
    return { kind: provider, label: login.email };
  }

  private async removePasskey(
    userId: string,
    id: string,
    client: PoolClient,
  ): Promise<WayIn | null> {
    const [passkey] = await deletePasskey.run({ userId, id }, client);
    return passkey ? { kind: 'PASSKEY', label: passkey.name } : null;
  }

  public async addPasskey(
    passkey: NewPasskey,
    event: {
      client: ClientInfo;
      /** How it came about, for the audit trail. */
      reason: 'added_while_signed_in' | 'set_up_to_sign_in';
    },
    outer?: PoolClient,
  ): Promise<void> {
    await this.inTransaction(outer, async db => {
      const [row] = await insertPasskey.run(
        { ...passkey, publicKey: Buffer.from(passkey.publicKey) },
        db,
      );
      if (!row) {
        throw new SignInError('METHOD_IN_USE');
      }
      await this.audit(db, 'SIGN_IN_METHOD_ADDED', passkey.userId, {
        client: event.client,
        details: { method: 'PASSKEY', reason: event.reason },
      });
    });
  }

  public async findPasskey(credentialId: string) {
    const [passkey] = await getPasskeyByCredentialId.run({ credentialId }, this.db.pool);
    return passkey ?? null;
  }

  /** Notes that a passkey signs its owner in. In the transaction that does, so it is still theirs. */
  public async usePasskey(
    passkey: { id: string; userId: string; counter: number },
    client: PoolClient,
  ): Promise<void> {
    await lockAccount.run({ userId: passkey.userId }, client);
    const [used] = await usePasskey.run(passkey, client);
    if (!used) {
      throw new SignInError('PASSKEY_UNKNOWN');
    }
  }

  public async renamePasskey(userId: string, id: string, name: string): Promise<boolean> {
    const rows = await renamePasskey.run({ userId, id, name }, this.db.pool);
    return rows.length > 0;
  }

  /** The last times someone signed in to the account, newest first. */
  public listSignIns(userId: string) {
    return listSignIns.run({ userId }, this.db.pool);
  }

  /** Records something the person did to their own account, with no business involved. */
  public recordForUser(
    action: AuditAction,
    userId: string,
    event: { client?: ClientInfo; entityId?: string; details?: Record<string, unknown> },
    client?: PoolClient,
  ): Promise<void> {
    return this.audit(client ?? this.db.pool, action, userId, event);
  }

  /** In the transaction of the caller, or in one of its own. */
  private inTransaction<T>(
    client: PoolClient | undefined,
    run: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return client ? run(client) : this.db.transaction(run);
  }

  /**
   * Makes sign-ins with one login, or with one address, wait for each other, so that two of somebody
   * new end up in one account. Always in this order, so that they never wait for each other in a ring.
   */
  private async lockSignIns({ provider, subject, ownEmail }: Login, client: PoolClient) {
    await lockSignIns.run({ key: `login:${provider}:${subject}` }, client);
    if (ownEmail) {
      await lockSignIns.run({ key: `address:${ownEmail}` }, client);
    }
  }

  /** {@link findOwner}, with the account locked, so that it stays the answer until the end. */
  private async lockOwner(login: Login, client: PoolClient) {
    let locked: string | null = null;
    for (;;) {
      const owner = await this.findOwner(login, client);
      if (!owner || owner.userId === locked) {
        return owner;
      }
      await lockAccount.run({ userId: owner.userId }, client);
      locked = owner.userId;
    }
  }

  /** The account that other logins with this address lead to, locked in the same way. */
  private async lockAccountByEmail(email: string, client: PoolClient): Promise<string | null> {
    let locked: string | null = null;
    for (;;) {
      const [account] = await findAccountByEmail.run({ email }, client);
      const userId = account?.id ?? null;
      if (!userId || userId === locked) {
        return userId;
      }
      await lockAccount.run({ userId }, client);
      locked = userId;
    }
  }

  /** The account that has this login, or had it until it was removed. */
  private async findOwner(
    login: Login,
    client: Queryable,
  ): Promise<{ userId: string; removed: boolean } | null> {
    const [identity] = await findLogin.run(login, client);
    if (identity) {
      return { userId: identity.user_id, removed: identity.removed_at !== null };
    }
    if (login.auth0UserId) {
      const [account] = await findAccountByAuth0Id.run({ auth0UserId: login.auth0UserId }, client);
      if (account) {
        return { userId: account.id, removed: false };
      }
    }
    return null;
  }

  private async isInUse(userId: string, client: PoolClient): Promise<boolean> {
    const [use] = await getAccountUse.run({ userId }, client);
    return use.has_membership || use.is_super_admin;
  }

  /** Points the login at `userId`, taking it from `previousUserId` when it had another account. */
  private async connect(
    login: Login,
    userId: string,
    previousUserId: string | null,
    client: PoolClient,
  ): Promise<void> {
    const { provider, subject, auth0UserId, email, ownEmail, displayName } = login;
    if (previousUserId && previousUserId !== userId && auth0UserId) {
      await unlinkAuth0Id.run({ userId: previousUserId, auth0UserId }, client);
    }
    await saveLogin.run(
      { userId, provider, subject, email, emailConfirmed: ownEmail !== null },
      client,
    );
    await completeAccount.run({ userId, ownEmail, email, displayName }, client);
    await addImpliedLogins.run({ userId }, client);
  }

  private async audit(
    client: Queryable,
    action: AuditAction,
    userId: string,
    event: { client?: ClientInfo; entityId?: string; details?: Record<string, unknown> },
  ): Promise<void> {
    await writeAuditEntry(
      {
        ownerId: null,
        userId,
        action,
        entity: 'UserAccount',
        entityId: event.entityId ?? userId,
        details: event.details ? JSON.stringify(event.details) : null,
        ipAddress: event.client?.ipAddress ?? null,
      },
      client,
    );
  }
}
