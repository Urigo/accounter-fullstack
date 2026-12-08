import { GraphQLError } from 'graphql';
import type {
  EmailIngestionSenderTagRuleResolvers,
  MutationResolvers,
  QueryResolvers,
} from '../../../__generated__/types.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { TagsProvider } from '../../tags/providers/tags.provider.js';
import { normalizeSenderRuleEmail } from '../helpers/email-ingestion-classify.helper.js';
import { EmailIngestionSenderTagRulesProvider } from '../providers/email-ingestion-sender-tag-rules.provider.js';

const emailIngestionSenderTagRules: QueryResolvers['emailIngestionSenderTagRules'] = async (
  _parent,
  { businessId },
  { injector },
) => {
  const scope = await injector
    .get(ScopeProvider)
    .getReadScope(businessId ? [businessId] : undefined);
  return injector.get(EmailIngestionSenderTagRulesProvider).listRules(scope);
};

const createEmailIngestionSenderTagRule: MutationResolvers['createEmailIngestionSenderTagRule'] =
  async (_parent, { input }, { injector }) => {
    // Validate the caller may write to the target business (throws if out of scope).
    const ownerId = await injector.get(ScopeProvider).resolveWriteTarget(input.businessId);

    const senderEmail = normalizeSenderRuleEmail(input.senderEmail);
    if (!senderEmail) {
      return {
        __typename: 'CommonError',
        message: `"${input.senderEmail}" is not an email address`,
      };
    }

    try {
      const result = await injector
        .get(EmailIngestionSenderTagRulesProvider)
        .createRule({ ownerId, senderEmail, tagId: input.tagId });
      if (!result.success) {
        return { __typename: 'CommonError', message: result.message };
      }
      return { __typename: 'EmailIngestionSenderTagRule', ...result.rule };
    } catch (err) {
      throw new GraphQLError('Failed to create sender tag rule', {
        extensions: { code: 'INTERNAL_SERVER_ERROR', cause: err },
      });
    }
  };

const setEmailIngestionSenderTagRuleActive: MutationResolvers['setEmailIngestionSenderTagRuleActive'] =
  async (_parent, { id, isActive }, { injector }) => {
    try {
      // RLS scopes the UPDATE to the caller's own rows, so a rule of another business
      // or an unknown id yields no row, reported as "not found or not authorized".
      const result = await injector
        .get(EmailIngestionSenderTagRulesProvider)
        .setRuleActive(id, isActive);
      if (!result.success) {
        return { __typename: 'CommonError', message: result.message };
      }
      return { __typename: 'EmailIngestionSenderTagRule', ...result.rule };
    } catch (err) {
      throw new GraphQLError('Failed to update sender tag rule', {
        extensions: { code: 'INTERNAL_SERVER_ERROR', cause: err },
      });
    }
  };

const deleteEmailIngestionSenderTagRule: MutationResolvers['deleteEmailIngestionSenderTagRule'] =
  async (_parent, { id }, { injector }) => {
    try {
      return await injector.get(EmailIngestionSenderTagRulesProvider).deleteRule(id);
    } catch (err) {
      throw new GraphQLError('Failed to delete sender tag rule', {
        extensions: { code: 'INTERNAL_SERVER_ERROR', cause: err },
      });
    }
  };

const EmailIngestionSenderTagRule: EmailIngestionSenderTagRuleResolvers = {
  id: rule => rule.id,
  ownerId: rule => rule.owner_id,
  senderEmail: rule => rule.sender_email,
  tag: async (rule, _args, { injector }) => {
    const tag = await injector.get(TagsProvider).getTagByIDLoader.load(rule.tag_id);
    if (!tag) {
      throw new GraphQLError(`Tag ID="${rule.tag_id}" not found`);
    }
    return tag;
  },
  isActive: rule => rule.is_active,
  createdAt: rule => rule.created_at.toISOString(),
  updatedAt: rule => rule.updated_at.toISOString(),
};

export const emailIngestionSenderTagRulesResolver = {
  Query: {
    emailIngestionSenderTagRules,
  },
  Mutation: {
    createEmailIngestionSenderTagRule,
    setEmailIngestionSenderTagRuleActive,
    deleteEmailIngestionSenderTagRule,
  },
  EmailIngestionSenderTagRule,
};
