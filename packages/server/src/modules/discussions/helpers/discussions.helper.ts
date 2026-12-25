import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  DiscussionContentState,
  DiscussionItemInput,
  DiscussionKind,
  DiscussionPerson,
} from '../../../__generated__/types.js';
import { UUID_REGEX } from '../../../shared/constants.js';
import { resolveWriteTargetBusinessId } from '../../../shared/helpers/auth-scope.js';
import { roleForReading } from '../../../shared/helpers/read-only-role.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import { agentClientOfContext } from '../../agent/helpers/agent-feedback.helper.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  BusinessUsersProvider,
  type BusinessMemberName,
} from '../../auth/providers/business-users.provider.js';
import { escapeLikePattern } from '../../charges/providers/charges.provider.js';

/** Stored as the author's name when the member has none: no Auth0 profile and no invitation. */
export const UNKNOWN_MEMBER_NAME = 'Unknown member';

/**
 * Longest message, in characters (code points) after trimming. The CHECK constraint of
 * `discussion_messages` (`2026-12-20T10-01-00.discussion-tables`) repeats it.
 */
export const DISCUSSION_CONTENT_MAX_LENGTH = 10_000;

/**
 * The roles that make someone a member of a business's discussions (spec §3): who may read and
 * write them, and who may be mentioned. The `@requiresAnyRole` directives of the module's typeDefs
 * repeat this list as a literal.
 */
export const DISCUSSION_MEMBER_ROLES: readonly string[] = ['business_owner', 'accountant'];

/** The `kind` column's values. */
export type DiscussionKindDb = 'note' | 'issue';

/** The one item a discussion is on: exactly one id is set, the other two are null. */
export type DiscussionItem = {
  chargeId: string | null;
  documentId: string | null;
  transactionId: string | null;
};

/** What a message's text looks like to the request reading it. */
export type DiscussionMessageContentRow = {
  content: string | null;
  removed_at: Date | null;
  agent_client: string | null;
};

function badInput(field: string, message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT', field } });
}

/** Exactly one of the item's three ids, or a `BAD_USER_INPUT` error that says which to send. */
export function validateDiscussionItem(item: DiscussionItemInput): DiscussionItem {
  const validated: DiscussionItem = {
    chargeId: item.chargeId ?? null,
    documentId: item.documentId ?? null,
    transactionId: item.transactionId ?? null,
  };
  const count = Object.values(validated).filter(id => id !== null).length;
  if (count !== 1) {
    throw badInput(
      'item',
      `A discussion is on exactly one item: set one of item.chargeId, item.documentId or item.transactionId (${count} were set)`,
    );
  }
  return validated;
}

/**
 * The message text as it is stored: trimmed, 1 to 10,000 characters. A violation is a
 * `BAD_USER_INPUT` error that names the limit, so the text can be fixed and sent again.
 */
export function validateDiscussionContent(content: string): string {
  const text = content.trim();
  if (!text) {
    throw badInput('content', 'The message is empty. Write what the discussion is about');
  }
  // Characters as Postgres counts them for the CHECK: code points, not UTF-16 code units.
  const { length } = Array.from(text);
  if (length > DISCUSSION_CONTENT_MAX_LENGTH) {
    throw badInput(
      'content',
      `The message is ${length} characters long. The limit is ${DISCUSSION_CONTENT_MAX_LENGTH}`,
    );
  }
  return text;
}

export function discussionKindToDb(kind: DiscussionKind): DiscussionKindDb {
  return kind === 'ISSUE' ? 'issue' : 'note';
}

export function discussionKindFromDb(kind: string): DiscussionKind {
  return kind === 'issue' ? 'ISSUE' : 'NOTE';
}

/** An issue nobody has resolved yet. A note is never open. */
export function isDiscussionOpen(row: { kind: string; resolved_at: Date | null }): boolean {
  return row.kind === 'issue' && row.resolved_at === null;
}

/** What deciding whether a discussion may be resolved, reopened or re-kinded needs. */
export type DiscussionStateRow = { id: string; kind: string; resolved_at: Date | null };

/**
 * Only an open issue can be resolved (spec R1): a note is never open, and a resolved issue
 * stays resolved until it is reopened. A `BAD_USER_INPUT` error that says which it is.
 */
export function requireOpenIssue(discussion: DiscussionStateRow): void {
  if (discussion.kind !== 'issue') {
    throw badInput(
      'discussionId',
      `Discussion ID="${discussion.id}" is a note, which is never open or resolved. Only an issue can be resolved`,
    );
  }
  if (discussion.resolved_at !== null) {
    throw badInput(
      'discussionId',
      `Discussion ID="${discussion.id}" is already resolved. Reopen it first to resolve it again`,
    );
  }
}

/**
 * Only a resolved issue can be reopened (spec R2). A `BAD_USER_INPUT` error that says why not.
 */
export function requireResolvedIssue(discussion: DiscussionStateRow): void {
  if (discussion.kind !== 'issue') {
    throw badInput(
      'discussionId',
      `Discussion ID="${discussion.id}" is a note, which is never open or resolved. Only a resolved issue can be reopened`,
    );
  }
  if (discussion.resolved_at === null) {
    throw badInput('discussionId', `Discussion ID="${discussion.id}" is already open`);
  }
}

/**
 * Whether a user may change a discussion's kind: only the member who started it (spec W5, W6).
 * A caller with no user (an API key) never may.
 */
export function canChangeDiscussionKind(
  discussion: { started_by: string },
  userId: string | null,
): boolean {
  return userId !== null && discussion.started_by === userId;
}

/** `canChangeDiscussionKind`, or a `FORBIDDEN` error for anyone but the starter. */
export function requireDiscussionStarter(
  discussion: { id: string; started_by: string },
  userId: string | null,
): void {
  if (!canChangeDiscussionKind(discussion, userId)) {
    throw new GraphQLError(
      `Only the member who started discussion ID="${discussion.id}" can change whether it is a note or an issue`,
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
}

/** What deciding whether a message may be edited or removed needs. */
export type DiscussionMessageStateRow = { id: string; author_id: string; removed_at: Date | null };

/**
 * Whether a user may edit or remove a message: only its author (spec E1, E2). A message an
 * assistant wrote was written for its member, who is its author, so it counts as theirs (A4). A
 * caller with no user (an API key) never may.
 */
export function canEditDiscussionMessage(
  message: Pick<DiscussionMessageStateRow, 'author_id'>,
  userId: string | null,
): boolean {
  return userId !== null && message.author_id === userId;
}

/** `canEditDiscussionMessage`, or a `FORBIDDEN` error for anyone but the author. */
export function requireMessageAuthor(
  message: Pick<DiscussionMessageStateRow, 'id' | 'author_id'>,
  userId: string | null,
): void {
  if (!canEditDiscussionMessage(message, userId)) {
    throw new GraphQLError(
      `Only the member who wrote message ID="${message.id}" can edit or remove it`,
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
}

/** A removed message has no text left to edit: a `BAD_USER_INPUT` error that says so. */
export function requireLiveMessage(message: DiscussionMessageStateRow): void {
  if (message.removed_at !== null) {
    throw badInput(
      'messageId',
      `Message ID="${message.id}" was removed, and its text is gone. A removed message cannot be edited`,
    );
  }
}

/**
 * Whether the request comes through an assistant: it carries the `X-Agent-Client` header that
 * the MCP server sends. `context` is the resolver's context, which carries Yoga's `request`.
 */
export function isAssistantRequest(context: unknown): boolean {
  return agentClientOfContext(context) !== null;
}

/**
 * Whether a message's text is shown to the request reading it (design §7, spec A1):
 * - `REMOVED` once its author removed it: the text is gone from the database;
 * - `WITHHELD` when an assistant wrote it and an assistant is reading it. Text another agent wrote
 *   would reach this one as if it were instructions;
 * - `SHOWN` otherwise. People see every message.
 */
export function messageContentState(
  message: DiscussionMessageContentRow,
  assistantRequest: boolean,
): DiscussionContentState {
  if (message.removed_at !== null || message.content === null) {
    return 'REMOVED';
  }
  if (assistantRequest && message.agent_client !== null) {
    return 'WITHHELD';
  }
  return 'SHOWN';
}

/** The text the request may read: null unless its state is `SHOWN`. */
export function visibleMessageContent(
  message: DiscussionMessageContentRow,
  assistantRequest: boolean,
): string | null {
  return messageContentState(message, assistantRequest) === 'SHOWN' ? message.content : null;
}

/**
 * Every write records the member who made it, so it needs a user behind the caller. An API key
 * has none (`getActingUserId` resolves it to null) and is refused.
 */
export async function requireDiscussionAuthor(injector: Injector): Promise<string> {
  const userId = await getActingUserId(injector);
  if (!userId) {
    throw new GraphQLError('Discussions are written by a signed-in member; an API key cannot', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  return userId;
}

/**
 * The businesses of the request: the one it writes to (the same rule its database session is
 * opened with) and the ones it reads.
 */
export async function requestBusinesses(
  injector: Injector,
): Promise<{ writeTargetId: string; readScope: string[] }> {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();
  if (!authContext) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  const writeTargetId = resolveWriteTargetBusinessId(
    authContext.tenant.businessId,
    authContext.activeReadScope,
  );
  if (!writeTargetId) {
    throw new GraphQLError('Discussions belong to a business, and this request acts for none', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  const readScope = authContext.activeReadScope?.businessIds.length
    ? authContext.activeReadScope.businessIds
    : [writeTargetId];
  return { writeTargetId, readScope };
}

/**
 * The businesses whose discussions the header counts and the Discussions page lists (spec V4, M1,
 * M2, S2, B1): those the request reads in which the caller is a member of the discussions, an
 * owner or an accountant (spec §3). Each comes with the caller's user id in that business, which
 * is what its mentions hold: one Auth0 subject can have a different local user id in each
 * business. Null for a caller with no user behind it, such as an API key, whom no message can
 * mention.
 *
 * Only reads take their scope from here, so a read-only member counts as the role it reads as
 * (`roleForReading`): it sees the discussions an accountant sees. It is not a member of them: it
 * is not listed by `discussionMembersOf`, cannot be mentioned, and writes nothing.
 */
export function discussionCountScopes(
  authContext: AuthContext,
): Array<{ businessId: string; userId: string | null }> {
  const readScope = authContext.activeReadScope?.businessIds.length
    ? authContext.activeReadScope.businessIds
    : [authContext.tenant.businessId];
  // A context resolved before memberships were (none in practice) acts through its tenant alone.
  const memberships = authContext.memberships ?? [
    {
      businessId: authContext.tenant.businessId,
      roleId: authContext.tenant.roleId ?? authContext.user?.roleId ?? '',
    },
  ];
  const asUserId = (id: string | undefined) => (id && UUID_REGEX.test(id) ? id : null);

  return readScope.flatMap(businessId => {
    const membership = memberships.find(
      member => member.businessId.toLowerCase() === businessId.toLowerCase(),
    );
    if (!membership || !DISCUSSION_MEMBER_ROLES.includes(roleForReading(membership.roleId))) {
      return [];
    }
    return [{ businessId, userId: asUserId(membership.userId ?? authContext.user?.userId) }];
  });
}

/** The most discussions one `Query.discussions` request may ask for. */
export const MAX_DISCUSSIONS_PAGE_SIZE = 200;

const DISCUSSION_CURSOR_PREFIX = 'discussion-position:';

/**
 * A cursor names a position in the filtered, ordered list (0 is the first discussion), as the
 * charges connection does. It is opaque to clients. A position is not a row: a discussion written
 * or resolved between two requests moves in the list, so the next window can repeat or skip one.
 */
export function encodeDiscussionCursor(position: number): string {
  return Buffer.from(`${DISCUSSION_CURSOR_PREFIX}${position}`, 'utf8').toString('base64url');
}

/** The position a cursor names, or a `BAD_USER_INPUT` error for one this list did not give. */
export function decodeDiscussionCursor(cursor: string): number {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const position = decoded.startsWith(DISCUSSION_CURSOR_PREFIX)
    ? Number(decoded.slice(DISCUSSION_CURSOR_PREFIX.length))
    : Number.NaN;
  if (!Number.isSafeInteger(position) || position < 0) {
    throw badInput('after', '`after` is not a cursor this list of discussions returned');
  }
  return position;
}

/** `first` as asked, or a `BAD_USER_INPUT` error when it is outside 0 to 200. */
export function validateDiscussionsPageSize(first: number): number {
  if (!Number.isInteger(first) || first < 0 || first > MAX_DISCUSSIONS_PAGE_SIZE) {
    throw badInput('first', `\`first\` must be between 0 and ${MAX_DISCUSSIONS_PAGE_SIZE}`);
  }
  return first;
}

/**
 * The ILIKE pattern for a search text: trimmed, with `%`, `_` and the backslash escaped, so the
 * text matches as written. Null for no text, or text that is only whitespace: an empty pattern
 * would match every message.
 */
export function discussionSearchPattern(text: string | null | undefined): string | null {
  return escapeLikePattern(text?.trim() || null);
}

/**
 * The member's name as it is now in a business, to store with what they write: it is still
 * shown once they are no longer a member. "Unknown member" when none is known.
 */
export async function authorNameOf(
  injector: Injector,
  userId: string,
  businessId: string,
): Promise<string> {
  const name = await injector
    .get(BusinessUsersProvider)
    .getUserDisplayNamesLoader.load({ userId, businessId });
  return name?.trim() || UNKNOWN_MEMBER_NAME;
}

/** A person named in a discussion, as stored with what they wrote. */
export type StoredDiscussionPerson = {
  userId: string;
  /** The name stored when they wrote (`author_name`, `resolved_by_name`). */
  storedName: string;
  /** The discussion's business: the one they are, or were, a member of. */
  businessId: string;
};

/**
 * How a person is shown (spec §8 item 5): a current member of the discussion's business under
 * their name as it is now, so a rename shows; a former member under the name stored when they
 * wrote, marked as former. A current member with no known name keeps the stored one.
 *
 * `member` is what `BusinessUsersProvider.getMemberNamesLoader` resolves to: null for a user who
 * is not, or no longer, a member of the business.
 */
export function discussionPersonOf(
  person: Pick<StoredDiscussionPerson, 'userId' | 'storedName'>,
  member: BusinessMemberName | null,
): DiscussionPerson {
  if (!member) {
    return { userId: person.userId, name: person.storedName, isFormerMember: true };
  }
  return {
    userId: person.userId,
    name: member.name?.trim() || person.storedName,
    isFormerMember: false,
  };
}

/** `discussionPersonOf`, with the membership looked up in a batch per request. */
export async function discussionPerson(
  injector: Injector,
  person: StoredDiscussionPerson,
): Promise<DiscussionPerson> {
  const member = await injector
    .get(BusinessUsersProvider)
    .getMemberNamesLoader.load({ userId: person.userId, businessId: person.businessId });
  return discussionPersonOf(person, member);
}

function describeItem(item: DiscussionItem): string {
  if (item.chargeId) return `Charge ID="${item.chargeId}"`;
  if (item.documentId) return `Document ID="${item.documentId}"`;
  return `Transaction ID="${item.transactionId}"`;
}

export function discussionItemNotFound(item: DiscussionItem): GraphQLError {
  return new GraphQLError(`${describeItem(item)} not found`, {
    extensions: { code: 'NOT_FOUND' },
  });
}

export function discussionItemOfAnotherBusiness(item: DiscussionItem): GraphQLError {
  return new GraphQLError(
    `${describeItem(item)} belongs to another of your businesses, which this request cannot write to. Send the request for that business (X-Business-Scope) to discuss it`,
    { extensions: { code: 'FORBIDDEN' } },
  );
}

/** A discussion that does not exist, or is outside the businesses the request reads. */
export function discussionNotFound(discussionId: string): GraphQLError {
  return new GraphQLError(`Discussion ID="${discussionId}" not found`, {
    extensions: { code: 'NOT_FOUND' },
  });
}

/** A discussion the request reads but cannot write: it belongs to another of the member's businesses. */
export function discussionOfAnotherBusiness(discussionId: string): GraphQLError {
  return new GraphQLError(
    `Discussion ID="${discussionId}" belongs to another of your businesses, which this request cannot write to. Send the request for that business (X-Business-Scope) to write in it`,
    { extensions: { code: 'FORBIDDEN' } },
  );
}

/** A message that does not exist, or is outside the businesses the request reads. */
export function discussionMessageNotFound(messageId: string): GraphQLError {
  return new GraphQLError(`Discussion message ID="${messageId}" not found`, {
    extensions: { code: 'NOT_FOUND' },
  });
}

/** A message the request reads but cannot write: it belongs to another of the member's businesses. */
export function discussionMessageOfAnotherBusiness(messageId: string): GraphQLError {
  return new GraphQLError(
    `Discussion message ID="${messageId}" belongs to another of your businesses, which this request cannot write to. Send the request for that business (X-Business-Scope) to change it`,
    { extensions: { code: 'FORBIDDEN' } },
  );
}

/** A write that touched no row: never reported as a success. */
export function discussionWriteFailed(): GraphQLError {
  return new GraphQLError('The discussion was not saved: the write changed nothing', {
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  });
}
