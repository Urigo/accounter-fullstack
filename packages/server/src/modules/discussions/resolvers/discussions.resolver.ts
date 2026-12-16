import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { agentClientOfContext } from '../../agent/helpers/agent-feedback.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  authorNameOf,
  discussionKindFromDb,
  discussionKindToDb,
  isAssistantRequest,
  isDiscussionOpen,
  messageContentState,
  requestBusinesses,
  requireDiscussionAuthor,
  validateDiscussionContent,
  validateDiscussionItem,
  visibleMessageContent,
} from '../helpers/discussions.helper.js';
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
};

export const discussionsResolvers: DiscussionsModule.Resolvers = {
  Mutation: {
    startDiscussion: async (_, { input }, context) => {
      const { injector } = context;
      try {
        const authorId = await requireDiscussionAuthor(injector);
        const item = validateDiscussionItem(input.item);
        const content = validateDiscussionContent(input.content);
        const { writeTargetId, readScope } = await requestBusinesses(injector);
        // Looked up before the transaction opens: it may call Auth0. The item must belong to the
        // write target, so that is the business the author is named in.
        const authorName = await authorNameOf(injector, authorId, writeTargetId);

        return await injector.get(DiscussionsProvider).startDiscussion({
          item,
          kind: discussionKindToDb(input.kind),
          content,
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
      return { userId: discussion.started_by, name: first.author_name };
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
    author: message => ({ userId: message.author_id, name: message.author_name }),
    byAssistant: message => message.agent_client !== null,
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
};
