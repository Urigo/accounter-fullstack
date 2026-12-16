import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports -- type-only: the transaction's client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  discussionItemNotFound,
  discussionItemOfAnotherBusiness,
  discussionMessageNotFound,
  discussionMessageOfAnotherBusiness,
  discussionNotFound,
  discussionOfAnotherBusiness,
  discussionWriteFailed,
  requireDiscussionStarter,
  requireLiveMessage,
  requireMessageAuthor,
  requireOpenIssue,
  requireResolvedIssue,
  type DiscussionItem,
  type DiscussionKindDb,
} from '../helpers/discussions.helper.js';
import type {
  DiscussionMessageRow,
  DiscussionRow,
  IEditDiscussionMessageQuery,
  IGetDiscussionByIdInScopeQuery,
  IGetDiscussionCountsQuery,
  IGetDiscussionItemOwnerQuery,
  IGetDiscussionMessagesByDiscussionIdsQuery,
  IGetDiscussionsByChargeIdsQuery,
  IGetDiscussionsByDocumentIdsQuery,
  IGetDiscussionsByTransactionIdsQuery,
  IGetDiscussionSummariesByChargeIdsQuery,
  IGetDiscussionSummariesByDocumentIdsQuery,
  IGetDiscussionSummariesByTransactionIdsQuery,
  IInsertDiscussionMessageQuery,
  IInsertDiscussionQuery,
  IListDiscussionsQuery,
  ILockDiscussionByIdInScopeQuery,
  ILockDiscussionMessageQuery,
  ILockDiscussionOfMessageInScopeQuery,
  IRemoveDiscussionMessageQuery,
  IReopenDiscussionQuery,
  IResolveDiscussionQuery,
  ISetDiscussionKindQuery,
} from '../types.js';

// The owner of the one item named (the other two ids are null and match nothing), among the
// businesses the request may read. Row-level security limits it the same way; the explicit scope
// keeps the answer the same on a connection that bypasses it.
const getDiscussionItemOwner = sql<IGetDiscussionItemOwnerQuery>`
  SELECT owner_id
  FROM accounter_schema.charges
  WHERE id = $chargeId::uuid AND owner_id = ANY ($ownerIds!::uuid[])
  UNION ALL
  SELECT owner_id
  FROM accounter_schema.documents
  WHERE id = $documentId::uuid AND owner_id = ANY ($ownerIds!::uuid[])
  UNION ALL
  SELECT owner_id
  FROM accounter_schema.transactions
  WHERE id = $transactionId::uuid AND owner_id = ANY ($ownerIds!::uuid[]);`;

const insertDiscussion = sql<IInsertDiscussionQuery>`
  INSERT INTO accounter_schema.discussions
    (owner_id, charge_id, document_id, transaction_id, kind, started_by)
  VALUES ($ownerId!, $chargeId, $documentId, $transactionId, $kind!, $startedBy!)
  RETURNING *;`;

const insertDiscussionMessage = sql<IInsertDiscussionMessageQuery>`
  INSERT INTO accounter_schema.discussion_messages
    (owner_id, discussion_id, author_id, author_name, agent_client, content, mentions)
  VALUES (
    $ownerId!, $discussionId!, $authorId!, $authorName!, $agentClient, $content!,
    $mentions!::uuid[]
  )
  RETURNING *;`;

// Each discussion with the charge it shows on now: its own charge, or the charge that holds its
// document or transaction at the time of reading. Three branches, one per item column, so each
// uses its own index.
const getDiscussionsByChargeIds = sql<IGetDiscussionsByChargeIdsQuery>`
  WITH shown AS (
    SELECT d.id, d.charge_id AS shown_on_charge_id
    FROM accounter_schema.discussions d
    WHERE d.charge_id = ANY ($chargeIds!::uuid[])
    UNION ALL
    SELECT d.id, doc.charge_id AS shown_on_charge_id
    FROM accounter_schema.discussions d
    JOIN accounter_schema.documents doc ON doc.id = d.document_id
    WHERE doc.charge_id = ANY ($chargeIds!::uuid[])
    UNION ALL
    SELECT d.id, t.charge_id AS shown_on_charge_id
    FROM accounter_schema.discussions d
    JOIN accounter_schema.transactions t ON t.id = d.transaction_id
    WHERE t.charge_id = ANY ($chargeIds!::uuid[])
  )
  SELECT d.*, shown.shown_on_charge_id
  FROM shown
  JOIN accounter_schema.discussions d ON d.id = shown.id
  ORDER BY d.created_at, d.id;`;

// One discussion, among the businesses the request may read. Row-level security limits it the
// same way; the explicit scope keeps the answer the same on a connection that bypasses it.
const getDiscussionByIdInScope = sql<IGetDiscussionByIdInScopeQuery>`
  SELECT *
  FROM accounter_schema.discussions
  WHERE id = $discussionId! AND owner_id = ANY ($ownerIds!::uuid[]);`;

// The same, locked until the transaction ends: what is decided from it (open or resolved, who
// started it) cannot change before the write that follows.
const lockDiscussionByIdInScope = sql<ILockDiscussionByIdInScopeQuery>`
  SELECT *
  FROM accounter_schema.discussions
  WHERE id = $discussionId! AND owner_id = ANY ($ownerIds!::uuid[])
  FOR UPDATE;`;

// The conditions repeat the checks made on the locked row, so a write that slipped past them
// touches no row and fails instead.
const resolveDiscussion = sql<IResolveDiscussionQuery>`
  UPDATE accounter_schema.discussions
  SET resolved_at = now(), resolved_by = $resolvedBy!, resolved_by_name = $resolvedByName!
  WHERE id = $discussionId! AND owner_id = $ownerId! AND kind = 'issue' AND resolved_at IS NULL
  RETURNING *;`;

const reopenDiscussion = sql<IReopenDiscussionQuery>`
  UPDATE accounter_schema.discussions
  SET resolved_at = NULL, resolved_by = NULL, resolved_by_name = NULL
  WHERE id = $discussionId! AND owner_id = $ownerId! AND kind = 'issue' AND resolved_at IS NOT NULL
  RETURNING *;`;

// A new kind starts with no resolution: a note is never resolved, and a note that becomes an
// issue had none.
const setDiscussionKind = sql<ISetDiscussionKindQuery>`
  UPDATE accounter_schema.discussions
  SET kind = $kind!, resolved_at = NULL, resolved_by = NULL, resolved_by_name = NULL
  WHERE id = $discussionId! AND owner_id = $ownerId! AND started_by = $startedBy!
  RETURNING *;`;

// The discussion a message is in, among the businesses the request may read, locked until the
// transaction ends. Locked before the message (below), in the order a discussion's deletion takes
// them, so the two cannot deadlock.
const lockDiscussionOfMessageInScope = sql<ILockDiscussionOfMessageInScopeQuery>`
  SELECT d.*
  FROM accounter_schema.discussions d
  WHERE d.id = (
    SELECT m.discussion_id
    FROM accounter_schema.discussion_messages m
    WHERE m.id = $messageId! AND m.owner_id = ANY ($ownerIds!::uuid[])
  )
  AND d.owner_id = ANY ($ownerIds!::uuid[])
  FOR UPDATE;`;

// The message itself, locked: who wrote it and whether it was removed cannot change before the
// write that follows.
const lockDiscussionMessage = sql<ILockDiscussionMessageQuery>`
  SELECT *
  FROM accounter_schema.discussion_messages
  WHERE id = $messageId! AND discussion_id = $discussionId! AND owner_id = $ownerId!
  FOR UPDATE;`;

// The conditions repeat the checks made on the locked row, so a write that slipped past them
// touches no row and fails instead. The mentions are those of the new text.
const editDiscussionMessage = sql<IEditDiscussionMessageQuery>`
  UPDATE accounter_schema.discussion_messages
  SET content = $content!, mentions = $mentions!::uuid[], edited_at = now()
  WHERE id = $messageId! AND owner_id = $ownerId! AND author_id = $authorId! AND removed_at IS NULL
  RETURNING *;`;

// Erases the text and the mentions with it, as the table's CHECK requires of a removed message
// (design §3.2): nothing can find the text afterwards.
const removeDiscussionMessage = sql<IRemoveDiscussionMessageQuery>`
  UPDATE accounter_schema.discussion_messages
  SET content = NULL, mentions = '{}', removed_at = now()
  WHERE id = $messageId! AND owner_id = $ownerId! AND author_id = $authorId! AND removed_at IS NULL
  RETURNING *;`;

const getDiscussionsByDocumentIds = sql<IGetDiscussionsByDocumentIdsQuery>`
  SELECT *
  FROM accounter_schema.discussions
  WHERE document_id = ANY ($documentIds!::uuid[])
  ORDER BY created_at, id;`;

const getDiscussionsByTransactionIds = sql<IGetDiscussionsByTransactionIdsQuery>`
  SELECT *
  FROM accounter_schema.discussions
  WHERE transaction_id = ANY ($transactionIds!::uuid[])
  ORDER BY created_at, id;`;

// The summaries of a page of charges: every discussion each charge shows, from three branches (on
// the charge, on its documents, on its transactions) through the existing charge_id columns, so
// each branch uses its own index. A charge with no discussions has no row.
const getDiscussionSummariesByChargeIds = sql<IGetDiscussionSummariesByChargeIdsQuery>`
  WITH shown AS (
    SELECT d.charge_id, d.kind, d.resolved_at
    FROM accounter_schema.discussions d
    WHERE d.charge_id = ANY ($chargeIds!::uuid[])
    UNION ALL
    SELECT doc.charge_id, d.kind, d.resolved_at
    FROM accounter_schema.discussions d
    JOIN accounter_schema.documents doc ON doc.id = d.document_id
    WHERE doc.charge_id = ANY ($chargeIds!::uuid[])
    UNION ALL
    SELECT t.charge_id, d.kind, d.resolved_at
    FROM accounter_schema.discussions d
    JOIN accounter_schema.transactions t ON t.id = d.transaction_id
    WHERE t.charge_id = ANY ($chargeIds!::uuid[])
  )
  SELECT
    charge_id AS "charge_id!",
    count(*)::int AS "total!",
    (count(*) FILTER (WHERE kind = 'issue' AND resolved_at IS NULL))::int AS "open_issues!"
  FROM shown
  GROUP BY charge_id;`;

const getDiscussionSummariesByDocumentIds = sql<IGetDiscussionSummariesByDocumentIdsQuery>`
  SELECT
    document_id AS "document_id!",
    count(*)::int AS "total!",
    (count(*) FILTER (WHERE kind = 'issue' AND resolved_at IS NULL))::int AS "open_issues!"
  FROM accounter_schema.discussions
  WHERE document_id = ANY ($documentIds!::uuid[])
  GROUP BY document_id;`;

const getDiscussionSummariesByTransactionIds = sql<IGetDiscussionSummariesByTransactionIdsQuery>`
  SELECT
    transaction_id AS "transaction_id!",
    count(*)::int AS "total!",
    (count(*) FILTER (WHERE kind = 'issue' AND resolved_at IS NULL))::int AS "open_issues!"
  FROM accounter_schema.discussions
  WHERE transaction_id = ANY ($transactionIds!::uuid[])
  GROUP BY transaction_id;`;

// The header counts (design section 9). Open issues of the businesses counted: every discussion
// is on exactly one item, so the OR of the three item columns adds no condition, and lets the
// planner combine the three open-issue partial indexes. Open issues that mention the caller:
// from the mentions GIN index, matching each business with the caller user id in it, which can
// differ between businesses. A removed message has no mentions, so it never matches.
const getDiscussionCounts = sql<IGetDiscussionCountsQuery>`
  SELECT
    (
      SELECT count(*)::int
      FROM accounter_schema.discussions d
      WHERE d.owner_id = ANY ($ownerIds!::uuid[])
        AND d.kind = 'issue' AND d.resolved_at IS NULL
        AND (d.charge_id IS NOT NULL OR d.document_id IS NOT NULL OR d.transaction_id IS NOT NULL)
    ) AS "open_issues!",
    (
      SELECT count(DISTINCT d.id)::int
      FROM unnest($memberOwnerIds!::uuid[], $memberUserIds!::uuid[]) AS me (owner_id, user_id)
      JOIN accounter_schema.discussion_messages m
        ON m.owner_id = me.owner_id AND m.mentions @> ARRAY[me.user_id]
      JOIN accounter_schema.discussions d
        ON d.id = m.discussion_id AND d.owner_id = me.owner_id
      WHERE d.kind = 'issue' AND d.resolved_at IS NULL
    ) AS "open_issues_mentioning_me!";`;

// The Discussions page (design section 8): the discussions of the businesses given that pass the
// filters set, open issues first, then the one with the latest message first. Each filter reads
// "flag IS NOT TRUE OR ..." (or "text IS NULL OR ..."), so a filter not set folds away before
// planning. Mentions of the caller: from the mentions GIN index, each business matched with the
// caller user id in it, as the header counts do. Text: an escaped ILIKE pattern on the message
// content, from its trigram index. A removed message has null content and no mentions, so it
// never matches; through an assistant, messages an assistant wrote do not match either (spec A1).
// The total rides on every row, before the window is cut.
const listDiscussions = sql<IListDiscussionsQuery>`
  SELECT d.*, count(*) OVER ()::int AS "total_count!"
  FROM accounter_schema.discussions d
  WHERE d.owner_id = ANY ($ownerIds!::uuid[])
    AND ($openOnly!::boolean IS NOT TRUE OR (d.kind = 'issue' AND d.resolved_at IS NULL))
    AND ($mentionsMe!::boolean IS NOT TRUE OR d.id IN (
      SELECT m.discussion_id
      FROM unnest($memberOwnerIds!::uuid[], $memberUserIds!::uuid[]) AS me (owner_id, user_id)
      JOIN accounter_schema.discussion_messages m
        ON m.owner_id = me.owner_id AND m.mentions @> ARRAY[me.user_id]
    ))
    AND ($textPattern::text IS NULL OR d.id IN (
      SELECT m.discussion_id
      FROM accounter_schema.discussion_messages m
      WHERE m.owner_id = ANY ($ownerIds!::uuid[])
        AND m.content ILIKE '%' || $textPattern || '%'
        AND ($withholdAssistantText!::boolean IS NOT TRUE OR m.agent_client IS NULL)
    ))
  ORDER BY
    (d.kind = 'issue' AND d.resolved_at IS NULL) DESC,
    (
      SELECT max(m.created_at)
      FROM accounter_schema.discussion_messages m
      WHERE m.discussion_id = d.id
    ) DESC NULLS LAST,
    d.id DESC
  OFFSET $offset!::int
  LIMIT $limit!::int;`;

// Oldest first. Ids are uuidv7, so the id breaks ties in the order of writing too.
const getDiscussionMessagesByDiscussionIds = sql<IGetDiscussionMessagesByDiscussionIdsQuery>`
  SELECT *
  FROM accounter_schema.discussion_messages
  WHERE discussion_id = ANY ($discussionIds!::uuid[])
  ORDER BY created_at, id;`;

export type StartDiscussionParams = {
  item: DiscussionItem;
  kind: DiscussionKindDb;
  /** The first message, already trimmed and checked, with its mention names rewritten. */
  content: string;
  /** The members the message mentions, checked against the business (design §4). */
  mentions: readonly string[];
  /** The acting member: who starts the discussion and writes its first message. */
  authorId: string;
  /** The author's name as it is now, kept for when they are no longer a member. */
  authorName: string;
  /** The `X-Agent-Client` of the request when an assistant writes it, else null. */
  agentClient: string | null;
  /** The one business this request may write to. */
  writeTargetId: string;
  /** The businesses this request may read. */
  readScope: readonly string[];
};

export type ReplyToDiscussionParams = {
  discussionId: string;
  /** The reply, already trimmed and checked, with its mention names rewritten. */
  content: string;
  /** The members the reply mentions, checked against the business (design §4). */
  mentions: readonly string[];
  /** The acting member, who writes the reply. */
  authorId: string;
  /** The author's name as it is now, kept for when they are no longer a member. */
  authorName: string;
  /** The `X-Agent-Client` of the request when an assistant writes it, else null. */
  agentClient: string | null;
  /** The one business this request may write to. */
  writeTargetId: string;
  /** The businesses this request may read. */
  readScope: readonly string[];
};

/** Which discussion to write, and on whose behalf: the businesses of the request. */
type DiscussionWriteScope = {
  discussionId: string;
  /** The one business this request may write to. */
  writeTargetId: string;
  /** The businesses this request may read. */
  readScope: readonly string[];
};

export type ResolveDiscussionParams = DiscussionWriteScope & {
  /** The acting member, who resolves it. */
  resolverId: string;
  /** The resolver's name as it is now, kept for when they are no longer a member. */
  resolverName: string;
};

export type ReopenDiscussionParams = DiscussionWriteScope;

export type SetDiscussionKindParams = DiscussionWriteScope & {
  kind: DiscussionKindDb;
  /** The acting member: only the one who started the discussion may change its kind. */
  actorId: string;
};

/** Which message to write, and on whose behalf: the acting member and the businesses of the request. */
type DiscussionMessageWriteScope = {
  messageId: string;
  /** The acting member: only the message's author may edit or remove it. */
  actorId: string;
  /** The one business this request may write to. */
  writeTargetId: string;
  /** The businesses this request may read. */
  readScope: readonly string[];
};

export type EditDiscussionMessageParams = DiscussionMessageWriteScope & {
  /** The new text, already trimmed and checked, with its mention names rewritten. */
  content: string;
  /** The members the new text mentions, checked against the business (design §4). */
  mentions: readonly string[];
};

export type RemoveDiscussionMessageParams = DiscussionMessageWriteScope;

/** How many discussions an item has, and how many are open issues (design §5, §8). */
export type DiscussionSummary = { total: number; open: number };

const NO_DISCUSSIONS: DiscussionSummary = { total: 0, open: 0 };

/** A business whose discussions the header counts, and the caller's user id in it. */
export type DiscussionCountScope = { businessId: string; userId: string | null };

/** What the Discussions page lists (spec V4, M1, S2). */
export type DiscussionListFilter = {
  /** Only open issues. */
  openOnly: boolean;
  /** Only discussions with a message that mentions the caller. */
  mentionsMe: boolean;
  /** An ILIKE pattern for the text searched, with its wildcards escaped; null searches nothing. */
  textPattern: string | null;
  /** True through an assistant: messages an assistant wrote are not searched (spec A1). */
  withholdAssistantText: boolean;
};

/** One window of the listed discussions, and how many match in all. */
export type DiscussionListWindow = { discussions: DiscussionRow[]; totalCount: number };

/** The header counts (spec V4, M2). */
export type DiscussionCounts = { openIssues: number; openIssuesMentioningMe: number };

function summariesBy<T extends { total: number; open_issues: number }>(
  ids: readonly string[],
  rows: readonly T[],
  keyOf: (row: T) => string,
): DiscussionSummary[] {
  const byId = new Map(rows.map(row => [keyOf(row), { total: row.total, open: row.open_issues }]));
  return ids.map(id => byId.get(id) ?? NO_DISCUSSIONS);
}

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string | null): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) {
      continue;
    }
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/**
 * Discussions on charges, documents and transactions (`docs/charge-discussions/design.md`). A
 * discussion is attached to its item, never to the item's charge, so a charge's discussions are
 * found through the items it holds when they are read.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DiscussionsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /**
   * Starts a discussion and writes its first message, in one transaction. The discussion takes
   * the business of its item, and is refused when that is not the business this request writes
   * to: under a multi-business scope a member reads items of businesses it cannot write.
   */
  public async startDiscussion(params: StartDiscussionParams): Promise<DiscussionRow> {
    const { item } = params;
    const discussion = await this.db.transaction(async client => {
      const [owner] = await getDiscussionItemOwner.run(
        { ...item, ownerIds: [...params.readScope] },
        client,
      );
      if (!owner) {
        throw discussionItemNotFound(item);
      }
      if (owner.owner_id !== params.writeTargetId) {
        throw discussionItemOfAnotherBusiness(item);
      }

      const [inserted] = await insertDiscussion.run(
        {
          ownerId: owner.owner_id,
          ...item,
          kind: params.kind,
          startedBy: params.authorId,
        },
        client,
      );
      if (!inserted) {
        throw discussionWriteFailed();
      }

      const [message] = await insertDiscussionMessage.run(
        {
          ownerId: inserted.owner_id,
          discussionId: inserted.id,
          authorId: params.authorId,
          authorName: params.authorName,
          agentClient: params.agentClient,
          content: params.content,
          mentions: [...params.mentions],
        },
        client,
      );
      if (!message) {
        throw discussionWriteFailed();
      }
      return inserted;
    });

    this.getMessagesByDiscussionIdLoader.clear(discussion.id);
    this.clearDiscussionLists();
    return discussion;
  }

  /**
   * Adds a reply to a discussion, in one transaction with reading the discussion. A discussion
   * outside the businesses this request reads is not found; one of another business it reads is
   * refused, since the reply would be written in that business.
   */
  public async replyToDiscussion(params: ReplyToDiscussionParams): Promise<DiscussionRow> {
    const discussion = await this.db.transaction(async client => {
      const [found] = await getDiscussionByIdInScope.run(
        { discussionId: params.discussionId, ownerIds: [...params.readScope] },
        client,
      );
      if (!found) {
        throw discussionNotFound(params.discussionId);
      }
      if (found.owner_id !== params.writeTargetId) {
        throw discussionOfAnotherBusiness(params.discussionId);
      }

      const [message] = await insertDiscussionMessage.run(
        {
          ownerId: found.owner_id,
          discussionId: found.id,
          authorId: params.authorId,
          authorName: params.authorName,
          agentClient: params.agentClient,
          content: params.content,
          mentions: [...params.mentions],
        },
        client,
      );
      if (!message) {
        throw discussionWriteFailed();
      }
      return found;
    });

    this.getMessagesByDiscussionIdLoader.clear(discussion.id);
    return discussion;
  }

  /**
   * Reads and locks a discussion this request may write, inside the caller's transaction. One
   * outside the businesses the request reads is not found; one of another business it reads is
   * refused, since the write would land in that business.
   */
  private async lockWritableDiscussion(
    client: PoolClient,
    { discussionId, writeTargetId, readScope }: DiscussionWriteScope,
  ): Promise<DiscussionRow> {
    const [found] = await lockDiscussionByIdInScope.run(
      { discussionId, ownerIds: [...readScope] },
      client,
    );
    if (!found) {
      throw discussionNotFound(discussionId);
    }
    if (found.owner_id !== writeTargetId) {
      throw discussionOfAnotherBusiness(discussionId);
    }
    return found;
  }

  /**
   * Reads and locks a message this request may write, and its discussion, inside the caller's
   * transaction. One outside the businesses the request reads is not found; one of another
   * business it reads is refused, since the write would land in that business.
   */
  private async lockWritableMessage(
    client: PoolClient,
    { messageId, writeTargetId, readScope }: DiscussionMessageWriteScope,
  ): Promise<{ discussion: DiscussionRow; message: DiscussionMessageRow }> {
    const [discussion] = await lockDiscussionOfMessageInScope.run(
      { messageId, ownerIds: [...readScope] },
      client,
    );
    if (!discussion) {
      throw discussionMessageNotFound(messageId);
    }
    if (discussion.owner_id !== writeTargetId) {
      throw discussionMessageOfAnotherBusiness(messageId);
    }
    const [message] = await lockDiscussionMessage.run(
      { messageId, discussionId: discussion.id, ownerId: discussion.owner_id },
      client,
    );
    if (!message) {
      throw discussionMessageNotFound(messageId);
    }
    return { discussion, message };
  }

  /** The discussion lists and summaries hold each discussion's state; a write makes them stale. */
  private clearDiscussionLists() {
    this.getDiscussionsByChargeIdLoader.clearAll();
    this.getDiscussionsByDocumentIdLoader.clearAll();
    this.getDiscussionsByTransactionIdLoader.clearAll();
    this.getDiscussionSummaryByChargeIdLoader.clearAll();
    this.getDiscussionSummaryByDocumentIdLoader.clearAll();
    this.getDiscussionSummaryByTransactionIdLoader.clearAll();
  }

  /**
   * Resolves an open issue, recording who resolved it and their name, in one transaction with
   * locking it. A resolved issue or a note is refused. Nothing else changes (spec R3, R5).
   */
  public async resolveDiscussion(params: ResolveDiscussionParams): Promise<DiscussionRow> {
    const resolved = await this.db.transaction(async client => {
      const found = await this.lockWritableDiscussion(client, params);
      requireOpenIssue(found);
      const [updated] = await resolveDiscussion.run(
        {
          discussionId: found.id,
          ownerId: found.owner_id,
          resolvedBy: params.resolverId,
          resolvedByName: params.resolverName,
        },
        client,
      );
      if (!updated) {
        throw discussionWriteFailed();
      }
      return updated;
    });
    this.clearDiscussionLists();
    return resolved;
  }

  /** Reopens a resolved issue, in one transaction with locking it. An open issue or a note is refused. */
  public async reopenDiscussion(params: ReopenDiscussionParams): Promise<DiscussionRow> {
    const reopened = await this.db.transaction(async client => {
      const found = await this.lockWritableDiscussion(client, params);
      requireResolvedIssue(found);
      const [updated] = await reopenDiscussion.run(
        { discussionId: found.id, ownerId: found.owner_id },
        client,
      );
      if (!updated) {
        throw discussionWriteFailed();
      }
      return updated;
    });
    this.clearDiscussionLists();
    return reopened;
  }

  /**
   * Changes a discussion between note and issue, in one transaction with locking it. Only the
   * member who started it may (spec W5, W6). A note that becomes an issue is open; an issue that
   * becomes a note loses its resolution. Setting the kind it already has changes nothing.
   */
  public async setDiscussionKind(params: SetDiscussionKindParams): Promise<DiscussionRow> {
    const changed = await this.db.transaction(async client => {
      const found = await this.lockWritableDiscussion(client, params);
      requireDiscussionStarter(found, params.actorId);
      if (found.kind === params.kind) {
        return found;
      }
      const [updated] = await setDiscussionKind.run(
        {
          discussionId: found.id,
          ownerId: found.owner_id,
          startedBy: params.actorId,
          kind: params.kind,
        },
        client,
      );
      if (!updated) {
        throw discussionWriteFailed();
      }
      return updated;
    });
    this.clearDiscussionLists();
    return changed;
  }

  /**
   * Replaces a message's text and marks it as edited, in one transaction with locking it. Only its
   * author may (spec E1, A4: an assistant's message is its member's, and keeps its mark). A removed
   * message is refused. The same text changes nothing: the text compared is the one to store, with
   * its mention names rewritten, and the mentions follow from it. Returns the message's discussion.
   */
  public async editDiscussionMessage(params: EditDiscussionMessageParams): Promise<DiscussionRow> {
    const edited = await this.db.transaction(async client => {
      const { discussion, message } = await this.lockWritableMessage(client, params);
      requireMessageAuthor(message, params.actorId);
      requireLiveMessage(message);
      if (message.content === params.content) {
        return discussion;
      }
      const [updated] = await editDiscussionMessage.run(
        {
          messageId: message.id,
          ownerId: message.owner_id,
          authorId: params.actorId,
          content: params.content,
          mentions: [...params.mentions],
        },
        client,
      );
      if (!updated) {
        throw discussionWriteFailed();
      }
      return discussion;
    });
    this.getMessagesByDiscussionIdLoader.clear(edited.id);
    this.clearDiscussionLists();
    return edited;
  }

  /**
   * Removes a message, in one transaction with locking it: its text and mentions are erased from
   * the database, and the row stays so the replies keep their place (spec E2, E3; design §3.2).
   * Only its author may (A4). Removing a removed message changes nothing. Returns the message's
   * discussion, which stays even when its first message is removed.
   */
  public async removeDiscussionMessage(
    params: RemoveDiscussionMessageParams,
  ): Promise<DiscussionRow> {
    const removedFrom = await this.db.transaction(async client => {
      const { discussion, message } = await this.lockWritableMessage(client, params);
      requireMessageAuthor(message, params.actorId);
      if (message.removed_at !== null) {
        return discussion;
      }
      const [removed] = await removeDiscussionMessage.run(
        { messageId: message.id, ownerId: message.owner_id, authorId: params.actorId },
        client,
      );
      if (!removed) {
        throw discussionWriteFailed();
      }
      return discussion;
    });
    this.getMessagesByDiscussionIdLoader.clear(removedFrom.id);
    this.clearDiscussionLists();
    return removedFrom;
  }

  private async batchDiscussionsByChargeIds(chargeIds: readonly string[]) {
    const rows = await getDiscussionsByChargeIds.run(
      { chargeIds: [...new Set(chargeIds)] },
      this.db,
    );
    const byChargeId = groupBy(rows, row => row.shown_on_charge_id);
    return chargeIds.map(id => byChargeId.get(id) ?? []);
  }

  /**
   * A charge's discussions, oldest first: its own, and those on the documents and transactions it
   * holds now.
   */
  public getDiscussionsByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchDiscussionsByChargeIds(chargeIds),
  );

  private async batchDiscussionsByDocumentIds(documentIds: readonly string[]) {
    const rows = await getDiscussionsByDocumentIds.run(
      { documentIds: [...new Set(documentIds)] },
      this.db,
    );
    const byDocumentId = groupBy(rows, row => row.document_id);
    return documentIds.map(id => byDocumentId.get(id) ?? []);
  }

  /** The discussions on one document, oldest first. */
  public getDiscussionsByDocumentIdLoader = new DataLoader((documentIds: readonly string[]) =>
    this.batchDiscussionsByDocumentIds(documentIds),
  );

  private async batchDiscussionsByTransactionIds(transactionIds: readonly string[]) {
    const rows = await getDiscussionsByTransactionIds.run(
      { transactionIds: [...new Set(transactionIds)] },
      this.db,
    );
    const byTransactionId = groupBy(rows, row => row.transaction_id);
    return transactionIds.map(id => byTransactionId.get(id) ?? []);
  }

  /** The discussions on one transaction, oldest first. */
  public getDiscussionsByTransactionIdLoader = new DataLoader((transactionIds: readonly string[]) =>
    this.batchDiscussionsByTransactionIds(transactionIds),
  );

  private async batchMessagesByDiscussionIds(discussionIds: readonly string[]) {
    const rows = await getDiscussionMessagesByDiscussionIds.run(
      { discussionIds: [...new Set(discussionIds)] },
      this.db,
    );
    const byDiscussionId = groupBy<DiscussionMessageRow>(rows, row => row.discussion_id);
    return discussionIds.map(id => byDiscussionId.get(id) ?? []);
  }

  /** A discussion's messages, oldest first: the first message, then the replies. */
  public getMessagesByDiscussionIdLoader = new DataLoader((discussionIds: readonly string[]) =>
    this.batchMessagesByDiscussionIds(discussionIds),
  );

  private async batchSummariesByChargeIds(chargeIds: readonly string[]) {
    const rows = await getDiscussionSummariesByChargeIds.run(
      { chargeIds: [...new Set(chargeIds)] },
      this.db,
    );
    return summariesBy(chargeIds, rows, row => row.charge_id);
  }

  /**
   * How many discussions a charge shows (its own, and those on the documents and transactions it
   * holds now) and how many are open issues. One query for every charge loaded together, so a
   * page of charges reads its markers at once (design §9).
   */
  public getDiscussionSummaryByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchSummariesByChargeIds(chargeIds),
  );

  private async batchSummariesByDocumentIds(documentIds: readonly string[]) {
    const rows = await getDiscussionSummariesByDocumentIds.run(
      { documentIds: [...new Set(documentIds)] },
      this.db,
    );
    return summariesBy(documentIds, rows, row => row.document_id);
  }

  /** How many discussions are on one document, and how many are open issues. */
  public getDiscussionSummaryByDocumentIdLoader = new DataLoader((documentIds: readonly string[]) =>
    this.batchSummariesByDocumentIds(documentIds),
  );

  private async batchSummariesByTransactionIds(transactionIds: readonly string[]) {
    const rows = await getDiscussionSummariesByTransactionIds.run(
      { transactionIds: [...new Set(transactionIds)] },
      this.db,
    );
    return summariesBy(transactionIds, rows, row => row.transaction_id);
  }

  /** How many discussions are on one transaction, and how many are open issues. */
  public getDiscussionSummaryByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchSummariesByTransactionIds(transactionIds),
  );

  /**
   * The open issues of the businesses given, and those of them that mention the caller (spec V4,
   * M2). Each business comes with the caller's user id in it; a null id mentions nobody.
   */
  public async getDiscussionCounts(
    scopes: readonly DiscussionCountScope[],
  ): Promise<DiscussionCounts> {
    const withUser = scopes.filter(
      (scope): scope is { businessId: string; userId: string } => scope.userId !== null,
    );
    const [counts] = await getDiscussionCounts.run(
      {
        ownerIds: scopes.map(scope => scope.businessId),
        memberOwnerIds: withUser.map(scope => scope.businessId),
        memberUserIds: withUser.map(scope => scope.userId),
      },
      this.db,
    );
    return {
      openIssues: counts?.open_issues ?? 0,
      openIssuesMentioningMe: counts?.open_issues_mentioning_me ?? 0,
    };
  }

  /**
   * The discussions of the businesses given that pass the filter (spec V4, M1, S2): `limit` of
   * them from position `offset`, open issues first, then the latest message first, and how many
   * match in all. Each business comes with the caller's user id in it, for `mentionsMe`; a null
   * id mentions nobody.
   */
  public async listDiscussions(
    scopes: readonly DiscussionCountScope[],
    filter: DiscussionListFilter,
    { offset, limit }: { offset: number; limit: number },
  ): Promise<DiscussionListWindow> {
    if (!scopes.length) {
      return { discussions: [], totalCount: 0 };
    }
    const withUser = scopes.filter(
      (scope): scope is { businessId: string; userId: string } => scope.userId !== null,
    );
    const run = (window: { offset: number; limit: number }) =>
      listDiscussions.run(
        {
          ownerIds: scopes.map(scope => scope.businessId),
          memberOwnerIds: withUser.map(scope => scope.businessId),
          memberUserIds: withUser.map(scope => scope.userId),
          ...filter,
          ...window,
        },
        this.db,
      );

    const rows = await run({ offset, limit });
    if (rows.length) {
      return { discussions: rows, totalCount: rows[0]!.total_count };
    }
    // A window past the end has no row to carry the total: ask for the first one.
    const [first] = offset > 0 ? await run({ offset: 0, limit: 1 }) : [];
    return { discussions: [], totalCount: first?.total_count ?? 0 };
  }
}
