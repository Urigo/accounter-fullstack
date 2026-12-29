import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { agentClientOfContext } from '../../agent/helpers/agent-feedback.helper.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { resolveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  authorNameOf,
  canChangeDiscussionKind,
  canEditDiscussionMessage,
  decodeDiscussionCursor,
  DISCUSSION_MEMBER_ROLES,
  discussionCountScopes,
  discussionKindFromDb,
  discussionKindToDb,
  discussionPerson,
  discussionSearchPattern,
  encodeDiscussionCursor,
  isAssistantRequest,
  isDiscussionOpen,
  messageContentState,
  requestBusinesses,
  requireDiscussionAuthor,
  UNKNOWN_MEMBER_NAME,
  validateDiscussionContent,
  validateDiscussionItem,
  validateDiscussionsPageSize,
  visibleMessageContent,
} from '../helpers/discussions.helper.js';
import { discussionMembersOf, resolveMessageMentions } from '../helpers/mentions.helper.js';
import { DiscussionsProvider } from '../providers/discussions.provider.js';
import type { DiscussionRow, DiscussionsModule } from '../types.js';

/** The id of the charge a discussion shows on now, or null for a document in no charge. */
async function shownOnChargeId(
  injector: Injector,
  discussion: DiscussionRow,
): Promise<string | null> {
  if (discussion.charge_id) {
    return discussion.charge_id;
  }
  if (discussion.document_id) {
    const document = await injector
      .get(DocumentsProvider)
      .getDocumentsByIdLoader.load(discussion.document_id);
    return document?.charge_id ?? null;
  }
  if (discussion.transaction_id) {
    const transaction = await injector
      .get(TransactionsProvider)
      .transactionByIdLoader.load(discussion.transaction_id);
    return transaction instanceof Error ? null : transaction.charge_id;
  }
  return null;
}

async function chargeById(injector: Injector, chargeId: string | null) {
  if (!chargeId) {
    return null;
  }
  return (await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId)) ?? null;
}

const commonChargeFields: DiscussionsModule.ChargeResolvers = {
  discussions: (charge, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionsByChargeIdLoader.load(charge.id),
  discussionSummary: (charge, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionSummaryByChargeIdLoader.load(charge.id),
};

const commonDocumentFields: DiscussionsModule.DocumentResolvers = {
  discussions: (document, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionsByDocumentIdLoader.load(document.id),
  discussionSummary: (document, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionSummaryByDocumentIdLoader.load(document.id),
};

const commonTransactionFields: DiscussionsModule.TransactionResolvers = {
  discussions: (transactionId, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionsByTransactionIdLoader.load(transactionId),
  discussionSummary: (transactionId, _args, { injector }) =>
    injector.get(DiscussionsProvider).getDiscussionSummaryByTransactionIdLoader.load(transactionId),
};

export const discussionsResolvers: DiscussionsModule.Resolvers = {
  Query: {
    discussionMembers: async (_, { businessId }, { injector }) => {
      try {
        // In the request's read scope, and the caller an owner or accountant of it (B1)
        const ownerId = await resolveReportOwner(injector, businessId, 'read', {
          allowedRoles: DISCUSSION_MEMBER_ROLES,
          subject: 'discussion members',
        });
        return await discussionMembersOf(injector, ownerId);
      } catch (error) {
        throw errorSimplifier('Failed to list the discussion members', error);
      }
    },
    discussionCounts: async (_, _args, { injector }) => {
      try {
        const authContext = await injector.get(AuthContextProvider).getAuthContext();
        if (!authContext) {
          throw new GraphQLError('Authentication required', {
            extensions: { code: 'UNAUTHENTICATED' },
          });
        }
        return await injector
          .get(DiscussionsProvider)
          .getDiscussionCounts(discussionCountScopes(authContext));
      } catch (error) {
        throw errorSimplifier('Failed to count the open issues', error);
      }
    },
    discussions: async (_, { filter, first, after }, context) => {
      const { injector } = context;
      try {
        const pageSize = validateDiscussionsPageSize(first ?? 50);
        const offset = after == null ? 0 : decodeDiscussionCursor(after) + 1;
        const authContext = await injector.get(AuthContextProvider).getAuthContext();
        if (!authContext) {
          throw new GraphQLError('Authentication required', {
            extensions: { code: 'UNAUTHENTICATED' },
          });
        }

        // `first: 0` asks how many match and for none of them. The total rides on the rows, so
        // one row is still read, and dropped.
        const window = await injector.get(DiscussionsProvider).listDiscussions(
          discussionCountScopes(authContext),
          {
            openOnly: filter.openOnly === true,
            mentionsMe: filter.mentionsMe === true,
            textPattern: discussionSearchPattern(filter.text),
            withholdAssistantText: isAssistantRequest(context),
          },
          { offset, limit: Math.max(pageSize, 1) },
        );
        const discussions = pageSize === 0 ? [] : window.discussions;
        const edges = discussions.map((node, index) => ({
          cursor: encodeDiscussionCursor(offset + index),
          node,
        }));
        return {
          edges,
          pageInfo: {
            hasNextPage: pageSize > 0 && offset + discussions.length < window.totalCount,
            // A window past the end of the list still has discussions before it.
            hasPreviousPage: offset > 0 && window.totalCount > 0,
            startCursor: edges[0]?.cursor ?? null,
            endCursor: edges.at(-1)?.cursor ?? null,
          },
          totalCount: window.totalCount,
        };
      } catch (error) {
        throw errorSimplifier('Failed to list the discussions', error);
      }
    },
  },
  Mutation: {
    startDiscussion: async (_, { input }, context) => {
      const { injector } = context;
      try {
        const authorId = await requireDiscussionAuthor(injector);
        const item = validateDiscussionItem(input.item);
        const text = validateDiscussionContent(input.content);
        const { writeTargetId, readScope } = await requestBusinesses(injector);
        // Looked up before the transaction opens, which keeps it short. The item must belong to the
        // write target, so that is the business the author is named in and the mentions are of.
        const authorName = await authorNameOf(injector, authorId, writeTargetId);
        const { content, mentions } = await resolveMessageMentions(injector, text, writeTargetId);

        return await injector.get(DiscussionsProvider).startDiscussion({
          item,
          kind: discussionKindToDb(input.kind),
          content,
          mentions,
          authorId,
          authorName,
          agentClient: agentClientOfContext(context),
          writeTargetId,
          readScope,
        });
      } catch (error) {
        throw errorSimplifier('Failed to start a discussion', error);
      }
    },
    replyToDiscussion: async (_, { input }, context) => {
      const { injector } = context;
      try {
        const authorId = await requireDiscussionAuthor(injector);
        const text = validateDiscussionContent(input.content);
        const { writeTargetId, readScope } = await requestBusinesses(injector);
        // Looked up before the transaction opens, which keeps it short. The discussion must belong
        // to the write target, so that is the business the author is named in and the mentions
        // are of.
        const authorName = await authorNameOf(injector, authorId, writeTargetId);
        const { content, mentions } = await resolveMessageMentions(injector, text, writeTargetId);

        return await injector.get(DiscussionsProvider).replyToDiscussion({
          discussionId: input.discussionId,
          content,
          mentions,
          authorId,
          authorName,
          agentClient: agentClientOfContext(context),
          writeTargetId,
          readScope,
        });
      } catch (error) {
        throw errorSimplifier('Failed to reply to the discussion', error);
      }
    },
    resolveDiscussion: async (_, { discussionId }, { injector }) => {
      try {
        const resolverId = await requireDiscussionAuthor(injector);
        const { writeTargetId, readScope } = await requestBusinesses(injector);
        // Looked up before the transaction opens, which keeps it short. The discussion must belong
        // to the write target, so that is the business the resolver is named in.
        const resolverName = await authorNameOf(injector, resolverId, writeTargetId);

        return await injector.get(DiscussionsProvider).resolveDiscussion({
          discussionId,
          resolverId,
          resolverName,
          writeTargetId,
          readScope,
        });
      } catch (error) {
        throw errorSimplifier('Failed to resolve the discussion', error);
      }
    },
    reopenDiscussion: async (_, { discussionId }, { injector }) => {
      try {
        await requireDiscussionAuthor(injector);
        const { writeTargetId, readScope } = await requestBusinesses(injector);

        return await injector
          .get(DiscussionsProvider)
          .reopenDiscussion({ discussionId, writeTargetId, readScope });
      } catch (error) {
        throw errorSimplifier('Failed to reopen the discussion', error);
      }
    },
    setDiscussionKind: async (_, { discussionId, kind }, { injector }) => {
      try {
        const actorId = await requireDiscussionAuthor(injector);
        const { writeTargetId, readScope } = await requestBusinesses(injector);

        return await injector.get(DiscussionsProvider).setDiscussionKind({
          discussionId,
          kind: discussionKindToDb(kind),
          actorId,
          writeTargetId,
          readScope,
        });
      } catch (error) {
        throw errorSimplifier("Failed to change the discussion's kind", error);
      }
    },
    editDiscussionMessage: async (_, { messageId, content }, { injector }) => {
      try {
        const actorId = await requireDiscussionAuthor(injector);
        const text = validateDiscussionContent(content);
        const { writeTargetId, readScope } = await requestBusinesses(injector);
        // Checked before the transaction opens, which keeps it short. The message must belong to the
        // write target, so that is the business the mentions are of. The provider compares the
        // rewritten text with the stored one, so a new name alone is no edit.
        const withMentions = await resolveMessageMentions(injector, text, writeTargetId);

        return await injector.get(DiscussionsProvider).editDiscussionMessage({
          messageId,
          content: withMentions.content,
          mentions: withMentions.mentions,
          actorId,
          writeTargetId,
          readScope,
        });
      } catch (error) {
        throw errorSimplifier('Failed to edit the message', error);
      }
    },
    removeDiscussionMessage: async (_, { messageId }, { injector }) => {
      try {
        const actorId = await requireDiscussionAuthor(injector);
        const { writeTargetId, readScope } = await requestBusinesses(injector);

        return await injector
          .get(DiscussionsProvider)
          .removeDiscussionMessage({ messageId, actorId, writeTargetId, readScope });
      } catch (error) {
        throw errorSimplifier('Failed to remove the message', error);
      }
    },
  },
  Discussion: {
    id: discussion => discussion.id,
    kind: discussion => discussionKindFromDb(discussion.kind),
    isOpen: discussion => isDiscussionOpen(discussion),
    onCharge: (discussion, _args, { injector }) => chargeById(injector, discussion.charge_id),
    onDocument: async (discussion, _args, { injector }) => {
      if (!discussion.document_id) {
        return null;
      }
      const document = await injector
        .get(DocumentsProvider)
        .getDocumentsByIdLoader.load(discussion.document_id);
      return document ?? null;
    },
    onTransaction: discussion => discussion.transaction_id,
    charge: async (discussion, _args, { injector }) =>
      chargeById(injector, await shownOnChargeId(injector, discussion)),
    removedItemLabel: discussion => discussion.removed_item_label,
    createdAt: discussion => discussion.created_at,
    startedBy: async (discussion, _args, { injector }) => {
      // The first message is the starter's, written with the discussion in one transaction, and
      // its stored name outlives the membership.
      const [first] = await injector
        .get(DiscussionsProvider)
        .getMessagesByDiscussionIdLoader.load(discussion.id);
      if (!first) {
        throw new GraphQLError(`Discussion ID="${discussion.id}" has no messages`);
      }
      return discussionPerson(injector, {
        userId: discussion.started_by,
        storedName: first.author_name,
        businessId: discussion.owner_id,
      });
    },
    resolvedAt: discussion => discussion.resolved_at,
    resolvedBy: async (discussion, _args, { injector }) => {
      if (!discussion.resolved_by) {
        return null;
      }
      return discussionPerson(injector, {
        userId: discussion.resolved_by,
        // set together with resolved_by (a CHECK of the table)
        storedName: discussion.resolved_by_name ?? UNKNOWN_MEMBER_NAME,
        businessId: discussion.owner_id,
      });
    },
    canChangeKind: async (discussion, _args, context) => {
      // setDiscussionKind is closed to assistants, so it is never open through one
      if (isAssistantRequest(context)) {
        return false;
      }
      return canChangeDiscussionKind(discussion, await getActingUserId(context.injector));
    },
    messages: (discussion, _args, { injector }) =>
      injector.get(DiscussionsProvider).getMessagesByDiscussionIdLoader.load(discussion.id),
  },
  DiscussionMessage: {
    id: message => message.id,
    content: (message, _args, context) =>
      visibleMessageContent(message, isAssistantRequest(context)),
    contentState: (message, _args, context) =>
      messageContentState(message, isAssistantRequest(context)),
    createdAt: message => message.created_at,
    author: (message, _args, { injector }) =>
      discussionPerson(injector, {
        userId: message.author_id,
        storedName: message.author_name,
        businessId: message.owner_id,
      }),
    byAssistant: message => message.agent_client !== null,
    editedAt: message => message.edited_at,
    removedAt: message => message.removed_at,
    isMine: async (message, _args, context) => {
      // editing and removing are closed to assistants, so they are never offered through one
      if (isAssistantRequest(context)) {
        return false;
      }
      return canEditDiscussionMessage(message, await getActingUserId(context.injector));
    },
  },
  BankDepositCharge: commonChargeFields,
  BusinessTripCharge: commonChargeFields,
  CommonCharge: commonChargeFields,
  ConversionCharge: commonChargeFields,
  CreditcardBankCharge: commonChargeFields,
  DividendCharge: commonChargeFields,
  FinancialCharge: commonChargeFields,
  ForeignSecuritiesCharge: commonChargeFields,
  InternalTransferCharge: commonChargeFields,
  MonthlyVatCharge: commonChargeFields,
  SalaryCharge: commonChargeFields,
  CreditInvoice: commonDocumentFields,
  Invoice: commonDocumentFields,
  InvoiceReceipt: commonDocumentFields,
  OtherDocument: commonDocumentFields,
  Proforma: commonDocumentFields,
  Receipt: commonDocumentFields,
  Unprocessed: commonDocumentFields,
  CommonTransaction: commonTransactionFields,
  ConversionTransaction: commonTransactionFields,
};
