/**
 * Matching the beneficiary of an outgoing bank transfer (from the bank's transfer order) to a
 * business in the directory.
 *
 * The bank statement row of a foreign transfer carries only the free-text reference typed when it
 * was sent, which says nothing reliable about who was paid. The transfer order does: the
 * beneficiary's name as the bank holds it, and their account (IBAN) and saved-beneficiary id. In
 * order of strength:
 *
 * 0. Saved beneficiary — the business a person (or an earlier run of the automations) set on
 *    the account's saved beneficiary the transfer was sent to. It is the one place that says it
 *    outright, and it holds for the very first transfer to that beneficiary.
 * 1. History — an earlier transfer to the same account (IBAN), saved beneficiary, or beneficiary
 *    name whose transaction a person already assigned a counterparty to. That is what the user
 *    decided, and it survives a business renamed in the directory or a beneficiary name the bank
 *    transliterated (`Rechtsanwaelte` for `Rechtsanwälte`).
 * 2. Name — the business whose name (or Hebrew name) is the beneficiary's name, once both are
 *    normalized: case, accents and German umlauts folded, punctuation and legal-form suffixes
 *    (`Inc.`, `GmbH`, `PartG mbB`, ...) dropped.
 * 3. Phrase — a business suggestion phrase found in the beneficiary's name, as whole words.
 *
 * Each step suggests a business only when exactly one business fits it: an ambiguous step is
 * skipped, never guessed.
 */

export type TransferBeneficiary = {
  name: string | null;
  /** The beneficiary's account at their bank: an IBAN, or a local account number */
  account: string | null;
  /** The beneficiary's id in the sending account's saved-beneficiaries list */
  beneficiaryId: string | null;
};

/** An earlier transfer order whose transaction has a counterparty. */
export type BeneficiaryHistoryEntry = {
  beneficiary_name: string | null;
  beneficiary_account: string | null;
  beneficiary_id: string | null;
  business_id: string | null;
};

/** A saved beneficiary of the sending account that has a business set. */
export type SavedBeneficiaryBusiness = {
  beneficiary_id: string;
  beneficiary_account: string | null;
  business_id: string;
};

/** The saved beneficiaries that have a business, typed as such. */
export function withBusiness(
  rows: readonly {
    beneficiary_id: string;
    beneficiary_account: string | null;
    business_id: string | null;
  }[],
): SavedBeneficiaryBusiness[] {
  return rows.flatMap(row => (row.business_id ? [{ ...row, business_id: row.business_id }] : []));
}

export type MatchableBusiness = {
  id: string;
  name: string | null;
  hebrew_name: string | null;
  suggestion_data: unknown;
};

export type BeneficiaryMatchReason =
  | 'SAVED_BENEFICIARY'
  | 'ACCOUNT_HISTORY'
  | 'SAVED_BENEFICIARY_HISTORY'
  | 'NAME_HISTORY'
  | 'NAME'
  | 'PHRASE';

export type BeneficiaryMatch = {
  businessId: string;
  reason: BeneficiaryMatchReason;
};

/**
 * Legal-form words that say what kind of entity a business is, not which one. Dropped from both
 * sides before names are compared, as banks and directories differ in which ones they keep.
 */
const LEGAL_FORM_WORDS = new Set([
  'ab',
  'ag',
  'aps',
  'as',
  'bv',
  'co',
  'company',
  'corp',
  'corporation',
  'doo',
  'ee',
  'gmbh',
  'ike',
  'inc',
  'incorporated',
  'kft',
  'kg',
  'limited',
  'llc',
  'llp',
  'lp',
  'ltd',
  'mbb',
  'mbh',
  'nv',
  'oe',
  'oy',
  'partg',
  'pc',
  'plc',
  'pllc',
  'pty',
  'sa',
  'sarl',
  'sas',
  'spa',
  'srl',
  'sro',
  'the',
  'ug',
]);

const UMLAUTS: Record<string, string> = {
  ä: 'ae',
  ö: 'oe',
  ü: 'ue',
  ß: 'ss',
  æ: 'ae',
  ø: 'oe',
  å: 'aa',
};

/** Lower-case words of a name, with accents folded and punctuation dropped. */
function nameWords(value: string): string[] {
  const folded = value
    .toLowerCase()
    .replace(/[äöüßæøå]/g, letter => UMLAUTS[letter] ?? letter)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/&/g, ' and ')
    // keep letters (any script, so Hebrew names compare too) and digits
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return folded ? folded.split(/\s+/) : [];
}

/**
 * A business or beneficiary name reduced for comparison: case, accents, punctuation and
 * legal-form words removed. Empty when nothing distinctive is left.
 */
export function normalizeBeneficiaryName(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return nameWords(value)
    .filter(word => !LEGAL_FORM_WORDS.has(word))
    .join(' ');
}

/** An account number as the bank prints it, with spacing and case removed. */
export function normalizeBeneficiaryAccount(value: string | null | undefined): string {
  return value ? value.replace(/[\s-]+/g, '').toUpperCase() : '';
}

function phrasesOf(suggestionData: unknown): { phrases: string[]; priority: number } {
  if (!suggestionData || typeof suggestionData !== 'object') {
    return { phrases: [], priority: 0 };
  }
  const data = suggestionData as { phrases?: unknown; priority?: unknown };
  const phrases = Array.isArray(data.phrases)
    ? data.phrases.filter((phrase): phrase is string => typeof phrase === 'string')
    : [];
  const priority = typeof data.priority === 'number' ? data.priority : 0;
  return { phrases, priority };
}

/** A bank id without the leading zeros some of its responses pad it with. */
export function normalizeBeneficiaryId(value: string | null | undefined): string | null {
  const trimmed = value?.trim().replace(/^0+(?=.)/, '');
  return trimmed || null;
}

/** The single business id in the list, or null when there are none or several. */
function single(ids: Iterable<string | null>): string | null {
  const unique = new Set([...ids].filter((id): id is string => !!id));
  return unique.size === 1 ? unique.values().next().value! : null;
}

/** The business the beneficiary of a transfer order is, when exactly one fits. */
export function matchBusinessByBeneficiary(
  beneficiary: TransferBeneficiary,
  history: readonly BeneficiaryHistoryEntry[],
  businesses: readonly MatchableBusiness[],
  savedBeneficiaries: readonly SavedBeneficiaryBusiness[] = [],
): BeneficiaryMatch | null {
  const account = normalizeBeneficiaryAccount(beneficiary.account);
  const beneficiaryId = normalizeBeneficiaryId(beneficiary.beneficiaryId);

  // The saved beneficiary the transfer names, else the one saved with the same account
  const saved = beneficiaryId
    ? savedBeneficiaries.filter(
        entry => normalizeBeneficiaryId(entry.beneficiary_id) === beneficiaryId,
      )
    : [];
  const savedByAccount =
    saved.length === 0 && account
      ? savedBeneficiaries.filter(
          entry => normalizeBeneficiaryAccount(entry.beneficiary_account) === account,
        )
      : [];
  const bySavedBeneficiary = single([...saved, ...savedByAccount].map(entry => entry.business_id));
  if (bySavedBeneficiary) {
    return { businessId: bySavedBeneficiary, reason: 'SAVED_BENEFICIARY' };
  }

  if (account) {
    const businessId = single(
      history
        .filter(entry => normalizeBeneficiaryAccount(entry.beneficiary_account) === account)
        .map(entry => entry.business_id),
    );
    if (businessId) {
      return { businessId, reason: 'ACCOUNT_HISTORY' };
    }
  }

  if (beneficiaryId) {
    const businessId = single(
      history
        .filter(entry => normalizeBeneficiaryId(entry.beneficiary_id) === beneficiaryId)
        .map(entry => entry.business_id),
    );
    if (businessId) {
      return { businessId, reason: 'SAVED_BENEFICIARY_HISTORY' };
    }
  }

  const name = normalizeBeneficiaryName(beneficiary.name);
  if (!name) {
    return null;
  }

  const byNameHistory = single(
    history
      .filter(entry => normalizeBeneficiaryName(entry.beneficiary_name) === name)
      .map(entry => entry.business_id),
  );
  if (byNameHistory) {
    return { businessId: byNameHistory, reason: 'NAME_HISTORY' };
  }

  const byName = single(
    businesses
      .filter(
        business =>
          normalizeBeneficiaryName(business.name) === name ||
          normalizeBeneficiaryName(business.hebrew_name) === name,
      )
      .map(business => business.id),
  );
  if (byName) {
    return { businessId: byName, reason: 'NAME' };
  }

  // Whole-word containment, so a short phrase never matches inside another word
  const paddedName = ` ${name} `;
  let bestPriority = Number.NEGATIVE_INFINITY;
  let phraseMatches: string[] = [];
  for (const business of businesses) {
    const { phrases, priority } = phrasesOf(business.suggestion_data);
    const matches = phrases.some(phrase => {
      const normalized = normalizeBeneficiaryName(phrase);
      return normalized.length >= 3 && paddedName.includes(` ${normalized} `);
    });
    if (!matches) {
      continue;
    }
    if (priority > bestPriority) {
      bestPriority = priority;
      phraseMatches = [business.id];
    } else if (priority === bestPriority) {
      phraseMatches.push(business.id);
    }
  }
  const byPhrase = single(phraseMatches);
  return byPhrase ? { businessId: byPhrase, reason: 'PHRASE' } : null;
}
