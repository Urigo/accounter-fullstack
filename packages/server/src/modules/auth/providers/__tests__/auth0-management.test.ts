import { ManagementClient } from 'auth0';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../../shared/types/index.js';
import { Auth0ManagementProvider } from '../auth0-management.provider.js';

const users = vi.hoisted(() => ({ delete: vi.fn(), get: vi.fn(), listUsersByEmail: vi.fn() }));

vi.mock('auth0', () => ({
  ManagementClient: vi.fn(function () {
    return { users };
  }),
}));

const auth0 = {
  domain: 'test-domain',
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  audience: 'test-audience',
  managementAudience: 'test-management-audience',
  webClientId: 'web-app',
};

const createProvider = (env: Partial<Environment> = { auth0 }) =>
  new Auth0ManagementProvider(env as Environment);

const invited = { user_id: 'auth0|invited', app_metadata: { registered_by: 'accounter' } };

describe('Auth0ManagementProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });

  it('asks the Management API with the credentials made for it', () => {
    createProvider();
    expect(ManagementClient).toHaveBeenCalledWith({
      domain: 'test-domain',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      audience: 'test-management-audience',
    });
  });

  it('knows nobody on a server without Auth0', async () => {
    const provider = createProvider({});
    expect(ManagementClient).not.toHaveBeenCalled();
    expect(await provider.getVerifiedUserIdsByEmail('ada@example.com')).toEqual([]);
    expect(await provider.getUserEmailById('auth0|1')).toBeNull();
    expect(await provider.getUserProfileById('auth0|1')).toBeNull();
    await provider.deleteInvitationUser('auth0|1');
    await provider.deleteInvitationUsersByEmail('ada@example.com');
  });

  describe('getVerifiedUserIdsByEmail', () => {
    it('leaves out logins whose address nobody verified', async () => {
      users.listUsersByEmail.mockResolvedValue([
        { user_id: 'google-oauth2|a', email_verified: true },
        { user_id: 'auth0|b', email_verified: false },
        { user_id: 'auth0|c' },
      ]);
      expect(await createProvider().getVerifiedUserIdsByEmail('ada@example.com')).toEqual([
        'google-oauth2|a',
      ]);
    });
  });

  describe('getUserProfileById', () => {
    it('asks once for the same person', async () => {
      const profile = { email: 'ada@example.com', name: 'Ada Lovelace' };
      users.get.mockResolvedValue(profile);
      const provider = createProvider();
      expect(await provider.getUserProfileById('auth0|1')).toEqual(profile);
      expect(await provider.getUserProfileById('auth0|1')).toEqual(profile);
      expect(users.get).toHaveBeenCalledTimes(1);
    });

    it('is null when Auth0 fails, and asks again the next time', async () => {
      users.get.mockRejectedValueOnce(new Error('boom'));
      const provider = createProvider();
      expect(await provider.getUserProfileById('auth0|1')).toBeNull();
      users.get.mockResolvedValue({ email: 'ada@example.com', name: null });
      expect(await provider.getUserProfileById('auth0|1')).toEqual({
        email: 'ada@example.com',
        name: null,
      });
    });
  });

  describe('deleting the users that invitations used to create', () => {
    it('deletes one that nobody ever signed in with', async () => {
      users.get.mockResolvedValue({ ...invited, logins_count: 0 });
      await createProvider().deleteInvitationUser('auth0|invited');
      expect(users.delete).toHaveBeenCalledExactlyOnceWith('auth0|invited');
    });

    it.each([
      ['has been used', { ...invited, logins_count: 3 }],
      ['has signed in once', { ...invited, last_login: '2026-01-01T00:00:00.000Z' }],
      ['is not one of ours', { user_id: 'google-oauth2|1', app_metadata: {}, logins_count: 0 }],
    ])('keeps one that %s', async (_, user) => {
      users.get.mockResolvedValue(user);
      await createProvider().deleteInvitationUser(user.user_id);
      expect(users.delete).not.toHaveBeenCalled();
    });

    it('finds them by address too', async () => {
      users.listUsersByEmail.mockResolvedValue([
        invited,
        { user_id: 'google-oauth2|1', logins_count: 5 },
      ]);
      await createProvider().deleteInvitationUsersByEmail('ada@example.com');
      expect(users.delete).toHaveBeenCalledExactlyOnceWith('auth0|invited');
    });
  });
});
