import { describe, expect, it } from 'vitest';
import {
  filterMembers,
  findMentionQuery,
  insertMention,
  mentionToken,
} from '../discussion-mentions.js';

const DANA = { userId: '0193a1b2-0000-7000-8000-000000000001', name: 'Dana Example' };
const NOAM = { userId: '0193a1b2-0000-7000-8000-000000000002', name: 'Noam Sample' };
const MEMBERS = [DANA, NOAM];

describe('findMentionQuery', () => {
  it('opens on an @ at the start of the text', () => {
    expect(findMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    expect(findMentionQuery('@da', 3)).toEqual({ start: 0, query: 'da' });
  });

  it('opens on an @ after a space or a line break', () => {
    expect(findMentionQuery('Please ask @da', 14)).toEqual({ start: 11, query: 'da' });
    expect(findMentionQuery('First line\n@no', 14)).toEqual({ start: 11, query: 'no' });
  });

  it('does not open inside an email address or any other word', () => {
    expect(findMentionQuery('write to a@b.com', 16)).toBeNull();
    expect(findMentionQuery('a@', 2)).toBeNull();
    expect(findMentionQuery('see(@da', 7)).toBeNull();
  });

  it('follows the caret, not the end of the text', () => {
    expect(findMentionQuery('Ask @da about it', 7)).toEqual({ start: 4, query: 'da' });
    expect(findMentionQuery('Ask @da about it', 3)).toBeNull();
  });

  it('keeps a name with spaces in the query', () => {
    expect(findMentionQuery('@Dana Ex', 8)).toEqual({ start: 0, query: 'Dana Ex' });
  });

  it('does not open when the @ is followed by a space, or by a sentence', () => {
    expect(findMentionQuery('@ later', 7)).toBeNull();
    expect(findMentionQuery(`@${'word '.repeat(10)}`, 51)).toBeNull();
  });

  it('does not open on a finished mention', () => {
    const text = `Thanks ${mentionToken(DANA)}`;
    expect(findMentionQuery(text, text.length)).toBeNull();
    expect(findMentionQuery(`${text} and more`, text.length + 9)).toBeNull();
  });

  it('only looks at the last @ before the caret', () => {
    expect(findMentionQuery('@Dana and @no', 13)).toEqual({ start: 10, query: 'no' });
  });
});

describe('filterMembers', () => {
  it('lists everyone for an empty query', () => {
    expect(filterMembers(MEMBERS, '')).toEqual(MEMBERS);
  });

  it('keeps the names that hold the query, in any case', () => {
    expect(filterMembers(MEMBERS, 'dan')).toEqual([DANA]);
    expect(filterMembers(MEMBERS, 'SAMPLE')).toEqual([NOAM]);
    expect(filterMembers(MEMBERS, 'a')).toEqual(MEMBERS);
  });

  it('lists no one when nothing matches', () => {
    expect(filterMembers(MEMBERS, 'zzz')).toEqual([]);
  });
});

describe('mentionToken', () => {
  it('is the server’s token: the name, then the user id', () => {
    expect(mentionToken(DANA)).toBe(`@[Dana Example](user:${DANA.userId})`);
  });

  it('keeps the characters that end a name out of it', () => {
    expect(mentionToken({ userId: DANA.userId, name: 'Dana [the\n  boss]' })).toBe(
      `@[Dana the boss](user:${DANA.userId})`,
    );
    expect(mentionToken({ userId: DANA.userId, name: '[]' })).toBe(
      `@[Unknown member](user:${DANA.userId})`,
    );
  });
});

describe('insertMention', () => {
  it('replaces the @ and what was typed after it, and adds a space', () => {
    const mention = { start: 4, query: 'da' };
    const result = insertMention('Ask @da', mention, 7, DANA);
    expect(result.text).toBe(`Ask ${mentionToken(DANA)} `);
    expect(result.caret).toBe(result.text.length);
  });

  it('leaves the text after the caret alone, with the caret before it', () => {
    const result = insertMention('Ask @da, please', { start: 4, query: 'da' }, 7, DANA);
    expect(result.text).toBe(`Ask ${mentionToken(DANA)} , please`);
    expect(result.text.slice(result.caret)).toBe(', please');
  });

  it('does not add a space when one follows already', () => {
    const result = insertMention('Ask @da about it', { start: 4, query: 'da' }, 7, NOAM);
    expect(result.text).toBe(`Ask ${mentionToken(NOAM)} about it`);
    expect(result.text.slice(result.caret)).toBe('about it');
  });
});
