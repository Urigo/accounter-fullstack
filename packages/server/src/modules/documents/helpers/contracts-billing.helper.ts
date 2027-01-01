import type { ContractBillingStatus } from '../../../__generated__/types.js';
import { DocumentType } from '../../../shared/enums.js';
import {
  addMonthsToTimelessDate,
  differenceInTimelessDays,
  endOfTimelessMonth,
  startOfTimelessMonth,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  buildContractDocumentDescription,
  normalizeBillingCycle,
} from '../../contracts/helpers/contracts.helper.js';
import type { IGetAllOpenContractsResult } from '../../contracts/types.js';
import { normalizeDocumentType } from '../resolvers/common.js';
import type {
  ContractBillingProto,
  IGetDocumentIssueAttemptsResult,
  IGetIssuedDocumentsByClientIdsResult,
} from '../types.js';
import { comparedText, isForAmount } from './document-content.helper.js';

/*
 * Which contracts are billed for a month, and which already were.
 *
 * A document issued here for a contract is linked to it (`document_issue_attempts`), whatever its
 * text was changed to. Any other, such as one issued in Green Invoice itself, does not name its
 * contract. It does say the same thing the contract's draft says: the client, the product and plan,
 * and the month billed ("GraphQL Hive Pro Plan - November 2026"). So the text tells for those.
 */

type Contract = IGetAllOpenContractsResult;
type IssuedDocument = IGetIssuedDocumentsByClientIdsResult;
type IssueAttempt = Pick<
  IGetDocumentIssueAttemptsResult,
  'contract_id' | 'billing_period' | 'external_id' | 'is_here'
>;

/** An ended contract is still due while one of this many months before was billed. */
const STILL_BILLED_MONTHS = 3;
/** A yearly contract's document is dated within this many days of the day its term starts. */
const ANNUAL_DOCUMENT_DAYS = 75;
/** A term of a contract of several years is a whole year, give or take a month. */
const MIN_TERM_DAYS = 330;
const RECEIPTS: ReadonlySet<DocumentType> = new Set([
  DocumentType.Receipt,
  DocumentType.InvoiceReceipt,
]);
/** " - November 2026" at the end: the document bills a month. */
const MONTH_SUFFIX = /\s-\s[a-z]+ \d{4}$/;

const typeOf = ({ type }: Pick<IssuedDocument, 'type'>): DocumentType =>
  normalizeDocumentType(type);

/**
 * Whether the document no longer stands. A credit invoice stands with CANCELLED_BY_OTHER_DOC: Green
 * Invoice has one status for a document that cancels another, and it is saved as that.
 */
export const isCancelled = (document: Pick<IssuedDocument, 'status' | 'type'>): boolean =>
  document.status === 'CANCELLED' ||
  (document.status === 'CANCELLED_BY_OTHER_DOC' && typeOf(document) !== DocumentType.CreditInvoice);

/**
 * The proformas that were taken back: closed, while no invoice or receipt was made from them.
 * Closing an invoice does not take it back: only a credit invoice does, and that leaves it
 * cancelled.
 *
 * A receipt can settle several proformas and name only some of them, so one whose charge has a
 * receipt was paid, unless the receipt names another that says the same: then this is a copy.
 */
export function findWithdrawn(documents: readonly IssuedDocument[]): ReadonlySet<string> {
  const standing = documents.filter(document => !isCancelled(document));
  const named = new Set(standing.flatMap(({ linked_document_ids }) => linked_document_ids ?? []));
  const chargesWithReceipt = new Set(
    standing.filter(document => RECEIPTS.has(typeOf(document))).map(({ charge_id }) => charge_id),
  );
  const contentOf = ({ debtor_id, description, total_amount }: IssuedDocument): string =>
    JSON.stringify([debtor_id, comparedText(description), Number(total_amount)]);
  const namedContents = new Set(
    standing
      .filter(({ id, description }) => named.has(id) && comparedText(description))
      .map(contentOf),
  );

  const isWithdrawn = (document: IssuedDocument): boolean => {
    const isClosed = document.status === 'CLOSED' || document.status === 'MANUALLY_CLOSED';
    if (!isClosed || typeOf(document) !== DocumentType.Proforma || named.has(document.id)) {
      return false;
    }
    const wasPaid = !!document.charge_id && chargesWithReceipt.has(document.charge_id);
    return !wasPaid || namedContents.has(contentOf(document));
  };
  return new Set(standing.filter(isWithdrawn).map(({ id }) => id));
}

const isAnnual = (contract: Pick<Contract, 'billing_cycle'>): boolean =>
  normalizeBillingCycle(contract.billing_cycle) === 'ANNUAL';

/**
 * What the contract's document for the month bills, by its first day: the month, or the yearly term
 * that has begun by the end of the month the document is dated in. A contract has one term, and one
 * of several years has one for each: billing it for a year it does not cover takes a renewal.
 */
export function billingPeriodOf(
  contract: Pick<Contract, 'billing_cycle' | 'start_date' | 'end_date'>,
  month: TimelessDateString,
): TimelessDateString {
  if (!isAnnual(contract)) {
    return startOfTimelessMonth(month);
  }
  const lastDay = endOfTimelessMonth(addMonthsToTimelessDate(startOfTimelessMonth(month), 1));
  const termOf = (year: number) => addMonthsToTimelessDate(contract.start_date, year * 12);
  const hasTerm = (start: TimelessDateString) =>
    start <= lastDay && differenceInTimelessDays(contract.end_date, start) >= MIN_TERM_DAYS;
  let year = 0;
  while (hasTerm(termOf(year + 1))) {
    year += 1;
  }
  return termOf(year);
}

/** Null when the contract has no product or plan, so nothing can be drafted from it. */
function draftDescription(contract: Contract, month: TimelessDateString): string | null {
  return contract.product && contract.plan
    ? comparedText(buildContractDocumentDescription(contract, month))
    : null;
}

/** `certain` says what it bills in its text, `possible` does not. */
type Found = { certain: IssuedDocument[]; possible: IssuedDocument[] };

/** Which of the documents are for the contract's month. */
function findMonthlyDocuments(
  contract: Contract,
  siblings: readonly Contract[],
  documents: readonly IssuedDocument[],
  month: TimelessDateString,
): Found {
  const own = draftDescription(contract, month);
  const ofSiblings = siblings.map(sibling => draftDescription(sibling, month));
  const suffix = ` - ${new Date(`${month.slice(0, 7)}-01T00:00:00Z`)
    .toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .toLowerCase()}`;
  const candidates = documents.filter(({ description }) => {
    const text = comparedText(description);
    return text === own || !ofSiblings.includes(text);
  });

  const saysMonth = candidates.filter(({ description }) =>
    comparedText(description).endsWith(suffix),
  );
  const exact = saysMonth.filter(({ description }) => comparedText(description) === own);
  if (exact.length > 0) {
    // Two contracts of one client for the same product and plan: only the amount tells them apart.
    return {
      certain: ofSiblings.includes(own)
        ? exact.filter(document => isForAmount(document, contract.amount))
        : exact,
      possible: [],
    };
  }
  if (saysMonth.length > 0) {
    return { certain: saysMonth, possible: [] };
  }
  const documentsDate = startOfTimelessMonth(addMonthsToTimelessDate(month, 1));
  return {
    certain: [],
    possible: candidates.filter(
      ({ date, description }) =>
        date === documentsDate && !MONTH_SUFFIX.test(comparedText(description)),
    ),
  };
}

/** Which of the documents are for the yearly contract's term. */
function findAnnualDocuments(
  contract: Contract,
  documents: readonly IssuedDocument[],
  month: TimelessDateString,
): Found {
  const own = draftDescription(contract, month);
  const termStart = billingPeriodOf(contract, month);
  const nearStart = documents.filter(
    ({ date, description }) =>
      date &&
      Math.abs(differenceInTimelessDays(date, termStart)) <= ANNUAL_DOCUMENT_DAYS &&
      !MONTH_SUFFIX.test(comparedText(description)),
  );
  const certain = nearStart.filter(
    document =>
      comparedText(document.description) === own || isForAmount(document, contract.amount),
  );
  return { certain, possible: certain.length > 0 ? [] : nearStart };
}

/** The period can be a few days off for a yearly contract whose start was corrected since. */
const isForPeriod = (
  { contract_id, billing_period }: IssueAttempt,
  contract: Contract,
  month: TimelessDateString,
): boolean =>
  contract_id === contract.id &&
  !!billing_period &&
  Math.abs(differenceInTimelessDays(billing_period, billingPeriodOf(contract, month))) <=
    (isAnnual(contract) ? ANNUAL_DOCUMENT_DAYS : 0);

type Verdict = Pick<ContractBillingProto, 'documents'> & {
  status: Extract<ContractBillingStatus, 'PENDING' | 'ISSUED' | 'UNCLEAR'>;
};

/**
 * Tells whether a contract was billed for a month, or for its yearly term. Null: nothing says it
 * was. `contracts` are those its documents could be for instead.
 */
export function createBillingJudge(
  contracts: readonly Contract[],
  documents: readonly IssuedDocument[],
  attempts: readonly IssueAttempt[],
): (contract: Contract, month: TimelessDateString) => Verdict | null {
  const withdrawn = findWithdrawn(documents);
  const standing = documents.filter(document => !isCancelled(document));
  const links = new Map(
    attempts
      .filter(({ contract_id, external_id }) => contract_id && external_id)
      .map(attempt => [attempt.external_id, attempt]),
  );

  return (contract, month) => {
    if (attempts.some(attempt => !attempt.is_here && isForPeriod(attempt, contract, month))) {
      return { status: 'PENDING', documents: [] };
    }

    const own = standing.filter(
      ({ debtor_id, owner_id }) =>
        debtor_id === contract.client_id && owner_id === contract.owner_id,
    );
    const linked = own.filter(({ external_id }) => {
      const link = links.get(external_id);
      return link && isForPeriod(link, contract, month);
    });
    const unlinked = own.filter(({ external_id }) => !links.has(external_id));

    const siblings = contracts.filter(
      other => other.id !== contract.id && other.client_id === contract.client_id,
    );
    const find = (candidates: readonly IssuedDocument[]): Found =>
      isAnnual(contract)
        ? findAnnualDocuments(contract, candidates, month)
        : findMonthlyDocuments(contract, siblings, candidates, month);

    const billTypes = new Set<DocumentType>([
      DocumentType.Invoice,
      DocumentType.Proforma,
      normalizeDocumentType(contract.document_type),
    ]);
    const isWithdrawn = ({ id }: IssuedDocument): boolean => withdrawn.has(id);
    const bills = unlinked.filter(document => billTypes.has(typeOf(document)));
    const billed = find(bills.filter(document => !isWithdrawn(document)));
    const certain = [...linked.filter(document => !isWithdrawn(document)), ...billed.certain];
    if (certain.length === 0) {
      // An invoice-receipt is made from a bill, or is the bill itself when there is no other
      const receipts = unlinked.filter(
        document => typeOf(document) === DocumentType.InvoiceReceipt,
      );
      certain.push(...find(receipts).certain);
    }
    if (certain.length > 0) {
      return { status: 'ISSUED', documents: certain };
    }

    const takenBack = find(bills.filter(isWithdrawn));
    const doubtful = [...billed.possible, ...linked, ...takenBack.certain, ...takenBack.possible];
    return doubtful.length > 0 ? { status: 'UNCLEAR', documents: doubtful } : null;
  };
}

/**
 * The active contracts to look at for a month's billing, each with where it stands: every monthly
 * one, and the yearly ones whose term starts in the month the documents are dated in (or in the
 * month billed, while still not billed).
 */
export function describeContractsBilling(
  contracts: readonly Contract[],
  documents: readonly IssuedDocument[],
  attempts: readonly IssueAttempt[],
  issueMonth: TimelessDateString,
  isBlocked: (contract: Contract) => boolean,
): ContractBillingProto[] {
  const month = startOfTimelessMonth(issueMonth);
  const documentsMonth = addMonthsToTimelessDate(month, 1);
  const judge = createBillingJudge(contracts, documents, attempts);

  const billingOf = (contract: Contract): ContractBillingProto | null => {
    const describe = (
      billing: Pick<ContractBillingProto, 'status'> & Partial<ContractBillingProto>,
    ): ContractBillingProto => ({ contract, issueMonth: month, documents: [], ...billing });
    const outstanding = () => describe({ status: isBlocked(contract) ? 'BLOCKED' : 'TO_ISSUE' });

    if (isAnnual(contract)) {
      const termStart = billingPeriodOf(contract, month);
      if (termStart < month || termStart > endOfTimelessMonth(documentsMonth)) {
        return null;
      }
      const verdict = judge(contract, month);
      // One that started in the month billed is here only while it needs someone
      return termStart < documentsMonth && verdict?.status === 'ISSUED'
        ? null
        : verdict
          ? describe(verdict)
          : outstanding();
    }

    const verdict = judge(contract, month);
    if (verdict) {
      return describe(verdict);
    }
    const ended = contract.end_date < month;
    const stillBilled = () =>
      Array.from({ length: STILL_BILLED_MONTHS }, (_, index) =>
        addMonthsToTimelessDate(month, -index - 1),
      ).some(earlier => judge(contract, earlier)?.status === 'ISSUED');
    return contract.start_date > endOfTimelessMonth(month) || (ended && !stillBilled())
      ? describe({ status: 'NOT_DUE' })
      : outstanding();
  };

  return contracts
    .map(billingOf)
    .filter((billing): billing is ContractBillingProto => billing !== null);
}
