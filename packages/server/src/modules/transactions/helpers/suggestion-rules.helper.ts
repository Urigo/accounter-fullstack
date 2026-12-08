import {
  suggestionDataSchema,
  type SuggestionTransactionRule,
} from '../../financial-entities/helpers/business-suggestion-data-schema.helper.js';

/** What the suggestion phrases and rules of a business are matched against. */
export type SuggestionMatchTransaction = {
  /** The bank's description of the transaction, trimmed */
  description: string;
  /** Signed: negative for money that left the account */
  amount: number;
  /** Where the transaction came from, e.g. POALIM, ETHERSCAN */
  sourceOrigin: string | null;
};

export type BusinessWithSuggestionData = {
  id: string;
  suggestion_data: unknown;
};

type Candidate = {
  businessId: string;
  priority: number;
  /** How many conditions must hold: a more specific candidate wins a priority tie */
  conditions: number;
  matches: (transaction: SuggestionMatchTransaction) => boolean;
};

/** Whether every condition the rule sets holds for the transaction. */
export function transactionRuleMatches(
  rule: SuggestionTransactionRule,
  transaction: SuggestionMatchTransaction,
): boolean {
  if (rule.phrases?.some(phrase => !transaction.description.includes(phrase))) {
    return false;
  }
  // amounts are compared to the cent, as the bank rounds them
  if (rule.amount !== undefined && Math.abs(rule.amount - transaction.amount) >= 0.005) {
    return false;
  }
  if (rule.sourceOrigin !== undefined && rule.sourceOrigin !== transaction.sourceOrigin) {
    return false;
  }
  if (rule.direction === 'INCOME' && transaction.amount <= 0) {
    return false;
  }
  if (rule.direction === 'EXPENSE' && transaction.amount >= 0) {
    return false;
  }
  return true;
}

function conditionCount(rule: SuggestionTransactionRule): number {
  return (
    (rule.phrases?.length ?? 0) +
    (rule.amount === undefined ? 0 : 1) +
    (rule.sourceOrigin === undefined ? 0 : 1) +
    (rule.direction === undefined ? 0 : 1)
  );
}

/**
 * The business whose suggestion data fits the transaction, by its phrases (one of them is in the
 * description) or its transaction rules (all of a rule's conditions hold). The highest priority
 * wins; between equal priorities, the candidate with more conditions, then the business listed
 * first. Null when nothing fits. Businesses whose suggestion data does not parse are skipped.
 */
export function matchBusinessBySuggestions(
  transaction: SuggestionMatchTransaction,
  businesses: readonly BusinessWithSuggestionData[],
): string | null {
  const candidates: Candidate[] = [];
  for (const business of businesses) {
    const { data, success } = suggestionDataSchema.safeParse(business.suggestion_data);
    if (!success) continue;
    const priority = data.priority ?? 0;
    for (const phrase of data.phrases ?? []) {
      if (!phrase) continue;
      candidates.push({
        businessId: business.id,
        priority,
        conditions: 1,
        matches: ({ description }) => description.includes(phrase),
      });
    }
    for (const rule of data.transactionRules ?? []) {
      candidates.push({
        businessId: business.id,
        priority,
        conditions: conditionCount(rule),
        matches: transaction => transactionRuleMatches(rule, transaction),
      });
    }
  }

  // Array.prototype.sort is stable: equal candidates keep the order of the businesses
  candidates.sort((a, b) => b.priority - a.priority || b.conditions - a.conditions);
  return candidates.find(candidate => candidate.matches(transaction))?.businessId ?? null;
}
