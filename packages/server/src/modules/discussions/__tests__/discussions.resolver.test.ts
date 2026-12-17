import { GraphQLError } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { BusinessUsersProvider } from '../../auth/providers/business-users.provider.js';
import { UNKNOWN_MEMBER_NAME } from '../helpers/discussions.helper.js';
import { DiscussionsProvider } from '../providers/discussions.provider.js';
import { discussionsResolvers } from '../resolvers/discussions.resolver.js';

const OWNER = '00000000-0000-0000-0000-0000000005a1';
const OTHER_OWNER = '00000000-0000-0000-0000-0000000005a2';
const USER = '00000000-0000-4000-8000-0000000007b1';
const CHARGE_ID = '01900000-0000-7000-8000-000000000001';
const DISCUSSION_ID = '01900000-0000-7000-8000-000000000002';
/** Another member of OWNER, an accountant, and a user who is in OWNER only as an employee. */
const COLLEAGUE = '00000000-0000-4000-8000-0000000007b2';
const EMPLOYEE = '00000000-0000-4000-8000-0000000007b3';
const STRANGER = '00000000-0000-4000-8000-0000000007b4';

type AnyResolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;
const mutations = discussionsResolvers.Mutation as unknown as Record<string, AnyResolver>;
const messageFields = discussionsResolvers.DiscussionMessage as unknown as Record<
  string,
  AnyResolver
>;
const discussionFields = discussionsResolvers.Discussion as unknown as Record<string, AnyResolver>;

const validInput = {
  item: { chargeId: CHARGE_ID },
  kind: 'ISSUE',
  content: '  Which contract is this for?  ',
};

let provider: {
  startDiscussion: ReturnType<typeof vi.fn>;
  replyToDiscussion: ReturnType<typeof vi.fn>;
  resolveDiscussion: ReturnType<typeof vi.fn>;
  reopenDiscussion: ReturnType<typeof vi.fn>;
  setDiscussionKind: ReturnType<typeof vi.fn>;
  editDiscussionMessage: ReturnType<typeof vi.fn>;
  removeDiscussionMessage: ReturnType<typeof vi.fn>;
};
let displayNames: { load: ReturnType<typeof vi.fn> };
let memberNames: { load: ReturnType<typeof vi.fn>; loadMany: ReturnType<typeof vi.fn> };
let membersByBusiness: { load: ReturnType<typeof vi.fn> };

/**
 * One simulated request. `userId` is what the auth context carries: a uuid, or an API key's id.
 * `agentClient` is the `X-Agent-Client` header, sent when the request comes through an assistant.
 */
function context(userId: string, agentClient?: string) {
  const services = new Map<unknown, unknown>([
    [
      AuthContextProvider,
      {
        getAuthContext: () =>
          Promise.resolve({
            user: { userId },
            tenant: { businessId: OWNER },
            activeReadScope: { businessIds: [OWNER, OTHER_OWNER] },
          }),
      },
    ],
    [DiscussionsProvider, provider],
    [
      BusinessUsersProvider,
      {
        getUserDisplayNamesLoader: displayNames,
        getMemberNamesLoader: memberNames,
        getMembersByBusinessIdLoader: membersByBusiness,
      },
    ],
  ]);
  return {
    injector: { get: (token: unknown) => services.get(token) },
    request: new Request('http://localhost/graphql', {
      headers: agentClient ? { 'X-Agent-Client': agentClient } : {},
    }),
  };
}

async function rejection(promise: unknown): Promise<GraphQLError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    return error as GraphQLError;
  }
  throw new Error('expected the resolver to reject');
}

function discussionRow(fields: Record<string, unknown> = {}) {
  return {
    id: DISCUSSION_ID,
    owner_id: OWNER,
    charge_id: CHARGE_ID,
    document_id: null,
    transaction_id: null,
    kind: 'issue',
    resolved_at: null,
    resolved_by: null,
    resolved_by_name: null,
    started_by: USER,
    removed_item_label: null,
    created_at: new Date('2026-03-01T10:00:00Z'),
    updated_at: new Date('2026-03-01T10:00:00Z'),
    ...fields,
  };
}

function messageRow(agentClient: string | null) {
  return {
    id: '01900000-0000-7000-8000-000000000003',
    owner_id: OWNER,
    discussion_id: DISCUSSION_ID,
    author_id: USER,
    author_name: 'Ada Lovelace',
    agent_client: agentClient,
    content: 'Which contract is this for?',
    mentions: [],
    created_at: new Date('2026-03-01T10:00:00Z'),
    edited_at: null,
    removed_at: null,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  provider = {
    startDiscussion: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    replyToDiscussion: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    resolveDiscussion: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    reopenDiscussion: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    setDiscussionKind: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    editDiscussionMessage: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
    removeDiscussionMessage: vi.fn().mockResolvedValue({ id: DISCUSSION_ID }),
  };
  displayNames = { load: vi.fn().mockResolvedValue('Ada Lovelace') };
  memberNames = {
    load: vi.fn().mockResolvedValue({ name: 'Ada Lovelace' }),
    loadMany: vi.fn((keys: Array<{ userId: string }>) =>
      Promise.resolve(
        keys.map(({ userId }) =>
          userId === COLLEAGUE ? { name: 'Grace Hopper' } : { name: 'Ada Lovelace' },
        ),
      ),
    ),
  };
  membersByBusiness = {
    load: vi.fn().mockResolvedValue([
      { userId: USER, roleId: 'business_owner' },
      { userId: COLLEAGUE, roleId: 'accountant' },
      { userId: EMPLOYEE, roleId: 'employee' },
    ]),
  };
});

describe('startDiscussion', () => {
  it('starts it for the acting member in the business the request writes to', async () => {
    await mutations.startDiscussion({}, { input: validInput }, context(USER), {});

    expect(displayNames.load).toHaveBeenCalledWith({ userId: USER, businessId: OWNER });
    expect(provider.startDiscussion).toHaveBeenCalledWith({
      item: { chargeId: CHARGE_ID, documentId: null, transactionId: null },
      kind: 'issue',
      content: 'Which contract is this for?',
      mentions: [],
      authorId: USER,
      authorName: 'Ada Lovelace',
      agentClient: null,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });

  it('marks a message written through an assistant with its client', async () => {
    await mutations.startDiscussion(
      {},
      { input: validInput },
      context(USER, 'accounter-mcp/1.0'),
      {},
    );

    expect(provider.startDiscussion).toHaveBeenCalledWith(
      expect.objectContaining({ authorId: USER, agentClient: 'accounter-mcp/1.0' }),
    );
  });

  it('stores "Unknown member" for a member with no known name', async () => {
    displayNames.load.mockResolvedValue(null);

    await mutations.startDiscussion({}, { input: validInput }, context(USER), {});

    expect(provider.startDiscussion).toHaveBeenCalledWith(
      expect.objectContaining({ authorName: UNKNOWN_MEMBER_NAME }),
    );
  });

  it('refuses an API key with FORBIDDEN and writes nothing', async () => {
    const error = await rejection(
      mutations.startDiscussion({}, { input: validInput }, context('api-key:abc'), {}),
    );

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(error.message).toContain('API key');
    expect(provider.startDiscussion).not.toHaveBeenCalled();
  });

  it('refuses an input that names no item, or more than one', async () => {
    for (const item of [{}, { chargeId: CHARGE_ID, documentId: CHARGE_ID }]) {
      const error = await rejection(
        mutations.startDiscussion({}, { input: { ...validInput, item } }, context(USER), {}),
      );
      expect(error.extensions.code).toBe('BAD_USER_INPUT');
    }
    expect(provider.startDiscussion).not.toHaveBeenCalled();
  });
});

describe('replyToDiscussion', () => {
  const replyInput = { discussionId: DISCUSSION_ID, content: '  The one signed in March  ' };

  it('replies as the acting member, named in the business the request writes to', async () => {
    await mutations.replyToDiscussion({}, { input: replyInput }, context(USER), {});

    expect(displayNames.load).toHaveBeenCalledWith({ userId: USER, businessId: OWNER });
    expect(provider.replyToDiscussion).toHaveBeenCalledWith({
      discussionId: DISCUSSION_ID,
      content: 'The one signed in March',
      mentions: [],
      authorId: USER,
      authorName: 'Ada Lovelace',
      agentClient: null,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });

  it('marks a reply written through an assistant with its client', async () => {
    await mutations.replyToDiscussion(
      {},
      { input: replyInput },
      context(USER, 'accounter-mcp/1.0'),
      {},
    );

    expect(provider.replyToDiscussion).toHaveBeenCalledWith(
      expect.objectContaining({ authorId: USER, agentClient: 'accounter-mcp/1.0' }),
    );
  });

  it('refuses an API key with FORBIDDEN and writes nothing', async () => {
    const error = await rejection(
      mutations.replyToDiscussion({}, { input: replyInput }, context('api-key:abc'), {}),
    );

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(provider.replyToDiscussion).not.toHaveBeenCalled();
  });

  it('refuses an empty reply', async () => {
    const error = await rejection(
      mutations.replyToDiscussion(
        {},
        { input: { ...replyInput, content: '   ' } },
        context(USER),
        {},
      ),
    );

    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(provider.replyToDiscussion).not.toHaveBeenCalled();
  });
});

describe('DiscussionMessage author', () => {
  it('is named as a current member of the discussion business, or as a former one', async () => {
    const row = messageRow(null);

    await expect(messageFields.author(row, {}, context(USER), {})).resolves.toEqual({
      userId: USER,
      name: 'Ada Lovelace',
      isFormerMember: false,
    });
    expect(memberNames.load).toHaveBeenCalledWith({ userId: USER, businessId: OWNER });

    memberNames.load.mockResolvedValue(null);
    await expect(
      messageFields.author({ ...row, author_name: 'Grace Hopper' }, {}, context(USER), {}),
    ).resolves.toEqual({ userId: USER, name: 'Grace Hopper', isFormerMember: true });
  });
});

describe('DiscussionMessage text', () => {
  it('is shown to a person, whoever wrote it', () => {
    for (const row of [messageRow(null), messageRow('accounter-mcp/1.0')]) {
      expect(messageFields.content(row, {}, context(USER), {})).toBe('Which contract is this for?');
      expect(messageFields.contentState(row, {}, context(USER), {})).toBe('SHOWN');
    }
  });

  it('is withheld from a request through an assistant when an assistant wrote it', async () => {
    const viaAssistant = context(USER, 'accounter-mcp/1.0');

    const byAssistant = messageRow('other-assistant/2.0');
    expect(messageFields.content(byAssistant, {}, viaAssistant, {})).toBeNull();
    expect(messageFields.contentState(byAssistant, {}, viaAssistant, {})).toBe('WITHHELD');
    // the assistant still sees that the message exists, and for whom it was written
    expect(messageFields.byAssistant(byAssistant, {}, viaAssistant, {})).toBe(true);
    await expect(messageFields.author(byAssistant, {}, viaAssistant, {})).resolves.toEqual({
      userId: USER,
      name: 'Ada Lovelace',
      isFormerMember: false,
    });

    const byPerson = messageRow(null);
    expect(messageFields.content(byPerson, {}, viaAssistant, {})).toBe(
      'Which contract is this for?',
    );
    expect(messageFields.byAssistant(byPerson, {}, viaAssistant, {})).toBe(false);
  });
});

describe('resolveDiscussion', () => {
  it('resolves it as the acting member, named in the business the request writes to', async () => {
    await mutations.resolveDiscussion({}, { discussionId: DISCUSSION_ID }, context(USER), {});

    expect(displayNames.load).toHaveBeenCalledWith({ userId: USER, businessId: OWNER });
    expect(provider.resolveDiscussion).toHaveBeenCalledWith({
      discussionId: DISCUSSION_ID,
      resolverId: USER,
      resolverName: 'Ada Lovelace',
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });

  it('stores "Unknown member" for a resolver with no known name', async () => {
    displayNames.load.mockResolvedValue(null);

    await mutations.resolveDiscussion({}, { discussionId: DISCUSSION_ID }, context(USER), {});

    expect(provider.resolveDiscussion).toHaveBeenCalledWith(
      expect.objectContaining({ resolverName: UNKNOWN_MEMBER_NAME }),
    );
  });
});

describe('reopenDiscussion', () => {
  it('reopens it in the business the request writes to', async () => {
    await mutations.reopenDiscussion({}, { discussionId: DISCUSSION_ID }, context(USER), {});

    expect(provider.reopenDiscussion).toHaveBeenCalledWith({
      discussionId: DISCUSSION_ID,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });
});

describe('setDiscussionKind', () => {
  it('changes it on behalf of the acting member, who the provider checks is the starter', async () => {
    await mutations.setDiscussionKind(
      {},
      { discussionId: DISCUSSION_ID, kind: 'NOTE' },
      context(USER),
      {},
    );

    expect(provider.setDiscussionKind).toHaveBeenCalledWith({
      discussionId: DISCUSSION_ID,
      kind: 'note',
      actorId: USER,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });
});

describe('resolve, reopen and change kind refuse an API key', () => {
  it.each([
    ['resolveDiscussion', { discussionId: DISCUSSION_ID }],
    ['reopenDiscussion', { discussionId: DISCUSSION_ID }],
    ['setDiscussionKind', { discussionId: DISCUSSION_ID, kind: 'ISSUE' }],
  ] as const)('%s: FORBIDDEN, and nothing is written', async (name, args) => {
    const error = await rejection(mutations[name]!({}, args, context('api-key:abc'), {}));

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(provider[name]).not.toHaveBeenCalled();
  });
});

describe('Discussion.canChangeKind: only the member who started it (W5, W6)', () => {
  const OTHER_USER = '00000000-0000-4000-8000-0000000007b2';

  it('is true for the starter and false for any other member', async () => {
    await expect(discussionFields.canChangeKind(discussionRow(), {}, context(USER), {})).resolves.toBe(
      true,
    );
    await expect(
      discussionFields.canChangeKind(discussionRow(), {}, context(OTHER_USER), {}),
    ).resolves.toBe(false);
  });

  it('is false for an API key, and for a request through an assistant, which may not change it', async () => {
    await expect(
      discussionFields.canChangeKind(discussionRow(), {}, context('api-key:abc'), {}),
    ).resolves.toBe(false);
    await expect(
      discussionFields.canChangeKind(discussionRow(), {}, context(USER, 'accounter-mcp/1.0'), {}),
    ).resolves.toBe(false);
  });
});

describe('Discussion.resolvedBy and resolvedAt', () => {
  const resolvedAt = new Date('2026-03-02T09:00:00Z');

  it('are null while the issue is open', async () => {
    const row = discussionRow();
    expect(discussionFields.resolvedAt(row, {}, context(USER), {})).toBeNull();
    await expect(discussionFields.resolvedBy(row, {}, context(USER), {})).resolves.toBeNull();
  });

  it('name the resolver as a current member, or under the stored name once they left', async () => {
    const row = discussionRow({
      resolved_at: resolvedAt,
      resolved_by: USER,
      resolved_by_name: 'Grace Hopper',
    });
    expect(discussionFields.resolvedAt(row, {}, context(USER), {})).toBe(resolvedAt);

    await expect(discussionFields.resolvedBy(row, {}, context(USER), {})).resolves.toEqual({
      userId: USER,
      name: 'Ada Lovelace',
      isFormerMember: false,
    });
    expect(memberNames.load).toHaveBeenCalledWith({ userId: USER, businessId: OWNER });

    memberNames.load.mockResolvedValue(null);
    await expect(discussionFields.resolvedBy(row, {}, context(USER), {})).resolves.toEqual({
      userId: USER,
      name: 'Grace Hopper',
      isFormerMember: true,
    });
  });
});

const MESSAGE_ID = '01900000-0000-7000-8000-000000000003';

describe('editDiscussionMessage', () => {
  it('edits it on behalf of the acting member, who the provider checks is the author', async () => {
    await mutations.editDiscussionMessage(
      {},
      { messageId: MESSAGE_ID, content: '  The contract signed in April  ' },
      context(USER),
      {},
    );

    expect(provider.editDiscussionMessage).toHaveBeenCalledWith({
      messageId: MESSAGE_ID,
      content: 'The contract signed in April',
      mentions: [],
      actorId: USER,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });

  it('refuses empty text', async () => {
    const error = await rejection(
      mutations.editDiscussionMessage(
        {},
        { messageId: MESSAGE_ID, content: '  ' },
        context(USER),
        {},
      ),
    );

    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(provider.editDiscussionMessage).not.toHaveBeenCalled();
  });
});

describe('removeDiscussionMessage', () => {
  it('removes it on behalf of the acting member, who the provider checks is the author', async () => {
    await mutations.removeDiscussionMessage({}, { messageId: MESSAGE_ID }, context(USER), {});

    expect(provider.removeDiscussionMessage).toHaveBeenCalledWith({
      messageId: MESSAGE_ID,
      actorId: USER,
      writeTargetId: OWNER,
      readScope: [OWNER, OTHER_OWNER],
    });
  });
});

describe('edit and remove refuse an API key', () => {
  it.each([
    ['editDiscussionMessage', { messageId: MESSAGE_ID, content: 'New text' }],
    ['removeDiscussionMessage', { messageId: MESSAGE_ID }],
  ] as const)('%s: FORBIDDEN, and nothing is written', async (name, args) => {
    const error = await rejection(mutations[name]!({}, args, context('api-key:abc'), {}));

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(provider[name]).not.toHaveBeenCalled();
  });
});

describe('DiscussionMessage.isMine: only its author (E1, E2, A4)', () => {
  const OTHER_USER = '00000000-0000-4000-8000-0000000007b2';

  it('is true for the author and false for any other member', async () => {
    await expect(messageFields.isMine(messageRow(null), {}, context(USER), {})).resolves.toBe(true);
    await expect(
      messageFields.isMine(messageRow(null), {}, context(OTHER_USER), {}),
    ).resolves.toBe(false);
  });

  it("is true for the member an assistant wrote the message for, who edits it as their own (A4)", async () => {
    const byAssistant = messageRow('accounter-mcp/1.0');
    await expect(messageFields.isMine(byAssistant, {}, context(USER), {})).resolves.toBe(true);
    expect(messageFields.byAssistant(byAssistant, {}, context(USER), {})).toBe(true);
  });

  it('is false for an API key, and for a request through an assistant, which may not edit or remove', async () => {
    await expect(
      messageFields.isMine(messageRow(null), {}, context('api-key:abc'), {}),
    ).resolves.toBe(false);
    await expect(
      messageFields.isMine(messageRow(null), {}, context(USER, 'accounter-mcp/1.0'), {}),
    ).resolves.toBe(false);
  });
});

describe('DiscussionMessage.editedAt and removedAt', () => {
  it('are null until the message is edited or removed, then say when', () => {
    const row = messageRow(null);
    expect(messageFields.editedAt(row, {}, context(USER), {})).toBeNull();
    expect(messageFields.removedAt(row, {}, context(USER), {})).toBeNull();

    const editedAt = new Date('2026-03-02T09:00:00Z');
    const removedAt = new Date('2026-03-03T09:00:00Z');
    const removed = { ...row, content: null, edited_at: editedAt, removed_at: removedAt };
    expect(messageFields.editedAt(removed, {}, context(USER), {})).toBe(editedAt);
    expect(messageFields.removedAt(removed, {}, context(USER), {})).toBe(removedAt);
    expect(messageFields.contentState(removed, {}, context(USER), {})).toBe('REMOVED');
  });
});

describe('mentions on start, reply and edit (C4)', () => {
  const mentioning = `Can @[Grace](user:${COLLEAGUE.toUpperCase()}) check this? cc @[me](user:${USER}), @[G](user:${COLLEAGUE})`;
  const stored = `Can @[Grace Hopper](user:${COLLEAGUE}) check this? cc @[Ada Lovelace](user:${USER}), @[Grace Hopper](user:${COLLEAGUE})`;

  it('stores each mentioned member once, under their current name, in the business written to', async () => {
    await mutations.startDiscussion(
      {},
      { input: { ...validInput, content: mentioning } },
      context(USER),
      {},
    );
    await mutations.replyToDiscussion(
      {},
      { input: { discussionId: DISCUSSION_ID, content: mentioning } },
      context(USER),
      {},
    );
    await mutations.editDiscussionMessage(
      {},
      { messageId: '01900000-0000-7000-8000-000000000003', content: mentioning },
      context(USER),
      {},
    );

    expect(membersByBusiness.load).toHaveBeenCalledWith(OWNER);
    for (const write of [
      provider.startDiscussion,
      provider.replyToDiscussion,
      provider.editDiscussionMessage,
    ]) {
      expect(write).toHaveBeenCalledWith(
        expect.objectContaining({ content: stored, mentions: [COLLEAGUE, USER] }),
      );
    }
  });

  it('looks nobody up for a message with no mention', async () => {
    await mutations.startDiscussion({}, { input: validInput }, context(USER), {});
    expect(membersByBusiness.load).not.toHaveBeenCalled();
    expect(memberNames.loadMany).not.toHaveBeenCalled();
  });

  it('refuses anyone who is not an owner or accountant of the business, naming them, and writes nothing', async () => {
    const content = `@[Grace](user:${COLLEAGUE}) @[Eve](user:${EMPLOYEE}) @[Mallory](user:${STRANGER}) @[Eve again](user:${EMPLOYEE})`;
    const refusals = [
      await rejection(
        mutations.startDiscussion({}, { input: { ...validInput, content } }, context(USER), {}),
      ),
      await rejection(
        mutations.replyToDiscussion(
          {},
          { input: { discussionId: DISCUSSION_ID, content } },
          context(USER),
          {},
        ),
      ),
      await rejection(
        mutations.editDiscussionMessage(
          {},
          { messageId: '01900000-0000-7000-8000-000000000003', content },
          context(USER),
          {},
        ),
      ),
    ];
    for (const error of refusals) {
      expect(error.extensions.code).toBe('BAD_USER_INPUT');
      expect(error.message).toContain(`@Eve (user ${EMPLOYEE}), @Mallory (user ${STRANGER})`);
      expect(error.message).not.toContain('Grace');
    }
    expect(provider.startDiscussion).not.toHaveBeenCalled();
    expect(provider.replyToDiscussion).not.toHaveBeenCalled();
    expect(provider.editDiscussionMessage).not.toHaveBeenCalled();
  });

  it('applies the 10,000-character limit to the text with the names written in', async () => {
    const token = `@[G](user:${COLLEAGUE})`;
    // fits as written, and not once "G" becomes "Grace Hopper"
    const content = 'x'.repeat(10_000 - token.length - 1) + ' ' + token;
    const error = await rejection(
      mutations.startDiscussion({}, { input: { ...validInput, content } }, context(USER), {}),
    );
    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(error.message).toContain('10011 characters');
    expect(provider.startDiscussion).not.toHaveBeenCalled();
  });
});
