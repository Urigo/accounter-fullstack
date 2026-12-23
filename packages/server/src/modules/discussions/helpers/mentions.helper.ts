import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { DiscussionPerson } from '../../../__generated__/types.js';
import { BusinessUsersProvider } from '../../auth/providers/business-users.provider.js';
import {
  DISCUSSION_CONTENT_MAX_LENGTH,
  DISCUSSION_MEMBER_ROLES,
  UNKNOWN_MEMBER_NAME,
  validateDiscussionContent,
} from './discussions.helper.js';

/**
 * A mention in a discussion message (design §4): `@[Name](user:<uuid>)`. The name is shown, the
 * user id is the anchor. A name is one line with no square brackets; the id is a full uuid. Text
 * that only looks like a token (a missing `@` or `user:`, a space inside it, a short id) is text.
 */
const MENTION_TOKEN =
  /@\[([^\n\r[\]]+)\]\(user:([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\)/gi;

/** One mention token in a text: its name and user id as written, and where it is. */
export type MentionToken = {
  name: string;
  /** In lower case, as Postgres returns uuids. */
  userId: string;
  /** Where the token starts in the text (UTF-16 index, as `String.prototype.slice` takes it). */
  start: number;
  /** Where it ends: the index after its closing parenthesis. */
  end: number;
};

/** The mention tokens of a text, in the order they appear. */
export function parseMentionTokens(text: string): MentionToken[] {
  const tokens: MentionToken[] = [];
  for (const match of text.matchAll(MENTION_TOKEN)) {
    const [whole, name, userId] = match;
    if (!name!.trim()) {
      continue;
    }
    tokens.push({
      name: name!,
      userId: userId!.toLowerCase(),
      start: match.index,
      end: match.index + whole.length,
    });
  }
  return tokens;
}

/** The users a text mentions, each once, in the order first mentioned. */
export function mentionedUserIds(text: string): string[] {
  return [...new Set(parseMentionTokens(text).map(token => token.userId))];
}

/**
 * The token that mentions a user under a name. Square brackets and line breaks would end the
 * token early, so they become spaces; a name left empty is "Unknown member".
 */
export function mentionToken(name: string, userId: string): string {
  const safeName = name
    .replaceAll(/[\n\r[\]]+/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
  return `@[${safeName || UNKNOWN_MEMBER_NAME}](user:${userId.toLowerCase()})`;
}

/** The text with the name inside each token replaced by `nameOf(userId)`. Nothing else changes. */
export function rewriteMentionNames(text: string, nameOf: (userId: string) => string): string {
  let rewritten = '';
  let from = 0;
  for (const token of parseMentionTokens(text)) {
    rewritten += text.slice(from, token.start) + mentionToken(nameOf(token.userId), token.userId);
    from = token.end;
  }
  return rewritten + text.slice(from);
}

/**
 * The current members of a business who can take part in its discussions (spec §3: its owners
 * and accountants), named as they are now, in order of name. Former members are gone from
 * `business_users`, so they are never among them (spec §8 item 5).
 */
export async function discussionMembersOf(
  injector: Injector,
  businessId: string,
): Promise<DiscussionPerson[]> {
  const businessUsers = injector.get(BusinessUsersProvider);
  const memberships = await businessUsers.getMembersByBusinessIdLoader.load(businessId);
  const userIds = [
    ...new Set(
      memberships
        .filter(({ roleId }) => DISCUSSION_MEMBER_ROLES.includes(roleId))
        .map(({ userId }) => userId),
    ),
  ];
  const names = await businessUsers.getMemberNamesLoader.loadMany(
    userIds.map(userId => ({ userId, businessId })),
  );
  return userIds
    .map((userId, index) => {
      const member = names[index];
      const name = member instanceof Error ? null : member?.name?.trim();
      return { userId, name: name || UNKNOWN_MEMBER_NAME, isFormerMember: false };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
}

/** A message's text as it is stored, and the users it mentions. */
export type MessageWithMentions = { content: string; mentions: string[] };

/**
 * Checks and completes the mentions of a message about to be written in a business (spec C4,
 * design §4): every mentioned user must be a current owner or accountant of that business, or
 * the write is refused with a `BAD_USER_INPUT` error that names who is not. Each token's name is
 * rewritten to the member's name as it is now, and the 10,000-character limit applies to the text
 * after that. `content` is already trimmed and checked (`validateDiscussionContent`).
 */
export async function resolveMessageMentions(
  injector: Injector,
  content: string,
  businessId: string,
): Promise<MessageWithMentions> {
  const tokens = parseMentionTokens(content);
  if (tokens.length === 0) {
    return { content, mentions: [] };
  }

  const members = new Map(
    (await discussionMembersOf(injector, businessId)).map(member => [member.userId, member.name]),
  );
  const strangers = new Map<string, string>();
  for (const { userId, name } of tokens) {
    if (!members.has(userId) && !strangers.has(userId)) {
      strangers.set(userId, name.trim());
    }
  }
  if (strangers.size > 0) {
    const named = [...strangers].map(([userId, name]) => `@${name} (user ${userId})`).join(', ');
    throw new GraphQLError(
      `Only current owners and accountants of this business can be mentioned, and ${strangers.size === 1 ? 'this person is' : 'these people are'} not: ${named}. Pick members from discussionMembers`,
      { extensions: { code: 'BAD_USER_INPUT', field: 'content' } },
    );
  }

  const rewritten = rewriteMentionNames(content, userId => members.get(userId)!);
  const { length } = Array.from(rewritten);
  if (length > DISCUSSION_CONTENT_MAX_LENGTH) {
    throw new GraphQLError(
      `With the mentioned members' names written in full, the message is ${length} characters long. The limit is ${DISCUSSION_CONTENT_MAX_LENGTH}`,
      { extensions: { code: 'BAD_USER_INPUT', field: 'content' } },
    );
  }
  return {
    content: validateDiscussionContent(rewritten),
    mentions: mentionedUserIds(content),
  };
}
