import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContextProvider } from '../providers/auth-context.provider.js';
import { BusinessUsersProvider } from '../providers/business-users.provider.js';
import { InvitationDeliveryProvider } from '../providers/invitation-delivery.provider.js';
import { InvitationsProvider } from '../providers/invitations.provider.js';
import { invitationsResolvers } from '../resolvers/invitations.resolver.js';

const INVITATION = {
  id: 'invitation-1',
  email: 'new.user@example.com',
  businessId: 'business-1',
  roleId: 'employee',
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  token: 'secret',
};

const authContext = { getAuthContext: vi.fn() };
const businessUsers = { getMemberIdByEmail: vi.fn(), isRemovedMember: vi.fn() };
const delivery = { deliver: vi.fn() };
const invitations = { getInvitationByEmailLoader: { load: vi.fn() }, insertInvitation: vi.fn() };

const providers = new Map<unknown, unknown>([
  [AuthContextProvider, authContext],
  [BusinessUsersProvider, businessUsers],
  [InvitationDeliveryProvider, delivery],
  [InvitationsProvider, invitations],
]);

const createInvitation = (email: string, roleId = 'employee', inviteRemovedMember?: boolean) =>
  (
    invitationsResolvers.Mutation?.createInvitation as unknown as (
      source: unknown,
      args: { email: string; roleId: string; inviteRemovedMember?: boolean },
      context: { injector: { get(token: unknown): unknown } },
      info: GraphQLResolveInfo,
    ) => Promise<unknown>
  )(
    {},
    { email, roleId, inviteRemovedMember },
    { injector: { get: token => providers.get(token) } },
    {} as GraphQLResolveInfo,
  );

const as = (roleId: string) =>
  authContext.getAuthContext.mockResolvedValue({
    user: { userId: 'user-1', roleId },
    tenant: { businessId: 'business-1', roleId },
  });

beforeEach(() => {
  vi.resetAllMocks();
  as('business_owner');
  businessUsers.getMemberIdByEmail.mockResolvedValue(null);
  businessUsers.isRemovedMember.mockResolvedValue(false);
  delivery.deliver.mockResolvedValue(true);
  invitations.getInvitationByEmailLoader.load.mockResolvedValue([]);
  invitations.insertInvitation.mockResolvedValue(INVITATION);
});

describe('createInvitation', () => {
  it('stores the invitation and then emails it', async () => {
    await expect(createInvitation('  New.User@Example.com ')).resolves.toEqual({
      ...INVITATION,
      emailSent: true,
    });
    expect(invitations.insertInvitation).toHaveBeenCalledExactlyOnceWith({
      email: 'new.user@example.com',
      roleId: 'employee',
      invitedByUserId: 'user-1',
      ownerId: 'business-1',
    });
    expect(delivery.deliver).toHaveBeenCalledExactlyOnceWith(INVITATION);
  });

  it('says so when it could not be emailed, so the owner can pass the link on', async () => {
    delivery.deliver.mockResolvedValue(false);
    await expect(createInvitation('new.user@example.com')).resolves.toMatchObject({
      token: 'secret',
      emailSent: false,
    });
  });

  it('emails nobody when the invitation was not stored', async () => {
    invitations.insertInvitation.mockRejectedValue(new Error('insert failed'));
    await expect(createInvitation('new.user@example.com')).rejects.toThrow('insert failed');
    expect(delivery.deliver).not.toHaveBeenCalled();
  });

  it('refuses someone who has an open invitation', async () => {
    invitations.getInvitationByEmailLoader.load.mockResolvedValue([{ id: 'invitation-0' }]);
    await expect(createInvitation('new.user@example.com')).rejects.toMatchObject({
      extensions: { code: 'INVITATION_ALREADY_PENDING' },
    });
    expect(invitations.insertInvitation).not.toHaveBeenCalled();
  });

  it('refuses someone who already belongs to the business', async () => {
    businessUsers.getMemberIdByEmail.mockResolvedValue('user-2');
    await expect(createInvitation('Member@example.com')).rejects.toMatchObject({
      extensions: { code: 'ALREADY_A_MEMBER' },
    });
    expect(businessUsers.getMemberIdByEmail).toHaveBeenCalledWith('business-1', 'member@example.com');
    expect(invitations.insertInvitation).not.toHaveBeenCalled();
  });

  it('asks first when somebody who was removed still signs in with the address', async () => {
    businessUsers.isRemovedMember.mockResolvedValue(true);
    await expect(createInvitation('Former@example.com')).rejects.toMatchObject({
      message: expect.stringContaining('former@example.com'),
      extensions: { code: 'REMOVED_MEMBER' },
    });
    expect(businessUsers.isRemovedMember).toHaveBeenCalledWith('business-1', 'former@example.com');
    expect(invitations.insertInvitation).not.toHaveBeenCalled();

    await createInvitation('Former@example.com', 'employee', true);
    expect(invitations.insertInvitation).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ email: 'former@example.com' }),
    );
  });

  it('is for owners, and for roles that exist', async () => {
    await expect(createInvitation('new.user@example.com', 'king')).rejects.toMatchObject({
      extensions: { code: 'BAD_USER_INPUT' },
    });
    as('employee');
    await expect(createInvitation('new.user@example.com')).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect(invitations.insertInvitation).not.toHaveBeenCalled();
  });
});
