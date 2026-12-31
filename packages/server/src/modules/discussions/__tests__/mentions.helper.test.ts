import { describe, expect, it } from 'vitest';
import {
  mentionedUserIds,
  mentionToken,
  parseMentionTokens,
  rewriteMentionNames,
} from '../helpers/mentions.helper.js';

const DANA = '01900000-0000-7000-8000-0000000000d1';
const NOAM = '01900000-0000-7000-8000-0000000000d2';
const RONI = '01900000-0000-7000-8000-0000000000d3';

describe('parseMentionTokens: @[Name](user:<uuid>) (design §4)', () => {
  it('finds a token, with its name, its user id and where it is in the text', () => {
    const text = `Can you check this, @[Dana](user:${DANA})?`;
    const [token, ...others] = parseMentionTokens(text);
    expect(others).toEqual([]);
    expect(token).toEqual({
      name: 'Dana',
      userId: DANA,
      start: text.indexOf('@'),
      end: text.indexOf('?'),
    });
  });

  it('accepts a token anywhere: at the start, at the end, inside a word or a line of its own', () => {
    for (const text of [
      `@[Dana](user:${DANA}) see below`,
      `see above @[Dana](user:${DANA})`,
      `cc:@[Dana](user:${DANA}),thanks`,
      `First line\n@[Dana](user:${DANA})\nlast line`,
    ]) {
      expect(parseMentionTokens(text).map(token => token.userId)).toEqual([DANA]);
    }
  });

  it('keeps names with spaces, punctuation and other scripts, and the user id in lower case', () => {
    const text = `@[Dana Levi-Cohen (CPA)](user:${DANA.toUpperCase()}) and @[דנה](user:${NOAM})`;
    expect(parseMentionTokens(text).map(({ name, userId }) => ({ name, userId }))).toEqual([
      { name: 'Dana Levi-Cohen (CPA)', userId: DANA },
      { name: 'דנה', userId: NOAM },
    ]);
  });

  it('leaves text that only looks like a token as text', () => {
    for (const text of [
      'An email: dana@example.com',
      '@Dana, without brackets',
      `[Dana](user:${DANA}) without the @`,
      `@[Dana](${DANA}) without user:`,
      `@[Dana](users:${DANA})`,
      `@[Dana](user: ${DANA})`,
      `@ [Dana](user:${DANA})`,
      `@[Dana] (user:${DANA})`,
      `@[](user:${DANA}) with no name`,
      `@[   ](user:${DANA}) with a blank name`,
      `@[Da\nna](user:${DANA}) with a line break in the name`,
      `@[Da[na](user:${DANA}) with a bracket in the name`,
      `@[Dana](user:${DANA.slice(0, -1)}) with a short id`,
      `@[Dana](user:${DANA}0) with a long id`,
      `@[Dana](user:${DANA.replaceAll('-', '')}) with no dashes`,
      `@[Dana](user:not-a-uuid)`,
      `@[Dana](user:${DANA}`,
      `@[Dana](https://example.com) is a link, not a mention`,
    ]) {
      expect(parseMentionTokens(text), text).toEqual([]);
    }
  });

  it('finds every token in a long text with many of them', () => {
    const ids = Array.from(
      { length: 50 },
      (_, i) => `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`,
    );
    const text = ids.map((id, i) => `line ${i}: @[Member ${i}](user:${id})`).join('\n');
    const tokens = parseMentionTokens(text);
    expect(tokens.map(token => token.userId)).toEqual(ids);
    expect(tokens.map(token => token.name)).toEqual(ids.map((_, i) => `Member ${i}`));
    for (const token of tokens) {
      expect(text.slice(token.start, token.end)).toBe(mentionToken(token.name, token.userId));
    }
  });
});

describe('mentionedUserIds', () => {
  it('is each mentioned user once, in the order first mentioned', () => {
    const text = [
      `@[Noam](user:${NOAM}) and @[Dana](user:${DANA})`,
      `again @[Noam again](user:${NOAM.toUpperCase()}) and @[Roni](user:${RONI})`,
      `and @[Dana](user:${DANA})`,
    ].join('\n');
    expect(mentionedUserIds(text)).toEqual([NOAM, DANA, RONI]);
  });

  it('is empty for text with no token', () => {
    expect(mentionedUserIds('Nobody is mentioned here, not even dana@example.com')).toEqual([]);
  });
});

describe('mentionToken', () => {
  it('writes the token the parser reads', () => {
    expect(mentionToken('Dana', DANA)).toBe(`@[Dana](user:${DANA})`);
  });

  it('keeps a name that would break the token from breaking it', () => {
    for (const [name, written] of [
      ['Dana [CPA]', 'Dana CPA'],
      ['Dana\nLevi', 'Dana Levi'],
      ['  Dana   Levi  ', 'Dana Levi'],
      ['[]', 'Unknown member'],
      ['', 'Unknown member'],
    ] as const) {
      const token = mentionToken(name, DANA);
      expect(token).toBe(`@[${written}](user:${DANA})`);
      expect(parseMentionTokens(token)).toEqual([
        { name: written, userId: DANA, start: 0, end: token.length },
      ]);
    }
  });
});

describe('rewriteMentionNames', () => {
  it("writes each member's name into their tokens, and leaves the rest of the text as it was", () => {
    const text = `@[dana](user:${DANA}), ask @[N.](user:${NOAM.toUpperCase()}) — and @[D](user:${DANA}) too. @Dana stays`;
    const names = new Map([
      [DANA, 'Dana Levi'],
      [NOAM, 'Noam Cohen'],
    ]);
    expect(rewriteMentionNames(text, userId => names.get(userId)!)).toBe(
      `@[Dana Levi](user:${DANA}), ask @[Noam Cohen](user:${NOAM}) — and @[Dana Levi](user:${DANA}) too. @Dana stays`,
    );
  });

  it('returns text with no token unchanged', () => {
    const text = 'Plain text with a [link](https://example.com)';
    expect(rewriteMentionNames(text, () => 'unused')).toBe(text);
  });
});
