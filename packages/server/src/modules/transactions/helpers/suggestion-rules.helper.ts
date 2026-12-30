import type { SuggestionTransactionRule } from '../../financial-entities/helpers/business-suggestion-data-schema.helper.js';
import {
  getParsedSuggestionData,
  type BusinessWithSuggestionData,
} from '../../financial-entities/helpers/parsed-suggestion-data.helper.js';

/** What the suggestion phrases and rules of a business are matched against. */
export type SuggestionMatchTransaction = {
  /** The bank's description of the transaction, trimmed */
  description: string;
  /** Signed: negative for money that left the account */
  amount: number;
  /** Where the transaction came from, e.g. POALIM, ETHERSCAN */
  sourceOrigin: string | null;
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

// Keyed by the request's cached business list, so the candidates are built and sorted once per
// request and not once per transaction
const candidatesByBusinesses = new WeakMap<
  readonly BusinessWithSuggestionData[],
  readonly Candidate[]
>();

/** Every phrase and transaction rule of the businesses, in the order they are tried. */
function getCandidates(businesses: readonly BusinessWithSuggestionData[]): readonly Candidate[] {
  const cached = candidatesByBusinesses.get(businesses);
  if (cached) {
    return cached;
  }
  const candidates: Candidate[] = [];
  for (const { businessId, result } of getParsedSuggestionData(businesses)) {
    if (!result.success) continue;
    const { phrases = [], transactionRules = [], priority = 0 } = result.data;
    for (const phrase of phrases) {
      if (!phrase) continue;
      candidates.push({
        businessId,
        priority,
        conditions: 1,
        matches: ({ description }) => description.includes(phrase),
      });
    }
    for (const rule of transactionRules) {
      candidates.push({
        businessId,
        priority,
        conditions: conditionCount(rule),
        matches: transaction => transactionRuleMatches(rule, transaction),
      });
    }
  }
  // Array.prototype.sort is stable: equal candidates keep the order of the businesses
  candidates.sort((a, b) => b.priority - a.priority || b.conditions - a.conditions);
  candidatesByBusinesses.set(businesses, candidates);
  return candidates;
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
  return (
    getCandidates(businesses).find(candidate => candidate.matches(transaction))?.businessId ?? null
  );
}
