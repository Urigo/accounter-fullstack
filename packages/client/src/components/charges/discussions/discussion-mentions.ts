import { t } from '../../../i18n/index.js'; /**
 * Mentioning people while writing (design §4): finding the `@` the writer is typing after, filtering
 * the members by what was typed, and the token that goes into the text. The token is the server's
 * (`mentions.helper.ts`): `@[Name](user:<uuid>)`. The server rewrites the name to the member's
 * current one and refuses anyone who is not a member, so nothing here checks that.
 */

/** A person who can be mentioned: an item of `discussionMembers`. */
export type DiscussionMember = {
  userId: string;
  name: string;
};

/** An `@` the writer is typing after. */
export type MentionQuery = {
  /** Where the `@` is in the text. */
  start: number;
  /** What was typed after it, up to the caret. */
  query: string;
};

/** A name is a few words; a longer run after an `@` is a sentence that merely follows one. */
const MAX_QUERY_LENGTH = 40;

/** Characters a query cannot hold: line breaks, and those that make up a link or a finished token. */
const NOT_IN_QUERY = /[\n\r[\]()@]/;

/**
 * The mention being typed at the caret, or null. It opens on an `@` at the start of a word: at the
 * start of the text or after whitespace, so `a@b.com` never opens it. What follows runs up to the
 * caret and may hold spaces (names do), but not begin with one. A finished token is `@[`, so it
 * never opens it either.
 */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf('@');
  if (start === -1) {
    return null;
  }
  if (start > 0 && !/\s/.test(before.charAt(start - 1))) {
    return null;
  }
  const query = before.slice(start + 1);
  if (query.length > MAX_QUERY_LENGTH || NOT_IN_QUERY.test(query) || /^\s/.test(query)) {
    return null;
  }
  return { start, query };
}

/** The members whose name holds what was typed, in any case, in the order they came. */
export function filterMembers<T extends DiscussionMember>(
  members: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return [...members];
  }
  return members.filter(member => member.name.toLowerCase().includes(needle));
}

/** A name as it goes between the brackets: one line, with none of the characters that end it. */
function tokenName(name: string): string {
  return (
    name
      .replaceAll(/[\n\r[\]]+/g, ' ')
      .replaceAll(/\s+/g, ' ')
      .trim() || t('Unknown member')
  );
}

/** `@[Name](user:<uuid>)` for a member. */
export function mentionToken(member: DiscussionMember): string {
  return `@[${tokenName(member.name)}](user:${member.userId})`;
}

/**
 * Puts the member's token where the writer typed `@` and what followed it, up to the caret, and
 * leaves the text after the caret alone. A space follows the token unless one already does. Returns
 * the new text and where the caret goes: right after that space.
 */
export function insertMention(
  text: string,
  mention: MentionQuery,
  caret: number,
  member: DiscussionMember,
): { text: string; caret: number } {
  const after = text.slice(caret);
  const token = mentionToken(member);
  const spacer = /^\s/.test(after) ? '' : ' ';
  const inserted = `${text.slice(0, mention.start)}${token}${spacer}`;
  return { text: `${inserted}${after}`, caret: inserted.length + (spacer === '' ? 1 : 0) };
}
