import { GraphQLError } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  DISCUSSION_CONTENT_MAX_LENGTH,
  discussionPersonOf,
  isAssistantRequest,
  isDiscussionOpen,
  messageContentState,
  validateDiscussionContent,
  validateDiscussionItem,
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
