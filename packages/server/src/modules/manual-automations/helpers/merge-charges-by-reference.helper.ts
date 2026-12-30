import { normalizeNumericReference } from '../../../shared/helpers/numeric-reference.js';
import { differenceInTimelessDays } from '../../../shared/helpers/timeless-date.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import type { IGetReferenceMergeCandidatesResult } from '../types.js';

const WIDE_DATE_DIFF_DAYS = 30;
const ACCEPTABLE_DATE_DIFF_DAYS = 1;
const MIN_DESCRIPTION_LENGTH = 5;
const REPEATED_PAYMENT_MIN_DAYS = 7;
const AMOUNT_EPSILON = 0.01;
const WIDE_WINDOW_SAME_DIRECTION_MAX_RELATIVE_AMOUNT_DIFF = 0.05;
const FEE_ASSOCIATION_MAX_DAYS = 7;
const AUXILIARY_COMPONENT_MAX_RATIO = 0.02;
const RECURRING_PAYMENT_MAX_RELATIVE_AMOUNT_DIFF = 0.1;
const EMBEDDED_REFERENCE_MIN_DIGITS = 8;
const OTSAR_HAHAYAL_BANK_ORIGIN = 'OTSAR_HAHAYAL';
const OTSAR_HAHAYAL_CREDIT_CARD_ORIGIN = 'OTSAR_HAHAYAL_CREDIT_CARD';

type CandidateWithCharge = {
  transaction: IGetReferenceMergeCandidatesResult;
  charge: IGetChargesByIdsResult;
};

type ChargeMatchGroup = {
  charge: IGetChargesByIdsResult;
  transactions: IGetReferenceMergeCandidatesResult[];
};

export type TransactionCounterparty = {
  transactionId: string;
  businessId: string;
};

export type MergeChargePlan = {
  reference: string;
  baseChargeId: string;
  chargeIdsToMerge: string[];
  /** Counterparties to set together with the merge, for the steps that work them out */
  counterparties?: TransactionCounterparty[];
};

type BuildMergeChargePlanParams = {
  candidates: readonly IGetReferenceMergeCandidatesResult[];
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>;
};

type BuildMergeChargePlanResult = {
  plans: MergeChargePlan[];
  errors: string[];
};

export function buildMergeChargesByTransactionReferencePlan({
  candidates,
  chargeById,
}: BuildMergeChargePlanParams): BuildMergeChargePlanResult {
  const errors: string[] = [];
  const referenceMap = groupCandidatesByReference({ candidates, chargeById, errors });
  const rawPlans: MergeChargePlan[] = [];

  for (const [reference, referenceCandidates] of referenceMap.entries()) {
    const clusters = getConnectedCandidateClusters(referenceCandidates);

    for (const cluster of clusters) {
      const plan = buildClusterMergePlan(reference, cluster);
      if (plan) {
        rawPlans.push(plan);
      }
    }
  }

  const { plans, errors: conflictErrors } = consolidateMergePlans(rawPlans);

  return {
    plans,
    errors: [...errors, ...conflictErrors],
  };
}

function groupCandidatesByReference({
  candidates,
  chargeById,
  errors,
}: {
  candidates: readonly IGetReferenceMergeCandidatesResult[];
  chargeById: ReadonlyMap<string, IGetChargesByIdsResult>;
  errors: string[];
}) {
  const referenceMap = new Map<string, CandidateWithCharge[]>();

  for (const candidate of candidates) {
    const sourceReference = candidate.source_reference?.trim();
    if (!sourceReference) {
      errors.push(`Skipping transaction ID=${candidate.id}: reference is missing`);
      continue;
    }

    const charge = chargeById.get(candidate.charge_id);
    if (!charge) {
      errors.push(
        `Skipping transaction ID=${candidate.id}: charge ${candidate.charge_id} not found`,
      );
      continue;
    }

    if (!hasOtsarHahayalEventReference(candidate, sourceReference)) {
      continue;
    }

    const references = getCandidateReferenceKeys(candidate, charge, sourceReference);
    for (const reference of references) {
      if (!referenceMap.has(reference)) {
        referenceMap.set(reference, []);
      }

      referenceMap.get(reference)?.push({ transaction: candidate, charge });
    }
  }

  return referenceMap;
}

function getCandidateReferenceKeys(
  candidate: IGetReferenceMergeCandidatesResult,
  charge: IGetChargesByIdsResult,
  sourceReference: string,
) {
  const references = new Set<string>([sourceReference]);

  if (isOtsarHahayalCandidate(candidate)) {
    return references;
  }

  const normalizedSourceReference = normalizeNumericReference(sourceReference);
  if (normalizedSourceReference) {
    references.add(normalizedSourceReference);
  }

  if (isForeignSecuritiesAliasCandidate(candidate, charge)) {
    for (const embeddedReference of getEmbeddedReferenceAliases(candidate)) {
      references.add(embeddedReference);
    }
  }

  return references;
}

function isForeignSecuritiesAliasCandidate(
  candidate: IGetReferenceMergeCandidatesResult,
  charge: IGetChargesByIdsResult,
) {
  return candidate.source_origin === 'POALIM' && isForeignSecuritiesCandidate(candidate, charge);
}

function isForeignSecuritiesCandidate(
  candidate: IGetReferenceMergeCandidatesResult,
  charge: IGetChargesByIdsResult,
) {
  if (charge.type === 'FOREIGN_SECURITIES') {
    return true;
  }

  return hasSecuritiesDescription(candidate.source_description);
}

/** Whether a Poalim description names the bank's foreign securities system (FSEC, or ניע"ז). */
function hasSecuritiesDescription(description: string | null) {
  const normalizedSourceDescription = normalizeDescription(description);
  if (!normalizedSourceDescription) {
    return false;
  }

  const normalizedWithoutQuotes = normalizedSourceDescription.replace(/["'׳״]/g, '');

  return normalizedSourceDescription.includes('fsec') || normalizedWithoutQuotes.includes('ניעז');
}

function getEmbeddedReferenceAliases(candidate: IGetReferenceMergeCandidatesResult) {
  const references = new Set<string>();
  const descriptions = [candidate.source_description, candidate.origin_user_description];

  for (const description of descriptions) {
    if (!description) {
      continue;
    }

    const numericRuns = description.match(/\d+/g) ?? [];
    for (const numericRun of numericRuns) {
      if (numericRun.length < EMBEDDED_REFERENCE_MIN_DIGITS || !numericRun.startsWith('0')) {
        continue;
      }

      const normalizedReference = normalizeNumericReference(numericRun);
      if (normalizedReference) {
        references.add(normalizedReference);
      }
    }
  }

  return references;
}

function getConnectedCandidateClusters(candidates: CandidateWithCharge[]): CandidateWithCharge[][] {
  if (candidates.length <= 1) {
    return [candidates];
  }

  const neighbors = new Map<number, Set<number>>();
  for (let index = 0; index < candidates.length; index++) {
    neighbors.set(index, new Set<number>());
  }

  for (let left = 0; left < candidates.length; left++) {
    for (let right = left + 1; right < candidates.length; right++) {
      if (isPotentialMatch(candidates[left], candidates[right])) {
        neighbors.get(left)?.add(right);
        neighbors.get(right)?.add(left);
      }
    }
  }

  const clusters: CandidateWithCharge[][] = [];
  const visited = new Set<number>();

  for (let start = 0; start < candidates.length; start++) {
    if (visited.has(start)) {
      continue;
    }

    const stack = [start];
    const cluster: CandidateWithCharge[] = [];

    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined || visited.has(current)) {
        continue;
      }

      visited.add(current);
      cluster.push(candidates[current]);

      for (const neighbor of neighbors.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          stack.push(neighbor);
        }
      }
    }

    clusters.push(cluster);
  }

  return clusters;
}

function isPotentialMatch(left: CandidateWithCharge, right: CandidateWithCharge) {
  if (isOtsarHahayalCandidate(left.transaction) || isOtsarHahayalCandidate(right.transaction)) {
    return isOtsarHahayalMatch(left.transaction, right.transaction);
  }

  if (isCrossConversionBoundary(left, right)) {
    return false;
  }

  if (isForeignSecuritiesCrossReferencePair(left, right)) {
    const isSameEventDate = left.transaction.event_date === right.transaction.event_date;

    if (!isSameEventDate) {
      return false;
    }
  }

  if (isDifferentSecuritiesMovement(left, right)) {
    return false;
  }

  const isBothConversion = isConversionCandidate(left) && isConversionCandidate(right);

  const leftTransaction = left.transaction;
  const rightTransaction = right.transaction;

  const diffInDays = Math.abs(
    differenceInTimelessDays(leftTransaction.event_date, rightTransaction.event_date),
  );

  if (leftTransaction.is_fee && rightTransaction.is_fee && diffInDays > ACCEPTABLE_DATE_DIFF_DAYS) {
    return false;
  }

  if (isLikelyDistinctSameReferencePayment(leftTransaction, rightTransaction)) {
    return false;
  }

  if (diffInDays <= ACCEPTABLE_DATE_DIFF_DAYS) {
    return true;
  }

  if (isBothConversion) {
    return false;
  }

  const isWithinWideRange = diffInDays <= WIDE_DATE_DIFF_DAYS;
  if (!isWithinWideRange) {
    return false;
  }

  if (isFeeAssociationMatch(leftTransaction, rightTransaction, diffInDays)) {
    return true;
  }

  const sourceDescriptionMatches = descriptionsMatch(
    leftTransaction.source_description,
    rightTransaction.source_description,
  );
  const originDescriptionMatches = descriptionsMatch(
    leftTransaction.origin_user_description,
    rightTransaction.origin_user_description,
  );

  const hasTextMatch = sourceDescriptionMatches || originDescriptionMatches;
  if (!hasTextMatch) {
    return false;
  }

  if (isLikelyRecurringPayment(leftTransaction, rightTransaction, diffInDays)) {
    return false;
  }

  return true;
}

function isOtsarHahayalCandidate(candidate: IGetReferenceMergeCandidatesResult) {
  return (
    candidate.source_origin === OTSAR_HAHAYAL_BANK_ORIGIN ||
    candidate.source_origin === OTSAR_HAHAYAL_CREDIT_CARD_ORIGIN
  );
}

/**
 * Whether an Otsar Hahayal row's reference can name one event. A card row carries the id of its
 * card as its reference, the same on every row of the card, so only the card's fees stay in, for
 * the fee and waiver rule of `isOtsarHahayalMatch`. A bank row with no reference of its own carries
 * zero.
 */
function hasOtsarHahayalEventReference(
  candidate: IGetReferenceMergeCandidatesResult,
  sourceReference: string,
) {
  if (candidate.source_origin === OTSAR_HAHAYAL_CREDIT_CARD_ORIGIN) {
    return candidate.is_fee;
  }

  if (candidate.source_origin === OTSAR_HAHAYAL_BANK_ORIGIN) {
    return !/^0+$/.test(sourceReference);
  }

  return true;
}

/**
 * Otsar Hahayal's own rule, in place of the Poalim one. At this bank a reference is not the number
 * of one event: the bank account reuses one for every payment to the same payee, every monthly fee
 * of a kind and every trade in a security, and a card row carries its card's id. So a shared
 * reference joins two rows only when the rows themselves show they are one event, on the same day:
 * on the bank account, a movement and a fee charged with it (a transfer and its commissions); on a
 * card, the card fee and the waiver that cancels it. Two movements never join, however alike.
 */
function isOtsarHahayalMatch(
  left: IGetReferenceMergeCandidatesResult,
  right: IGetReferenceMergeCandidatesResult,
) {
  if (left.source_origin !== right.source_origin || left.event_date !== right.event_date) {
    return false;
  }

  if (left.source_origin === OTSAR_HAHAYAL_CREDIT_CARD_ORIGIN) {
    return isFeeWithItsWaiver(left, right);
  }

  return left.is_fee || right.is_fee;
}

function isFeeWithItsWaiver(
  left: IGetReferenceMergeCandidatesResult,
  right: IGetReferenceMergeCandidatesResult,
) {
  if (!left.is_fee || !right.is_fee || left.currency !== right.currency) {
    return false;
  }

  const leftAmount = Number.parseFloat(left.amount);
  const rightAmount = Number.parseFloat(right.amount);
  if (!Number.isFinite(leftAmount) || !Number.isFinite(rightAmount)) {
    return false;
  }

  return (
    Math.abs(leftAmount) > AMOUNT_EPSILON && Math.abs(leftAmount + rightAmount) < AMOUNT_EPSILON
  );
}

/**
 * Whether an Otsar Hahayal cluster holds movements of more than one charge. Fees on a day can tie
 * two payments that share a payee's reference into one cluster, and nothing says which payment a
 * fee belongs to, so such a cluster is left for the user.
 */
function hasSeveralOtsarHahayalMovementCharges(chargeMatches: ChargeMatchGroup[]) {
  const movementCharges = chargeMatches.filter(match =>
    match.transactions.some(
      transaction => isOtsarHahayalCandidate(transaction) && !transaction.is_fee,
    ),
  );

  return movementCharges.length > 1;
}

type SecuritiesMovementKind = 'SALE' | 'PURCHASE_OR_PAYMENT';

// The bank words a purchase's cash row like a payment ("תשלומים"), so a purchase and a payment
// cannot be told apart by their descriptions. A sale can.
const SECURITIES_MOVEMENT_KINDS: ReadonlyArray<[SecuritiesMovementKind, readonly string[]]> = [
  ['SALE', ['מכירה', 'sell']],
  ['PURCHASE_OR_PAYMENT', ['קניה', 'קנייה', 'buy', 'תשלום', 'תשלומים', 'pymnt']],
];

/** Whether a Poalim securities row says it is a sale, or a purchase or payment; else null. */
function getSecuritiesMovementKind(description: string | null): SecuritiesMovementKind | null {
  const normalizedDescription = normalizeDescription(description);
  if (!normalizedDescription) {
    return null;
  }

  const kinds = SECURITIES_MOVEMENT_KINDS.filter(([, words]) =>
    words.some(word => normalizedDescription.includes(word)),
  );

  return kinds.length === 1 ? kinds[0][0] : null;
}

/**
 * Two securities rows of which one says it is a sale and the other a purchase or a payment, such
 * as the sale of a security and a dividend it paid on the same day. They can meet under one key, because a commission charged in
 * ILS carries the security's number as its reference and every row of the security embeds that
 * number. Each commission belongs with its own movement, so such a pair is never a match.
 */
function isDifferentSecuritiesMovement(left: CandidateWithCharge, right: CandidateWithCharge) {
  if (
    !isForeignSecuritiesAliasCandidate(left.transaction, left.charge) ||
    !isForeignSecuritiesAliasCandidate(right.transaction, right.charge)
  ) {
    return false;
  }

  const leftKind = getSecuritiesMovementKind(left.transaction.source_description);
  const rightKind = getSecuritiesMovementKind(right.transaction.source_description);

  return !!leftKind && !!rightKind && leftKind !== rightKind;
}

function isForeignSecuritiesCrossReferencePair(
  left: CandidateWithCharge,
  right: CandidateWithCharge,
) {
  const leftTransaction = left.transaction;
  const rightTransaction = right.transaction;

  if (leftTransaction.source_reference === rightTransaction.source_reference) {
    return false;
  }

  return (
    isForeignSecuritiesAliasCandidate(leftTransaction, left.charge) &&
    isForeignSecuritiesAliasCandidate(rightTransaction, right.charge)
  );
}

/**
 * A commission the bank charges on a securities trade in the trade's currency, out of the foreign
 * currency account. The import files such a row as a fee in a charge of type CONVERSION, because
 * the bank reports it under an activity code it shares with conversions. It belongs with its trade,
 * whose bank reference it carries, so it is not a conversion here whatever its charge's type.
 */
function isSecuritiesCommission(transaction: IGetReferenceMergeCandidatesResult) {
  return transaction.is_fee && hasSecuritiesDescription(transaction.source_description);
}

function isCrossConversionBoundary(left: CandidateWithCharge, right: CandidateWithCharge) {
  return isConversionCandidate(left) !== isConversionCandidate(right);
}

function isConversionCandidate(candidate: CandidateWithCharge) {
  if (isSecuritiesCommission(candidate.transaction)) {
    return false;
  }

  if (candidate.charge.type === 'CONVERSION') {
    return true;
  }

  const normalizedDescription = normalizeDescription(candidate.transaction.source_description);
  if (!normalizedDescription) {
    return false;
  }

  return (
    normalizedDescription.includes('conversion') ||
    normalizedDescription.includes('convert') ||
    normalizedDescription.includes('קונברסיה') ||
    normalizedDescription.includes('המרה') ||
    normalizedDescription.includes('המרת')
  );
}

/**
 * Whether the main (non-fee) legs of a conversion cluster, merged into one charge, can still book as
 * one conversion. The conversion ledger takes every leg paid out in one currency and every leg
 * received in another; a side in more than one currency, or both sides in the same currency, fails
 * it. Two conversions that share a bank reference, such as a USD to EUR conversion and the EUR
 * transfer it funded coming back as ILS, would merge into such a charge, so they stay apart. Legs
 * outside the cluster only add currencies, so a cluster that fails here fails for the whole charges
 * too.
 */
function mergesIntoOneConversion(cluster: CandidateWithCharge[]) {
  const paidOutCurrencies = new Set<string>();
  const receivedCurrencies = new Set<string>();

  for (const { transaction } of cluster) {
    if (transaction.is_fee) {
      continue;
    }

    const amount = Number.parseFloat(transaction.amount);
    (amount > 0 ? receivedCurrencies : paidOutCurrencies).add(transaction.currency);
  }

  if (paidOutCurrencies.size > 1 || receivedCurrencies.size > 1) {
    return false;
  }

  const [paidOutCurrency] = paidOutCurrencies;
  const [receivedCurrency] = receivedCurrencies;
  return !paidOutCurrency || paidOutCurrency !== receivedCurrency;
}

function isFeeAssociationMatch(
  left: IGetReferenceMergeCandidatesResult,
  right: IGetReferenceMergeCandidatesResult,
  diffInDays: number,
) {
  if (diffInDays > FEE_ASSOCIATION_MAX_DAYS) {
    return false;
  }

  return left.is_fee !== right.is_fee;
}

function isLikelyRecurringPayment(
  left: IGetReferenceMergeCandidatesResult,
  right: IGetReferenceMergeCandidatesResult,
  diffInDays: number,
) {
  if (!isLikelyRepeatedPaymentInterval(diffInDays)) {
    return false;
  }

  const leftAmount = Number.parseFloat(left.amount);
  const rightAmount = Number.parseFloat(right.amount);
  if (!Number.isFinite(leftAmount) || !Number.isFinite(rightAmount)) {
    return false;
  }

  if (Math.sign(leftAmount) !== Math.sign(rightAmount)) {
    return false;
  }

  const minMagnitude = Math.min(Math.abs(leftAmount), Math.abs(rightAmount));
  if (minMagnitude <= AMOUNT_EPSILON) {
    return false;
  }

  const relativeDiff = Math.abs(leftAmount - rightAmount) / minMagnitude;
  if (relativeDiff > RECURRING_PAYMENT_MAX_RELATIVE_AMOUNT_DIFF) {
    return false;
  }

  const leftSourceDescription = normalizeDescription(left.source_description);
  const rightSourceDescription = normalizeDescription(right.source_description);
  if (
    leftSourceDescription &&
    rightSourceDescription &&
    leftSourceDescription === rightSourceDescription
  ) {
    return true;
  }

  const leftOriginDescription = normalizeDescription(left.origin_user_description);
  const rightOriginDescription = normalizeDescription(right.origin_user_description);

  return !!(
    leftOriginDescription &&
    rightOriginDescription &&
    leftOriginDescription === rightOriginDescription
  );
}

function isLikelyDistinctSameReferencePayment(
  left: IGetReferenceMergeCandidatesResult,
  right: IGetReferenceMergeCandidatesResult,
) {
  const leftAmount = Number.parseFloat(left.amount);
  const rightAmount = Number.parseFloat(right.amount);
  if (!Number.isFinite(leftAmount) || !Number.isFinite(rightAmount)) {
    return false;
  }

  const leftIsFee = left.is_fee;
  const rightIsFee = right.is_fee;
  if (leftIsFee || rightIsFee) {
    return false;
  }

  const isSameDirection = Math.sign(leftAmount) === Math.sign(rightAmount);
  if (
    !isSameDirection ||
    Math.abs(leftAmount) <= AMOUNT_EPSILON ||
    Math.abs(rightAmount) <= AMOUNT_EPSILON
  ) {
    return false;
  }

  const absoluteDiff = Math.abs(leftAmount - rightAmount);
  const minMagnitude = Math.min(Math.abs(leftAmount), Math.abs(rightAmount));
  const maxMagnitude = Math.max(Math.abs(leftAmount), Math.abs(rightAmount));

  if (minMagnitude / maxMagnitude <= AUXILIARY_COMPONENT_MAX_RATIO) {
    return false;
  }

  const relativeDiff = absoluteDiff / minMagnitude;

  return relativeDiff > WIDE_WINDOW_SAME_DIRECTION_MAX_RELATIVE_AMOUNT_DIFF;
}

function isLikelyRepeatedPaymentInterval(diffInDays: number) {
  return diffInDays >= REPEATED_PAYMENT_MIN_DAYS;
}

function descriptionsMatch(left: string | null, right: string | null) {
  const leftNormalized = normalizeDescription(left);
  const rightNormalized = normalizeDescription(right);

  if (
    !leftNormalized ||
    !rightNormalized ||
    leftNormalized.length < MIN_DESCRIPTION_LENGTH ||
    rightNormalized.length < MIN_DESCRIPTION_LENGTH
  ) {
    return false;
  }

  return leftNormalized.includes(rightNormalized) || rightNormalized.includes(leftNormalized);
}

function normalizeDescription(value: string | null): string | null {
  if (!value) {
    return null;
  }

  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildClusterMergePlan(
  reference: string,
  cluster: CandidateWithCharge[],
): MergeChargePlan | null {
  const chargeMatches = getChargeMatches(cluster);
  if (chargeMatches.length <= 1) {
    return null;
  }

  if (hasConflictingMainReferences(chargeMatches)) {
    return null;
  }

  if (hasSeveralOtsarHahayalMovementCharges(chargeMatches)) {
    return null;
  }

  if (cluster.every(isConversionCandidate) && !mergesIntoOneConversion(cluster)) {
    return null;
  }

  chargeMatches.sort(compareChargeMatchCandidates);
  const [mainChargeMatch, ...otherChargeMatches] = chargeMatches;
  const chargeIdsToMerge = otherChargeMatches.map(match => match.charge.id);

  if (chargeIdsToMerge.length === 0) {
    return null;
  }

  return {
    reference,
    baseChargeId: mainChargeMatch.charge.id,
    chargeIdsToMerge,
  };
}

function getChargeMatches(cluster: CandidateWithCharge[]): ChargeMatchGroup[] {
  const matchesByChargeId = new Map<string, ChargeMatchGroup>();

  for (const { charge, transaction } of cluster) {
    if (!matchesByChargeId.has(charge.id)) {
      matchesByChargeId.set(charge.id, {
        charge,
        transactions: [],
      });
    }

    matchesByChargeId.get(charge.id)?.transactions.push(transaction);
  }

  return Array.from(matchesByChargeId.values());
}

function hasConflictingMainReferences(chargeMatches: ChargeMatchGroup[]) {
  const normalizedMainReferences = chargeMatches
    .map(match => getNormalizedMainReference(match.transactions))
    .filter((reference): reference is string => !!reference);

  if (normalizedMainReferences.length <= 1) {
    return false;
  }

  return new Set(normalizedMainReferences).size > 1;
}

function getNormalizedMainReference(transactions: IGetReferenceMergeCandidatesResult[]) {
  const nonFeeReferences = new Set<string>();

  for (const transaction of transactions) {
    if (transaction.is_fee) {
      continue;
    }

    const sourceReference = transaction.source_reference?.trim();
    if (!sourceReference) {
      continue;
    }

    nonFeeReferences.add(normalizeReferenceForComparison(sourceReference));
  }

  if (nonFeeReferences.size === 0) {
    return null;
  }

  if (nonFeeReferences.size === 1) {
    return nonFeeReferences.values().next().value ?? null;
  }

  // Multiple distinct non-fee references inside one charge is ambiguous.
  return Array.from(nonFeeReferences).sort().join('|');
}

function normalizeReferenceForComparison(reference: string) {
  return normalizeNumericReference(reference) ?? reference;
}

function compareChargeMatchCandidates(left: ChargeMatchGroup, right: ChargeMatchGroup) {
  const leftIsPreferred = isPreferredMainChargeCandidate(left);
  const rightIsPreferred = isPreferredMainChargeCandidate(right);
  if (leftIsPreferred !== rightIsPreferred) {
    return Number(rightIsPreferred) - Number(leftIsPreferred);
  }

  const leftTransactionCount = left.transactions.length;
  const rightTransactionCount = right.transactions.length;
  if (leftTransactionCount !== rightTransactionCount) {
    return rightTransactionCount - leftTransactionCount;
  }

  const createdAtDiff = left.charge.created_at.getTime() - right.charge.created_at.getTime();
  if (createdAtDiff !== 0) {
    return createdAtDiff;
  }

  return left.charge.id.localeCompare(right.charge.id);
}

function isPreferredMainChargeCandidate(candidate: ChargeMatchGroup) {
  const hasNonFeeTransaction = candidate.transactions.some(transaction => !transaction.is_fee);
  const isUnlinkedCharge =
    candidate.charge.user_description?.toLowerCase().includes('unlinked from charge') ?? false;

  return hasNonFeeTransaction && !isUnlinkedCharge;
}

function consolidateMergePlans(rawPlans: MergeChargePlan[]): BuildMergeChargePlanResult {
  const errors: string[] = [];
  const referenceByBaseChargeId = new Map<string, string>();
  const targetToBaseChargeId = new Map<string, string>();
  const involvedChargeIds = new Set<string>();

  for (const plan of rawPlans) {
    const { reference, baseChargeId } = plan;
    involvedChargeIds.add(baseChargeId);

    const effectiveBaseChargeId = getUltimateBaseChargeId(baseChargeId, targetToBaseChargeId);

    referenceByBaseChargeId.set(
      effectiveBaseChargeId,
      referenceByBaseChargeId.get(effectiveBaseChargeId) ?? reference,
    );

    for (const targetChargeId of plan.chargeIdsToMerge) {
      involvedChargeIds.add(targetChargeId);

      if (targetChargeId === effectiveBaseChargeId) {
        continue;
      }

      const directAssignedBaseChargeId = targetToBaseChargeId.get(targetChargeId);
      const assignedRootChargeId = getUltimateBaseChargeId(targetChargeId, targetToBaseChargeId);

      if (directAssignedBaseChargeId && assignedRootChargeId !== effectiveBaseChargeId) {
        errors.push(
          `Skipping reference "${reference}": charge ${targetChargeId} is already scheduled to merge into ${assignedRootChargeId}`,
        );
        continue;
      }

      if (assignedRootChargeId === effectiveBaseChargeId) {
        continue;
      }

      targetToBaseChargeId.set(assignedRootChargeId, effectiveBaseChargeId);
    }
  }

  const targetsByBaseChargeId = new Map<string, Set<string>>();
  for (const chargeId of involvedChargeIds) {
    const resolvedBaseChargeId = getUltimateBaseChargeId(chargeId, targetToBaseChargeId);
    if (resolvedBaseChargeId === chargeId) {
      continue;
    }

    if (!targetsByBaseChargeId.has(resolvedBaseChargeId)) {
      targetsByBaseChargeId.set(resolvedBaseChargeId, new Set<string>());
    }

    targetsByBaseChargeId.get(resolvedBaseChargeId)?.add(chargeId);
  }

  const plans = Array.from(targetsByBaseChargeId.entries())
    .sort(([leftBaseId], [rightBaseId]) => leftBaseId.localeCompare(rightBaseId))
    .map(([baseChargeId, targetChargeIds]) => ({
      reference: referenceByBaseChargeId.get(baseChargeId) ?? 'unknown',
      baseChargeId,
      chargeIdsToMerge: Array.from(targetChargeIds).sort((leftId, rightId) =>
        leftId.localeCompare(rightId),
      ),
    }));

  return {
    plans,
    errors,
  };
}

function getUltimateBaseChargeId(
  chargeId: string,
  targetToBaseChargeId: Map<string, string>,
): string {
  const traversedChargeIds: string[] = [];
  let currentChargeId = chargeId;

  while (targetToBaseChargeId.has(currentChargeId)) {
    traversedChargeIds.push(currentChargeId);
    currentChargeId = targetToBaseChargeId.get(currentChargeId) ?? currentChargeId;
  }

  for (const traversedChargeId of traversedChargeIds) {
    targetToBaseChargeId.set(traversedChargeId, currentChargeId);
  }

  return currentChargeId;
}
