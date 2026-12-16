import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  discussionItemNotFound,
  discussionItemOfAnotherBusiness,
  discussionNotFound,
  discussionOfAnotherBusiness,
  discussionWriteFailed,
  type DiscussionItem,
  type DiscussionKindDb,
} from '../helpers/discussions.helper.js';
import type {
  DiscussionMessageRow,
  DiscussionRow,
  IGetDiscussionByIdInScopeQuery,
  IGetDiscussionItemOwnerQuery,
  IGetDiscussionMessagesByDiscussionIdsQuery,
  IGetDiscussionsByChargeIdsQuery,
  IGetDiscussionsByDocumentIdsQuery,
  IGetDiscussionsByTransactionIdsQuery,
  IInsertDiscussionMessageQuery,
  IInsertDiscussionQuery,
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
    (owner_id, discussion_id, author_id, author_name, agent_client, content)
  VALUES ($ownerId!, $discussionId!, $authorId!, $authorName!, $agentClient, $content!)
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

// Oldest first. Ids are uuidv7, so the id breaks ties in the order of writing too.
const getDiscussionMessagesByDiscussionIds = sql<IGetDiscussionMessagesByDiscussionIdsQuery>`
  SELECT *
  FROM accounter_schema.discussion_messages
  WHERE discussion_id = ANY ($discussionIds!::uuid[])
  ORDER BY created_at, id;`;

export type StartDiscussionParams = {
  item: DiscussionItem;
  kind: DiscussionKindDb;
  /** The first message, already trimmed and checked. */
  content: string;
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
  /** The reply, already trimmed and checked. */
  content: string;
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
        },
        client,
      );
      if (!message) {
        throw discussionWriteFailed();
      }
      return inserted;
    });

    this.getMessagesByDiscussionIdLoader.clear(discussion.id);
    this.getDiscussionsByChargeIdLoader.clearAll();
    this.getDiscussionsByDocumentIdLoader.clearAll();
    this.getDiscussionsByTransactionIdLoader.clearAll();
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
}
