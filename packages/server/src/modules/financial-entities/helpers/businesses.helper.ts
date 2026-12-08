import type {
  SuggestionsEmailListenerConfigInput,
  UpdateBusinessInput,
} from '../../../__generated__/types.js';
import {
  normalizeSuggestionListData,
  suggestionDataSchema,
} from '../helpers/business-suggestion-data-schema.helper.js';
import type { Json, SuggestionData } from '../types.js';

function mergeEmailListenerConfig(
  currentConfig: NonNullable<SuggestionData['emailListener']>,
  newConfig: SuggestionsEmailListenerConfigInput,
  merge: boolean = false,
): NonNullable<SuggestionData['emailListener']> {
  const newInternalEmailLinks = newConfig.internalEmailLinks
    ? [...newConfig.internalEmailLinks]
    : undefined;
  const currentInternalEmailLinks = currentConfig.internalEmailLinks;
  const internalEmailLinks = merge
    ? Array.from(new Set([...(currentInternalEmailLinks ?? []), ...(newInternalEmailLinks ?? [])]))
    : (newInternalEmailLinks ?? currentInternalEmailLinks);

  const emailBody = newConfig.emailBody ?? currentConfig.emailBody;

  const newAttachments = newConfig.attachments ? [...newConfig.attachments] : undefined;
  const currentAttachments = currentConfig.attachments;
  const attachments = merge
    ? Array.from(new Set([...(currentAttachments ?? []), ...(newAttachments ?? [])]))
    : (newAttachments ?? currentAttachments);

  return {
    internalEmailLinks,
    emailBody,
    attachments,
  };
}

export function updateSuggestions(
  newSuggestions: NonNullable<UpdateBusinessInput['suggestions']>,
  currentSuggestions?: Json,
  merge = false,
): SuggestionData {
  let currentSuggestionData: SuggestionData = {};
  if (currentSuggestions && typeof currentSuggestions === 'object') {
    const parsed = suggestionDataSchema.safeParse(currentSuggestions);
    if (parsed.success) {
      currentSuggestionData = parsed.data;
    } else {
      console.error('Failed to parse current business suggestions:', parsed.error);
      throw new Error('Invalid current business suggestions format');
    }
  }

  const currentTags = currentSuggestionData.tags ?? [];
  const newTags = newSuggestions.tags?.map(tag => tag.id) ?? currentTags;
  const tags = merge ? Array.from(new Set([...currentTags, ...newTags])) : newTags;

  const currentPhrases = currentSuggestionData.phrases ?? [];
  const newPhrases = newSuggestions.phrases ?? currentPhrases;
  const phrases = merge ? [...currentPhrases, ...newPhrases] : newPhrases;

  const currentEmails = currentSuggestionData.emails ?? [];
  const newEmails = newSuggestions.emails ?? currentEmails;
  const emails = merge ? [...currentEmails, ...newEmails] : newEmails;

  const currentEmailListener = currentSuggestionData.emailListener ?? undefined;
  const newEmailListener = newSuggestions.emailListener ?? undefined;
  const emailListener =
    currentEmailListener && newEmailListener
      ? mergeEmailListenerConfig(currentEmailListener, newEmailListener, merge)
      : (newEmailListener ?? currentEmailListener);

  const description = newSuggestions.description ?? currentSuggestionData.description;

  const priority = newSuggestions.priority ?? currentSuggestionData.priority;

  const currentTransactionRules = currentSuggestionData.transactionRules ?? [];
  const newTransactionRules = newSuggestions.transactionRules?.map(rule => ({
    phrases: rule.phrases?.length ? [...rule.phrases] : undefined,
    amount: rule.amount ?? undefined,
    sourceOrigin: rule.sourceOrigin ?? undefined,
    direction: rule.direction ?? undefined,
  }));
  const transactionRules = merge
    ? [...currentTransactionRules, ...(newTransactionRules ?? [])]
    : (newTransactionRules ?? currentTransactionRules);

  const {
    data: updatedSuggestions,
    success,
    error,
  } = suggestionDataSchema.safeParse({
    tags,
    phrases,
    description,
    emails,
    emailListener,
    // not editable here: kept as it is
    emailIngestion: currentSuggestionData.emailIngestion,
    priority,
    transactionRules: transactionRules.length > 0 ? transactionRules : undefined,
  });
  if (!success) {
    console.error('Failed to parse business suggestions:', error);
    throw new Error('Invalid business suggestions format');
  }

  return normalizeSuggestionListData(updatedSuggestions);
}
