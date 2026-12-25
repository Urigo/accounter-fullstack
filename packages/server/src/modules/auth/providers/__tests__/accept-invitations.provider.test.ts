import { createHash } from 'node:crypto';
import { GraphQLError } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pgTypedRuntimeMock = vi.hoisted(() => {
  const runMocks = {
    updateInvitationAcceptanceRun: vi.fn(),
    getInvitationForAcceptanceRun: vi.fn(),
    getInvitationByIdForAcceptanceRun: vi.fn(),
    getInvitationByTokenRun: vi.fn(),
    getUserIdByAuth0UserIdRun: vi.fn(),
    insertAcceptedBusinessUserRun: vi.fn(),
    updateBusinessUserAuth0IdRun: vi.fn(),
    insertAuditLogRun: vi.fn(),
    isAuth0UserReferencedElsewhereRun: vi.fn(),
    deleteInvitationPlaceholderUserRun: vi.fn(),
    hasPendingInvitationForEmailRun: vi.fn(),
  };

  const sql = vi.fn((strings: TemplateStringsArray) => {
    const query = strings.join(' ');

    if (query.includes('SET accepted_at = NOW()')) {
      return { run: runMocks.updateInvitationAcceptanceRun };
    }
    if (query.includes('WHERE id = $id') && query.includes('FOR UPDATE')) {
      return { run: runMocks.getInvitationByIdForAcceptanceRun };
    }
    if (query.includes('AND accepted_at IS NULL') && query.includes('FOR UPDATE')) {
      return { run: runMocks.getInvitationForAcceptanceRun };
    }
    if (query.includes('WHERE token_hash = $tokenHash;') && !query.includes('FOR UPDATE')) {
      return { run: runMocks.getInvitationByTokenRun };
    }
    if (query.includes('FROM accounter_schema.business_users') && query.includes('LIMIT 1')) {
      return { run: runMocks.getUserIdByAuth0UserIdRun };
    }
    if (query.includes('INSERT INTO accounter_schema.business_users')) {
      return { run: runMocks.insertAcceptedBusinessUserRun };
    }
    if (query.includes('INSERT INTO accounter_schema.audit_logs')) {
      return { run: runMocks.insertAuditLogRun };
    }
    if (
      query.includes('UPDATE accounter_schema.business_users') &&
      query.includes('SET auth0_user_id = $auth0UserId')
    ) {
      return { run: runMocks.updateBusinessUserAuth0IdRun };
    }

    if (query.includes('AS "referenced!"')) {
      return { run: runMocks.isAuth0UserReferencedElsewhereRun };
    }
    if (query.includes('SELECT EXISTS') && query.includes('lower(email) = lower($email)')) {
      return { run: runMocks.hasPendingInvitationForEmailRun };
    }
    if (query.includes('DELETE FROM accounter_schema.business_users')) {
      return { run: runMocks.deleteInvitationPlaceholderUserRun };
    }

     throw new Error(`Unexpected SQL in test: ${query}`);
  });

  return {
    runMocks,
    sql,
    reset() {
      for (const runMock of Object.values(runMocks)) {
        runMock.mockReset();
      }
    },
  };
});

vi.mock('@pgtyped/runtime', () => ({
  sql: pgTypedRuntimeMock.sql,
}));

const auditLogsProviderMock = {
  log: vi.fn(),
};

vi.mock('../../../common/providers/audit-logs.provider.js', () => ({
  AuditLogsProvider: class {
    log = auditLogsProviderMock.log;
  },
}));

import { AcceptInvitationsProvider } from '../accept-invitations.provider.js';

const [
  updateInvitationAcceptanceRun,
  getInvitationForAcceptanceRun,
  getInvitationByIdForAcceptanceRun,
  getInvitationByTokenRun,
  getUserIdByAuth0UserIdRun,
  insertAcceptedBusinessUserRun,
  updateBusinessUserAuth0IdRun,
  isAuth0UserReferencedElsewhereRun,
  deleteInvitationPlaceholderUserRun,
  hasPendingInvitationForEmailRun,
] = [
  pgTypedRuntimeMock.runMocks.updateInvitationAcceptanceRun,
  pgTypedRuntimeMock.runMocks.getInvitationForAcceptanceRun,
  pgTypedRuntimeMock.runMocks.getInvitationByIdForAcceptanceRun,
  pgTypedRuntimeMock.runMocks.getInvitationByTokenRun,
  pgTypedRuntimeMock.runMocks.getUserIdByAuth0UserIdRun,
  pgTypedRuntimeMock.runMocks.insertAcceptedBusinessUserRun,
  pgTypedRuntimeMock.runMocks.updateBusinessUserAuth0IdRun,
  pgTypedRuntimeMock.runMocks.isAuth0UserReferencedElsewhereRun,
  pgTypedRuntimeMock.runMocks.deleteInvitationPlaceholderUserRun,
  pgTypedRuntimeMock.runMocks.hasPendingInvitationForEmailRun,
];

function activeInvitation(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'inv-1',
    user_id: 'invited-user',
    business_id: 'business-1',
    role_id: 'employee',
    email: 'invitee@example.com',
    auth0_user_id: 'auth0|invitee',
    auth0_user_created: true,
    accepted_at: null,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    ...overrides,
  };
}

describe('AcceptInvitationsProvider', () => {
  let dbClient: { query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };
  let dbProvider: { pool: { connect: ReturnType<typeof vi.fn> } };
  let auth0ManagementProvider: {
    unblockUser: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
    isUnusedInvitationUser: ReturnType<typeof vi.fn>;
    getUserEmailById: ReturnType<typeof vi.fn>;
  };
  let provider: AcceptInvitationsProvider;
  let auditLog: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    pgTypedRuntimeMock.reset();
    pgTypedRuntimeMock.sql.mockClear();

    dbClient = {
      query: vi.fn().mockResolvedValue(undefined),
      release: vi.fn(),
    };

    dbProvider = {
      pool: {
        connect: vi.fn().mockResolvedValue(dbClient),
      },
    };

    auth0ManagementProvider = {
      unblockUser: vi.fn().mockResolvedValue(undefined),
      deleteUser: vi.fn().mockResolvedValue(undefined),
      isUnusedInvitationUser: vi.fn().mockResolvedValue(true),
      getUserEmailById: vi.fn().mockResolvedValue(null),
    };

    isAuth0UserReferencedElsewhereRun.mockResolvedValue([{ referenced: false }]);
    deleteInvitationPlaceholderUserRun.mockResolvedValue([]);

    auditLog = vi.fn().mockResolvedValue(undefined);
    provider = new AcceptInvitationsProvider(
      dbProvider as any,
      auth0ManagementProvider as any,
      { log: auditLog } as any,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('inserts business user when authenticated caller already exists', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
    insertAcceptedBusinessUserRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    const result = await provider.acceptInvitation('token-1', 'auth0|caller', 'invitee@example.com');

    // The audit entry says what proved the right to the invitation: here, the link's token.
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INVITATION_ACCEPTED',
        details: expect.objectContaining({ method: 'token' }),
      }),
      dbClient,
    );
    expect(result).toEqual({
      success: true,
      businessId: 'business-1',
      roleId: 'employee',
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'COMMIT');
    expect(getInvitationForAcceptanceRun).toHaveBeenCalledWith(
      {
        tokenHash: createHash('sha256').update('token-1').digest('hex'),
      },
      dbClient,
    );
    expect(insertAcceptedBusinessUserRun).toHaveBeenCalledWith(
      {
        userId: 'existing-user',
        auth0UserId: 'auth0|caller',
        ownerId: 'business-1',
        roleId: 'employee',
      },
      dbClient,
    );
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.deleteUser).toHaveBeenCalledWith('auth0|invitee');
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(updateInvitationAcceptanceRun).toHaveBeenCalledWith(
      { id: 'inv-1', userId: 'existing-user' },
      dbClient,
    );
    expect(deleteInvitationPlaceholderUserRun).toHaveBeenCalledWith(
      { userId: 'invited-user', ownerId: 'business-1' },
      dbClient,
    );
    expect(dbClient.release).toHaveBeenCalledOnce();
  });

  it('refuses an invitation that carries a role the application never grants', async () => {
    // No invitation is created with such a role. One written straight into the table is not
    // turned into a membership either.
    getInvitationForAcceptanceRun.mockResolvedValue([
      { ...activeInvitation(), role_id: 'demo_viewer' },
    ]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);

    await expect(
      provider.acceptInvitation('token-1', 'auth0|caller', 'invitee@example.com'),
    ).rejects.toMatchObject({
      message: 'The role demo_viewer cannot be granted through the application',
    });

    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
    expect(dbClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(dbClient.query).not.toHaveBeenCalledWith('COMMIT');
  });

  it('updates pending business user when caller is authenticated but not found in business_users', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([]);
    updateBusinessUserAuth0IdRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-2', 'auth0|caller', 'invitee@example.com');

    expect(updateBusinessUserAuth0IdRun).toHaveBeenCalledWith(
      {
        auth0UserId: 'auth0|caller',
        userId: 'invited-user',
        ownerId: 'business-1',
      },
      dbClient,
    );
    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'COMMIT');
    expect(auth0ManagementProvider.deleteUser).toHaveBeenCalledWith('auth0|invitee');
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(deleteInvitationPlaceholderUserRun).not.toHaveBeenCalled();
  });

  it('does not delete an existing Auth0 user when accepted with another account', async () => {
    auth0ManagementProvider.isUnusedInvitationUser.mockResolvedValue(false);
    getInvitationForAcceptanceRun.mockResolvedValue([
      activeInvitation({ auth0_user_id: 'auth0|existing', auth0_user_created: false }),
    ]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
    insertAcceptedBusinessUserRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-existing', 'auth0|caller', 'invitee@example.com');

    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'COMMIT');
  });

  it('does not unblock an existing Auth0 user the invitation did not create', async () => {
    auth0ManagementProvider.isUnusedInvitationUser.mockResolvedValue(false);
    getInvitationForAcceptanceRun.mockResolvedValue([
      activeInvitation({ auth0_user_id: 'auth0|existing', auth0_user_created: false }),
    ]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
    insertAcceptedBusinessUserRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-existing', 'auth0|existing', 'invitee@example.com');

    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('unblocks an unused placeholder reused from an earlier invitation', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([
      activeInvitation({ auth0_user_id: 'auth0|placeholder', auth0_user_created: false }),
    ]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([]);
    updateBusinessUserAuth0IdRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-reused', 'auth0|placeholder', 'invitee@example.com');

    expect(auth0ManagementProvider.isUnusedInvitationUser).toHaveBeenCalledWith('auth0|placeholder');
    expect(auth0ManagementProvider.unblockUser).toHaveBeenCalledWith('auth0|placeholder');
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('does not delete an invitation-created Auth0 user that has been used', async () => {
    auth0ManagementProvider.isUnusedInvitationUser.mockResolvedValue(false);
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([]);
    updateBusinessUserAuth0IdRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-used', 'auth0|caller', 'invitee@example.com');

    expect(auth0ManagementProvider.isUnusedInvitationUser).toHaveBeenCalledWith('auth0|invitee');
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('does not delete an invitation-created Auth0 user still referenced elsewhere', async () => {
    isAuth0UserReferencedElsewhereRun.mockResolvedValue([{ referenced: true }]);
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([]);
    updateBusinessUserAuth0IdRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-shared', 'auth0|caller', 'invitee@example.com');

    expect(isAuth0UserReferencedElsewhereRun).toHaveBeenCalledWith(
      { auth0UserId: 'auth0|invitee', excludeInvitationId: 'inv-1' },
      dbClient,
    );
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('rejects a call without an authenticated user', async () => {
    await expect(
      provider.acceptInvitation('token-3', null as unknown as string, null),
    ).rejects.toMatchObject({
      extensions: { code: 'TOKEN_INVALID' },
    });

    expect(dbProvider.pool.connect).not.toHaveBeenCalled();
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('rejects a caller whose email does not match an invitation pointing at another account', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([
      activeInvitation({ auth0_user_id: 'auth0|other-member', auth0_user_created: false }),
    ]);

    await expect(
      provider.acceptInvitation('token-mismatch', 'auth0|caller', 'caller@example.com'),
    ).rejects.toMatchObject({
      extensions: { code: 'INVITATION_EMAIL_MISMATCH' },
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('rejects a caller without a verified email', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    auth0ManagementProvider.getUserEmailById.mockResolvedValue({
      email: 'invitee@example.com',
      emailVerified: false,
    });

    await expect(
      provider.acceptInvitation('token-unverified', 'auth0|caller', null),
    ).rejects.toMatchObject({
      message: expect.stringContaining('invitee@example.com'),
      extensions: { code: 'EMAIL_NOT_VERIFIED', signedInEmail: 'invitee@example.com' },
    });

    expect(auth0ManagementProvider.getUserEmailById).toHaveBeenCalledWith('auth0|caller');
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
  });

  it('accepts a caller whose verified email is resolved from Auth0', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    auth0ManagementProvider.getUserEmailById.mockResolvedValue({
      email: 'Invitee@Example.com',
      emailVerified: true,
    });
    getUserIdByAuth0UserIdRun.mockResolvedValue([]);
    updateBusinessUserAuth0IdRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-verified', 'auth0|caller', null);

    expect(updateBusinessUserAuth0IdRun).toHaveBeenCalledWith(
      { auth0UserId: 'auth0|caller', userId: 'invited-user', ownerId: 'business-1' },
      dbClient,
    );
  });

  it('unblocks invitation auth0 user when authenticated caller matches invitation auth0_user_id', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([
      activeInvitation({ auth0_user_id: 'auth0|same-user' }),
    ]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
    insertAcceptedBusinessUserRun.mockResolvedValue([]);
    updateInvitationAcceptanceRun.mockResolvedValue([]);

    await provider.acceptInvitation('token-same', 'auth0|same-user', 'invitee@example.com');

    expect(auth0ManagementProvider.unblockUser).toHaveBeenCalledWith('auth0|same-user');
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
  });

  it('throws TOKEN_ALREADY_USED when invitation is already accepted', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([]);
    getInvitationByTokenRun.mockResolvedValue([
      activeInvitation({ accepted_at: new Date().toISOString() }),
    ]);

    await expect(
      provider.acceptInvitation('token-4', 'auth0|caller', 'invitee@example.com'),
    ).rejects.toMatchObject({
      extensions: { code: 'TOKEN_ALREADY_USED' },
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(dbClient.release).toHaveBeenCalledOnce();
  });

  it('throws TOKEN_EXPIRED when invitation is expired', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([]);
    getInvitationByTokenRun.mockResolvedValue([
      activeInvitation({ expires_at: new Date(Date.now() - 60_000).toISOString() }),
    ]);

    await expect(
      provider.acceptInvitation('token-5', 'auth0|caller', 'invitee@example.com'),
    ).rejects.toMatchObject({
      extensions: { code: 'TOKEN_EXPIRED' },
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
  });

  it('rolls back and throws TOKEN_INVALID when no invitation can be accepted', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([]);
    getInvitationByTokenRun.mockResolvedValue([]);

    await expect(
      provider.acceptInvitation('token-6', 'auth0|caller', 'invitee@example.com'),
    ).rejects.toMatchObject({
      extensions: { code: 'TOKEN_INVALID' },
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
  });

  it('rolls back and maps Auth0 cleanup failures to GraphQLError', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
    insertAcceptedBusinessUserRun.mockResolvedValue([]);
    auth0ManagementProvider.deleteUser.mockRejectedValueOnce(new Error('provider unavailable'));

    await expect(
      provider.acceptInvitation('token-7', 'auth0|caller', 'invitee@example.com'),
    ).rejects.toSatisfy(error => {
      return error instanceof GraphQLError && error.extensions?.code === 'AUTH0_ERROR';
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
  });

  it('rejects authenticated claim when email does not match invitation email', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation({ email: 'invitee@example.com' })]);

    await expect(
      provider.acceptInvitation('token-8', 'auth0|caller', 'Different@Example.com'),
    ).rejects.toMatchObject({
      message: expect.stringMatching(
        /sent to invitee@example\.com, but you are signed in as different@example\.com/,
      ),
      extensions: {
        code: 'INVITATION_EMAIL_MISMATCH',
        invitedEmail: 'invitee@example.com',
        signedInEmail: 'different@example.com',
      },
    });

    expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
    expect(getUserIdByAuth0UserIdRun).not.toHaveBeenCalled();
    expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.unblockUser).not.toHaveBeenCalled();
    expect(auth0ManagementProvider.deleteUser).not.toHaveBeenCalled();
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
  });

  it('reports an unverified email without naming one when Auth0 returns none', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([activeInvitation()]);
    auth0ManagementProvider.getUserEmailById.mockResolvedValue(null);

    await expect(
      provider.acceptInvitation('token-no-email', 'auth0|caller', null),
    ).rejects.toMatchObject({
      extensions: { code: 'EMAIL_NOT_VERIFIED', signedInEmail: null },
    });
    expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
  });

  it('does not reveal the invited email before the token matches an open invitation', async () => {
    getInvitationForAcceptanceRun.mockResolvedValue([]);
    getInvitationByTokenRun.mockResolvedValue([]);

    const error = await provider
      .acceptInvitation('unknown-token', 'auth0|caller', 'different@example.com')
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });
    expect((error as GraphQLError).message).not.toContain('@');
  });

  describe('hasPendingInvitationForEmail', () => {
    it('reports an open invitation for the email', async () => {
      hasPendingInvitationForEmailRun.mockResolvedValue([{ exists: true }]);

      await expect(provider.hasPendingInvitationForEmail(' invitee@example.com ')).resolves.toBe(
        true,
      );
      expect(hasPendingInvitationForEmailRun).toHaveBeenCalledWith(
        { email: 'invitee@example.com' },
        dbProvider.pool,
      );
    });

    it('reports none when no open invitation exists', async () => {
      hasPendingInvitationForEmailRun.mockResolvedValue([{ exists: false }]);

      await expect(provider.hasPendingInvitationForEmail('nobody@example.com')).resolves.toBe(
        false,
      );
    });

    it('does not query for a blank email', async () => {
      await expect(provider.hasPendingInvitationForEmail('  ')).resolves.toBe(false);
      expect(hasPendingInvitationForEmailRun).not.toHaveBeenCalled();
    });
  });

  describe('claimInvitation', () => {
    const verifiedIdentity = {
      auth0UserId: 'auth0|caller',
      email: 'invitee@example.com',
      emailVerified: true,
    };

    it('accepts an invitation matched by verified email, without a token', async () => {
      getInvitationByIdForAcceptanceRun.mockResolvedValue([activeInvitation()]);
      getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
      insertAcceptedBusinessUserRun.mockResolvedValue([]);
      updateInvitationAcceptanceRun.mockResolvedValue([]);

      const result = await provider.claimInvitation('inv-1', verifiedIdentity);

      expect(result).toEqual({ success: true, businessId: 'business-1', roleId: 'employee' });
      // Only the verified email proved the right to this invitation, and the audit
      // entry says so, apart from acceptances through the link.
      expect(auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'INVITATION_ACCEPTED',
          details: expect.objectContaining({ method: 'verified_email' }),
        }),
        dbClient,
      );
      expect(getInvitationByIdForAcceptanceRun).toHaveBeenCalledWith({ id: 'inv-1' }, dbClient);
      // The token lookup must not be involved — tokens are hashed and unavailable here.
      expect(getInvitationForAcceptanceRun).not.toHaveBeenCalled();
      expect(dbClient.query).toHaveBeenNthCalledWith(2, 'COMMIT');
      // The invitation is re-pointed at the claiming user, exactly as the token
      // path does it — the shared tail owns that write.
      expect(updateInvitationAcceptanceRun).toHaveBeenCalledWith(
        { id: 'inv-1', userId: 'existing-user' },
        dbClient,
      );
    });

    it('refuses an unverified email outright', async () => {
      // The verified email is the only proof of ownership on this path, so an
      // unverified one must not even reach the lookup.
      auth0ManagementProvider.getUserEmailById.mockResolvedValue({
        email: 'invitee@example.com',
        emailVerified: false,
      });

      await expect(
        provider.claimInvitation('inv-1', { ...verifiedIdentity, emailVerified: false }),
      ).rejects.toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });

      expect(dbProvider.pool.connect).not.toHaveBeenCalled();
      expect(getInvitationByIdForAcceptanceRun).not.toHaveBeenCalled();
    });

    it('refuses an identity with no email anywhere', async () => {
      auth0ManagementProvider.getUserEmailById.mockResolvedValue(null);

      await expect(
        provider.claimInvitation('inv-1', { ...verifiedIdentity, email: null }),
      ).rejects.toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });

      expect(dbProvider.pool.connect).not.toHaveBeenCalled();
    });

    it('reads the verified email from the Auth0 profile when the token has none', async () => {
      // Access tokens for a custom API often omit the email claim. Without this
      // fallback the invitations viewer lists could never be claimed.
      auth0ManagementProvider.getUserEmailById.mockResolvedValue({
        email: 'Invitee@Example.com',
        emailVerified: true,
      });
      getInvitationByIdForAcceptanceRun.mockResolvedValue([activeInvitation()]);
      getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
      insertAcceptedBusinessUserRun.mockResolvedValue([]);
      updateInvitationAcceptanceRun.mockResolvedValue([]);

      const result = await provider.claimInvitation('inv-1', {
        auth0UserId: 'auth0|caller',
        email: null,
        emailVerified: false,
      });

      expect(result).toEqual({ success: true, businessId: 'business-1', roleId: 'employee' });
      expect(auth0ManagementProvider.getUserEmailById).toHaveBeenCalledWith('auth0|caller');
      expect(dbClient.query).toHaveBeenNthCalledWith(2, 'COMMIT');
    });

    it('does not look up the Auth0 profile when the token already has a verified email', async () => {
      getInvitationByIdForAcceptanceRun.mockResolvedValue([activeInvitation()]);
      getUserIdByAuth0UserIdRun.mockResolvedValue([{ user_id: 'existing-user' }]);
      insertAcceptedBusinessUserRun.mockResolvedValue([]);
      updateInvitationAcceptanceRun.mockResolvedValue([]);

      await provider.claimInvitation('inv-1', verifiedIdentity);

      expect(auth0ManagementProvider.getUserEmailById).not.toHaveBeenCalled();
    });

    it('refuses an invitation addressed to somebody else', async () => {
      getInvitationByIdForAcceptanceRun.mockResolvedValue([
        activeInvitation({ email: 'somebody-else@example.com' }),
      ]);

      const error = await provider
        .claimInvitation('inv-1', verifiedIdentity)
        .catch((e: unknown) => e);

      // Unlike the token path's INVITATION_EMAIL_MISMATCH, nothing names the
      // invited address: the caller holds no secret that entitles them to it.
      expect(error).toMatchObject({ extensions: { code: 'TOKEN_INVALID' } });
      expect((error as GraphQLError).message).not.toContain('@');
      expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
      expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
      expect(insertAcceptedBusinessUserRun).not.toHaveBeenCalled();
      expect(updateBusinessUserAuth0IdRun).not.toHaveBeenCalled();
    });

    it('reports accepted, expired and unknown invitations identically', async () => {
      // The id is the only input, so distinguishing these would let a caller
      // probe for which invitation ids exist.
      getInvitationByIdForAcceptanceRun.mockResolvedValue([]);

      await expect(provider.claimInvitation('inv-gone', verifiedIdentity)).rejects.toMatchObject({
        extensions: { code: 'TOKEN_INVALID' },
      });

      expect(dbClient.query).toHaveBeenNthCalledWith(2, 'ROLLBACK');
      expect(updateInvitationAcceptanceRun).not.toHaveBeenCalled();
    });
  });
});
