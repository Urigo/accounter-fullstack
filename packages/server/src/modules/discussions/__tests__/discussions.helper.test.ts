import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import type { AuthContext } from '../../../shared/types/auth.js';
import {
  canChangeDiscussionKind,
  canEditDiscussionMessage,
  decodeDiscussionCursor,
  DISCUSSION_CONTENT_MAX_LENGTH,
  discussionCountScopes,
  discussionPersonOf,
  discussionSearchPattern,
  encodeDiscussionCursor,
  isAssistantRequest,
  isDiscussionOpen,
  messageContentState,
  requireDiscussionStarter,
  requireLiveMessage,
  requireMessageAuthor,
  requireOpenIssue,
  requireResolvedIssue,
  validateDiscussionContent,
  validateDiscussionItem,
  validateDiscussionsPageSize,
  visibleMessageContent,
} from '../helpers/discussions.helper.js';

const ID = '01900000-0000-7000-8000-000000000001';
const OTHER_ID = '01900000-0000-7000-8000-000000000002';

function thrown(fn: () => unknown): GraphQLError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    return error as GraphQLError;
  }
  throw new Error('expected a GraphQLError');
}

describe('validateDiscussionItem: exactly one item', () => {
  it.each([
    ['a charge', { chargeId: ID }, { chargeId: ID, documentId: null, transactionId: null }],
    ['a document', { documentId: ID }, { chargeId: null, documentId: ID, transactionId: null }],
    [
      'a transaction',
      { transactionId: ID, chargeId: null },
      { chargeId: null, documentId: null, transactionId: ID },
    ],
  ])('accepts %s', (_, input, expected) => {
    expect(validateDiscussionItem(input)).toEqual(expected);
  });

  it.each([
    ['no item', {}, 0],
    ['only nulls', { chargeId: null, documentId: null, transactionId: null }, 0],
    ['two items', { chargeId: ID, documentId: OTHER_ID }, 2],
    ['three items', { chargeId: ID, documentId: OTHER_ID, transactionId: ID }, 3],
  ])('refuses %s with BAD_USER_INPUT', (_, input, count) => {
    const error = thrown(() => validateDiscussionItem(input));
    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(error.message).toContain('exactly one item');
    expect(error.message).toContain(`${count} were set`);
  });
});

describe('validateDiscussionContent', () => {
  it('stores the text trimmed, otherwise as written', () => {
    expect(validateDiscussionContent('  Why is VAT 0 here?\n\nSee [the contract](https://x.test)  ')).toBe(
      'Why is VAT 0 here?\n\nSee [the contract](https://x.test)',
    );
  });

  it.each(['', '   ', '\n\t '])('refuses an empty message (%j)', content => {
    expect(thrown(() => validateDiscussionContent(content)).extensions.code).toBe('BAD_USER_INPUT');
  });

  it('counts characters as Postgres does, by code point', () => {
    const atLimit = '😀'.repeat(DISCUSSION_CONTENT_MAX_LENGTH);
    expect(validateDiscussionContent(atLimit)).toBe(atLimit);
    const error = thrown(() => validateDiscussionContent(`${atLimit}x`));
    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(error.message).toContain('10000');
  });
});

describe('isDiscussionOpen', () => {
  it('an issue is open until resolved; a note never is', () => {
    expect(isDiscussionOpen({ kind: 'issue', resolved_at: null })).toBe(true);
    expect(isDiscussionOpen({ kind: 'issue', resolved_at: new Date() })).toBe(false);
    expect(isDiscussionOpen({ kind: 'note', resolved_at: null })).toBe(false);
  });
});

describe('withholding assistant-written text from assistants', () => {
  const byPerson = { content: 'written by a person', removed_at: null, agent_client: null };
  const byAssistant = {
    content: 'written through an assistant',
    removed_at: null,
    agent_client: 'mcp/1.0',
  };
  const removed = { content: null, removed_at: new Date(), agent_client: 'mcp/1.0' };

  it('shows everything to a person', () => {
    expect(messageContentState(byPerson, false)).toBe('SHOWN');
    expect(visibleMessageContent(byPerson, false)).toBe('written by a person');
    expect(messageContentState(byAssistant, false)).toBe('SHOWN');
    expect(visibleMessageContent(byAssistant, false)).toBe('written through an assistant');
  });

  it("withholds an assistant's text from a request through an assistant, and shows people's text", () => {
    expect(messageContentState(byAssistant, true)).toBe('WITHHELD');
    expect(visibleMessageContent(byAssistant, true)).toBeNull();
    expect(messageContentState(byPerson, true)).toBe('SHOWN');
    expect(visibleMessageContent(byPerson, true)).toBe('written by a person');
  });

  it('reports a removed message as removed, to everyone', () => {
    for (const assistant of [false, true]) {
      expect(messageContentState(removed, assistant)).toBe('REMOVED');
      expect(visibleMessageContent(removed, assistant)).toBeNull();
    }
  });

  it('tells a request through an assistant by its X-Agent-Client header', () => {
    const request = (headers: Record<string, string>) => ({
      request: new Request('http://localhost/graphql', { headers }),
    });
    expect(isAssistantRequest(request({ 'X-Agent-Client': 'accounter-mcp/1.0' }))).toBe(true);
    expect(isAssistantRequest(request({}))).toBe(false);
    expect(isAssistantRequest({})).toBe(false);
  });
});

describe('discussionPersonOf: how a person in a discussion is named', () => {
  const stored = { userId: ID, storedName: 'Ada Lovelace' };

  it('names a current member by their name as it is now', () => {
    expect(discussionPersonOf(stored, { name: 'Ada King' })).toEqual({
      userId: ID,
      name: 'Ada King',
      isFormerMember: false,
    });
  });

  it('keeps the stored name for a current member with no known name', () => {
    for (const name of [null, '', '  ']) {
      expect(discussionPersonOf(stored, { name })).toEqual({
        userId: ID,
        name: 'Ada Lovelace',
        isFormerMember: false,
      });
    }
  });

  it('names a former member by the name stored when they wrote, marked as former', () => {
    expect(discussionPersonOf(stored, null)).toEqual({
      userId: ID,
      name: 'Ada Lovelace',
      isFormerMember: true,
    });
  });
});

describe('resolving and reopening: only an issue, and only from the other state', () => {
  const openIssue = { id: ID, kind: 'issue', resolved_at: null };
  const resolvedIssue = { id: ID, kind: 'issue', resolved_at: new Date() };
  const note = { id: ID, kind: 'note', resolved_at: null };

  it('resolves an open issue, and refuses a resolved issue or a note', () => {
    expect(() => requireOpenIssue(openIssue)).not.toThrow();

    const resolved = thrown(() => requireOpenIssue(resolvedIssue));
    expect(resolved.extensions.code).toBe('BAD_USER_INPUT');
    expect(resolved.message).toContain('already resolved');

    const ofNote = thrown(() => requireOpenIssue(note));
    expect(ofNote.extensions.code).toBe('BAD_USER_INPUT');
    expect(ofNote.message).toContain('is a note');
  });

  it('reopens a resolved issue, and refuses an open issue or a note', () => {
    expect(() => requireResolvedIssue(resolvedIssue)).not.toThrow();

    const open = thrown(() => requireResolvedIssue(openIssue));
    expect(open.extensions.code).toBe('BAD_USER_INPUT');
    expect(open.message).toContain('already open');

    const ofNote = thrown(() => requireResolvedIssue(note));
    expect(ofNote.extensions.code).toBe('BAD_USER_INPUT');
    expect(ofNote.message).toContain('is a note');
  });
});

describe('changing the kind: only the member who started the discussion (W5, W6)', () => {
  const discussion = { id: ID, started_by: ID };

  it('lets the starter change it', () => {
    expect(canChangeDiscussionKind(discussion, ID)).toBe(true);
    expect(() => requireDiscussionStarter(discussion, ID)).not.toThrow();
  });

  it('refuses any other member with FORBIDDEN', () => {
    expect(canChangeDiscussionKind(discussion, OTHER_ID)).toBe(false);
    const error = thrown(() => requireDiscussionStarter(discussion, OTHER_ID));
    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(error.message).toContain('Only the member who started');
  });

  it('is never open to a caller with no user', () => {
    expect(canChangeDiscussionKind(discussion, null)).toBe(false);
  });
});

describe('editing and removing a message: only its author (E1, E2, A4)', () => {
  const message = { id: ID, author_id: ID, removed_at: null };

  it('lets the author edit or remove it, also one an assistant wrote for them', () => {
    expect(canEditDiscussionMessage(message, ID)).toBe(true);
    expect(() => requireMessageAuthor(message, ID)).not.toThrow();
    // the author of an assistant's message is the member it wrote for
    const byAssistant = { ...message, agent_client: 'accounter-mcp/1.0' };
    expect(canEditDiscussionMessage(byAssistant, ID)).toBe(true);
  });

  it('refuses any other member with FORBIDDEN', () => {
    expect(canEditDiscussionMessage(message, OTHER_ID)).toBe(false);
    const error = thrown(() => requireMessageAuthor(message, OTHER_ID));
    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(error.message).toContain('Only the member who wrote');
  });

  it('is never open to a caller with no user', () => {
    expect(canEditDiscussionMessage(message, null)).toBe(false);
  });

  it('refuses to edit a removed message', () => {
    expect(() => requireLiveMessage(message)).not.toThrow();
    const error = thrown(() => requireLiveMessage({ ...message, removed_at: new Date() }));
    expect(error.extensions.code).toBe('BAD_USER_INPUT');
    expect(error.message).toContain('was removed');
  });
});

describe('discussionCountScopes: whose discussions the counts cover (V4, M2, B1)', () => {
  const A = '01900000-0000-7000-8000-00000000000a';
  const B = '01900000-0000-7000-8000-00000000000b';
  const C = '01900000-0000-7000-8000-00000000000c';
  const USER_IN_A = '01900000-0000-7000-8000-0000000000a1';
  const USER_IN_B = '01900000-0000-7000-8000-0000000000b1';

  const context = (overrides: Partial<AuthContext> = {}): AuthContext => ({
    authType: 'jwt',
    user: {
      userId: USER_IN_A,
      email: 'member@example.com',
      roleId: 'business_owner',
      permissions: [],
      emailVerified: true,
      permissionsVersion: 0,
    },
    tenant: { businessId: A, roleId: 'business_owner' },
    memberships: [
      { businessId: A, roleId: 'business_owner', userId: USER_IN_A },
      { businessId: B, roleId: 'accountant', userId: USER_IN_B },
      { businessId: C, roleId: 'employee', userId: USER_IN_A },
    ],
    activeReadScope: { businessIds: [A, B, C] },
    ...overrides,
  });

  it("pairs each business read with the caller's own user id in it", () => {
    expect(discussionCountScopes(context())).toEqual([
      { businessId: A, userId: USER_IN_A },
      { businessId: B, userId: USER_IN_B },
    ]);
  });

  it('leaves out businesses outside the read scope, and those the caller is no member of', () => {
    expect(discussionCountScopes(context({ activeReadScope: { businessIds: [B] } }))).toEqual([
      { businessId: B, userId: USER_IN_B },
    ]);
    expect(
      discussionCountScopes(
        context({ memberships: [{ businessId: B, roleId: 'accountant', userId: USER_IN_B }] }),
      ),
    ).toEqual([{ businessId: B, userId: USER_IN_B }]);
  });

  it('leaves out businesses where the caller is neither an owner nor an accountant', () => {
    expect(discussionCountScopes(context()).map(scope => scope.businessId)).not.toContain(C);
  });

  it("falls back to the request's user id when a membership names none", () => {
    expect(
      discussionCountScopes(
        context({
          memberships: [{ businessId: A, roleId: 'accountant' }],
          activeReadScope: { businessIds: [A] },
        }),
      ),
    ).toEqual([{ businessId: A, userId: USER_IN_A }]);
  });

  it('counts mentions of nobody for a caller with no user', () => {
    expect(
      discussionCountScopes(
        context({
          user: { ...context().user!, userId: 'api-key:1' },
          memberships: [{ businessId: A, roleId: 'business_owner' }],
          activeReadScope: { businessIds: [A] },
        }),
      ),
    ).toEqual([{ businessId: A, userId: null }]);
  });
});

describe('discussion list cursors', () => {
  it('names a position, and reads it back', () => {
    for (const position of [0, 1, 49, 10_000]) {
      expect(decodeDiscussionCursor(encodeDiscussionCursor(position))).toBe(position);
    }
  });

  it.each([
    ['text that is no cursor', 'not-a-cursor'],
    ['a negative position', Buffer.from('discussion-position:-1').toString('base64url')],
    ['a position that is no number', Buffer.from('discussion-position:x').toString('base64url')],
    ["a charges list's cursor", Buffer.from('charge-position:3').toString('base64url')],
  ])('refuses %s with BAD_USER_INPUT', (_, cursor) => {
    expect(thrown(() => decodeDiscussionCursor(cursor)).extensions.code).toBe('BAD_USER_INPUT');
  });
});

describe('validateDiscussionsPageSize', () => {
  it('takes 0 to 200', () => {
    expect(validateDiscussionsPageSize(0)).toBe(0);
    expect(validateDiscussionsPageSize(200)).toBe(200);
  });

  it.each([-1, 201, 1.5])('refuses %s with BAD_USER_INPUT', first => {
    expect(thrown(() => validateDiscussionsPageSize(first)).extensions.code).toBe(
      'BAD_USER_INPUT',
    );
  });
});

describe('discussionSearchPattern', () => {
  it('trims the text and escapes the LIKE wildcards, so it matches as written', () => {
    expect(discussionSearchPattern('  receipt  ')).toBe('receipt');
    expect(discussionSearchPattern('50% off_now')).toBe('50\\% off\\_now');
    expect(discussionSearchPattern('c:\\x')).toBe('c:\\\\x');
  });

  it('searches nothing for no text or only whitespace', () => {
    expect(discussionSearchPattern(null)).toBeNull();
    expect(discussionSearchPattern(undefined)).toBeNull();
    expect(discussionSearchPattern('   ')).toBeNull();
  });
});
