import type { ContractBillingStatus, DocumentIssueInput } from '../../../__generated__/types.js';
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
import type { ContractBillingProto, IGetIssuedDocumentsByClientIdsResult } from '../types.js';

/*
 * Which contracts are billed for a month, and which already were.
 *
 * A document does not name the contract it was issued for. It does say the same thing the contract's
 * draft says: the client, the product and plan, and the month billed ("GraphQL Hive Pro Plan -
 * November 2026"). So the documents themselves are the record, however they were issued, and for the
 * months before this was read as for those after.
 */

type Contract = IGetAllOpenContractsResult;
type IssuedDocument = IGetIssuedDocumentsByClientIdsResult;

/** An ended contract is still due while one of this many months before was billed. */
const STILL_BILLED_MONTHS = 3;
/** A yearly contract's document is dated within this many days of the day its term starts. */
const ANNUAL_DOCUMENT_DAYS = 75;
/** " - November 2026" at the end: the document bills a month. */
const MONTH_SUFFIX = /\s-\s[a-z]+ \d{4}$/;

const normalized = (description: string | null | undefined): string =>
  (description ?? '').trim().toLowerCase();

const isCancelled = ({ status }: Pick<IssuedDocument, 'status'>): boolean =>
  status === 'CANCELLED' || status === 'CANCELLED_BY_OTHER_DOC';

/** Whether the document is for this sum, before VAT or with it. */
function isForAmount(document: IssuedDocument, amount: number): boolean {
  const total = Number(document.total_amount ?? 0);
  return [total, total - Number(document.vat_amount ?? 0)].some(
    sum => Math.abs(sum - amount) < 0.01,
  );
}

/** Null when the contract has no product or plan, so nothing can be drafted from it. */
function draftDescription(contract: Contract, month: TimelessDateString): string | null {
  return contract.product && contract.plan
    ? normalized(buildContractDocumentDescription(contract, month))
    : null;
}

/** The client's documents that can bill a contract: not its receipts, and nothing cancelled. */
function billingDocumentsOf(contract: Contract, documents: readonly IssuedDocument[]) {
  const types = new Set<DocumentType>([
    DocumentType.Invoice,
    DocumentType.Proforma,
    normalizeDocumentType(contract.document_type),
  ]);
  return documents.filter(
    document =>
      document.debtor_id === contract.client_id &&
      document.owner_id === contract.owner_id &&
      types.has(normalizeDocumentType(document.type)) &&
      !isCancelled(document),
  );
}

/** What bills the contract for the month: `certain` says so in its text, `possible` does not. */
function findMonthlyDocuments(
  contract: Contract,
  siblings: readonly Contract[],
  documents: readonly IssuedDocument[],
  month: TimelessDateString,
): { certain: IssuedDocument[]; possible: IssuedDocument[] } {
  const own = draftDescription(contract, month);
  const ofSiblings = siblings.map(sibling => draftDescription(sibling, month));
  const suffix = ` - ${new Date(`${month.slice(0, 7)}-01T00:00:00Z`)
    .toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .toLowerCase()}`;
  const candidates = billingDocumentsOf(contract, documents).filter(({ description }) => {
    const text = normalized(description);
    return text === own || !ofSiblings.includes(text);
  });

  const saysMonth = candidates.filter(({ description }) =>
    normalized(description).endsWith(suffix),
  );
  const exact = saysMonth.filter(({ description }) => normalized(description) === own);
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
        date === documentsDate && !MONTH_SUFFIX.test(normalized(description)),
    ),
  };
}

function findAnnualDocuments(
  contract: Contract,
  documents: readonly IssuedDocument[],
  month: TimelessDateString,
): { certain: IssuedDocument[]; possible: IssuedDocument[] } {
  const own = draftDescription(contract, month);
  const nearStart = billingDocumentsOf(contract, documents).filter(
    ({ date, description }) =>
      date &&
      Math.abs(differenceInTimelessDays(date, contract.start_date)) <= ANNUAL_DOCUMENT_DAYS &&
      !MONTH_SUFFIX.test(normalized(description)),
  );
  const certain = nearStart.filter(
    document => normalized(document.description) === own || isForAmount(document, contract.amount),
  );
  return { certain, possible: certain.length > 0 ? [] : nearStart };
}

/**
 * The active contracts to look at for a month's billing, each with where it stands: every monthly
 * one, and the yearly ones whose term starts in the month the documents are dated in (or in the
 * month billed, while still not billed).
 */
export function describeContractsBilling(
  contracts: readonly Contract[],
  documents: readonly IssuedDocument[],
  issueMonth: TimelessDateString,
  isBlocked: (contract: Contract) => boolean,
): ContractBillingProto[] {
  const month = startOfTimelessMonth(issueMonth);
  const documentsMonth = addMonthsToTimelessDate(month, 1);

  const billingOf = (contract: Contract): ContractBillingProto | null => {
    const describe = (status: ContractBillingStatus, found: IssuedDocument[] = []) => ({
      contract,
      issueMonth: month,
      status,
      documents: found,
    });
    const outstanding = () => describe(isBlocked(contract) ? 'BLOCKED' : 'TO_ISSUE');

    if (normalizeBillingCycle(contract.billing_cycle) === 'ANNUAL') {
      if (contract.start_date < month || contract.start_date > endOfTimelessMonth(documentsMonth)) {
        return null;
      }
      const { certain, possible } = findAnnualDocuments(contract, documents, month);
      if (contract.start_date < documentsMonth && certain.length > 0) {
        return null;
      }
      if (certain.length > 0) {
        return describe('ISSUED', certain);
      }
      return possible.length > 0 ? describe('UNCLEAR', possible) : outstanding();
    }

    const siblings = contracts.filter(
      other => other.id !== contract.id && other.client_id === contract.client_id,
    );
    const documentsFor = (of: TimelessDateString) =>
      findMonthlyDocuments(contract, siblings, documents, of);
    const { certain, possible } = documentsFor(month);
    if (certain.length > 0) {
      return describe('ISSUED', certain);
    }
    if (possible.length > 0) {
      return describe('UNCLEAR', possible);
    }
    const ended = contract.end_date < month;
    const stillBilled = () =>
      Array.from({ length: STILL_BILLED_MONTHS }, (_, index) =>
        addMonthsToTimelessDate(month, -index - 1),
      ).some(earlier => documentsFor(earlier).certain.length > 0);
    return contract.start_date > endOfTimelessMonth(month) || (ended && !stillBilled())
      ? describe('NOT_DUE')
      : outstanding();
  };

  return contracts
    .map(billingOf)
    .filter((billing): billing is ContractBillingProto => billing !== null);
}

/**
 * The document already issued that says exactly what this one would: same client, type, date, text
 * and amount. Issuing it again would bill the client twice.
 */
export function findIssuedTwin(
  input: DocumentIssueInput,
  ownerId: string,
  clientDocuments: readonly IssuedDocument[],
): IssuedDocument | undefined {
  const amount = (input.income ?? []).reduce(
    (sum, { price, quantity }) => sum + price * quantity,
    0,
  );
  return clientDocuments.find(
    document =>
      document.owner_id === ownerId &&
      document.debtor_id === input.client?.id &&
      !isCancelled(document) &&
      normalizeDocumentType(document.type) === input.type &&
      document.date === input.date &&
      document.currency_code === input.currency &&
      normalized(document.description) === normalized(input.description) &&
      isForAmount(document, amount),
  );
}

/** Documents with one key bill the same thing. Null: it lacks the client, date or text to tell. */
export function issueKey(input: DocumentIssueInput, ownerId: string): string | null {
  if (!input.client?.id || !input.date || !normalized(input.description)) {
    return null;
  }
  const amount = (input.income ?? []).reduce(
    (sum, { price, quantity }) => sum + price * quantity,
    0,
  );
  return JSON.stringify([
    ownerId,
    input.client.id,
    input.type,
    input.date,
    input.currency,
    normalized(input.description),
    amount,
  ]);
}
