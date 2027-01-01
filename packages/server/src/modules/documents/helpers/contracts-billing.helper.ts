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
const RECEIPTS: ReadonlySet<DocumentType> = new Set([
  DocumentType.Receipt,
  DocumentType.InvoiceReceipt,
]);
/** " - November 2026" at the end: the document bills a month. */
const MONTH_SUFFIX = /\s-\s[a-z]+ \d{4}$/;

const normalized = (description: string | null | undefined): string =>
  (description ?? '').trim().toLowerCase();

const isCancelled = ({ status }: Pick<IssuedDocument, 'status'>): boolean =>
  status === 'CANCELLED' || status === 'CANCELLED_BY_OTHER_DOC';

const typeOf = ({ type }: Pick<IssuedDocument, 'type'>): DocumentType =>
  normalizeDocumentType(type);

/**
 * The proformas that were taken back: closed, while no invoice or receipt was made from them.
 * Closing an invoice does not take it back: only a credit invoice does, and that leaves it
 * cancelled.
 *
 * A receipt can settle several proformas and name only some of them, so one whose charge has a
 * receipt was paid, unless the receipt names another that says the same: then this is a copy.
 */
function findWithdrawn(documents: readonly IssuedDocument[]): ReadonlySet<string> {
  const standing = documents.filter(document => !isCancelled(document));
  const named = new Set(standing.flatMap(({ linked_document_ids }) => linked_document_ids ?? []));
  const chargesWithReceipt = new Set(
    standing.filter(document => RECEIPTS.has(typeOf(document))).map(({ charge_id }) => charge_id),
  );
  const contentOf = ({ debtor_id, description, total_amount }: IssuedDocument): string =>
    JSON.stringify([debtor_id, normalized(description), Number(total_amount)]);
  const namedContents = new Set(
    standing
      .filter(({ id, description }) => named.has(id) && normalized(description))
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

/** The client's documents that can tell whether a contract was billed. None is cancelled. */
type Candidates = {
  /** the invoices and proformas */
  bills: IssuedDocument[];
  /** the invoice-receipts: made from a bill, or the bill itself when there is no other */
  receipts: IssuedDocument[];
  /** the bills that were taken back */
  withdrawn: IssuedDocument[];
};

function candidatesFor(
  contract: Contract,
  documents: readonly IssuedDocument[],
  withdrawn: ReadonlySet<string>,
): Candidates {
  const billTypes = new Set<DocumentType>([
    DocumentType.Invoice,
    DocumentType.Proforma,
    normalizeDocumentType(contract.document_type),
  ]);
  const own = documents.filter(
    document =>
      document.debtor_id === contract.client_id &&
      document.owner_id === contract.owner_id &&
      !isCancelled(document),
  );
  const bills = own.filter(document => billTypes.has(typeOf(document)));
  return {
    bills: bills.filter(({ id }) => !withdrawn.has(id)),
    receipts: own.filter(document => typeOf(document) === DocumentType.InvoiceReceipt),
    withdrawn: bills.filter(({ id }) => withdrawn.has(id)),
  };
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

/** Which of the documents are for the yearly contract's term. */
function findAnnualDocuments(
  contract: Contract,
  documents: readonly IssuedDocument[],
  month: TimelessDateString,
): Found {
  const own = draftDescription(contract, month);
  const nearStart = documents.filter(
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
  const withdrawnIds = findWithdrawn(documents);

  const billingOf = (contract: Contract): ContractBillingProto | null => {
    const describe = (status: ContractBillingStatus, found: IssuedDocument[] = []) => ({
      contract,
      issueMonth: month,
      status,
      documents: found,
    });
    const outstanding = () => describe(isBlocked(contract) ? 'BLOCKED' : 'TO_ISSUE');

    const { bills, receipts, withdrawn } = candidatesFor(contract, documents, withdrawnIds);
    /** Where the documents leave the contract. Null: there are none. */
    const judge = (find: (candidates: readonly IssuedDocument[]) => Found) => {
      const billed = find(bills);
      const certain = billed.certain.length > 0 ? billed.certain : find(receipts).certain;
      if (certain.length > 0) {
        return describe('ISSUED', certain);
      }
      const takenBack = find(withdrawn);
      const doubtful = [...billed.possible, ...takenBack.certain, ...takenBack.possible];
      return doubtful.length > 0 ? describe('UNCLEAR', doubtful) : null;
    };

    if (normalizeBillingCycle(contract.billing_cycle) === 'ANNUAL') {
      if (contract.start_date < month || contract.start_date > endOfTimelessMonth(documentsMonth)) {
        return null;
      }
      const billing = judge(candidates => findAnnualDocuments(contract, candidates, month));
      // One that started in the month billed is here only while it needs someone
      return contract.start_date < documentsMonth && billing?.status === 'ISSUED'
        ? null
        : (billing ?? outstanding());
    }

    const siblings = contracts.filter(
      other => other.id !== contract.id && other.client_id === contract.client_id,
    );
    const billingFor = (of: TimelessDateString) =>
      judge(candidates => findMonthlyDocuments(contract, siblings, candidates, of));
    const billing = billingFor(month);
    if (billing) {
      return billing;
    }
    const ended = contract.end_date < month;
    const stillBilled = () =>
      Array.from({ length: STILL_BILLED_MONTHS }, (_, index) =>
        addMonthsToTimelessDate(month, -index - 1),
      ).some(earlier => billingFor(earlier)?.status === 'ISSUED');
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
 * and amount. Issuing it again would bill the client twice, unless that one was cancelled or taken
 * back.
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
  const withdrawn = findWithdrawn(clientDocuments);
  return clientDocuments.find(
    document =>
      document.owner_id === ownerId &&
      document.debtor_id === input.client?.id &&
      !isCancelled(document) &&
      !withdrawn.has(document.id) &&
      typeOf(document) === input.type &&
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
