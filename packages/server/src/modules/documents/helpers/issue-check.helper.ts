import type { Injector } from 'graphql-modules';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { DocumentType } from '../../../shared/enums.js';
import {
  addMonthsToTimelessDate,
  differenceInTimelessDays,
  formatFinancialAmount,
  startOfTimelessMonth,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { normalizeBillingCycle } from '../../contracts/helpers/contracts.helper.js';
import { ContractsProvider } from '../../contracts/providers/contracts.provider.js';
import type { IGetContractsByIdsResult } from '../../contracts/types.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import { COPY_ADDRESS, getRecipients } from '../../green-invoice/helpers/green-invoice.helper.js';
import {
  DocumentIssueAttemptsProvider,
  type DocumentIssueAttempt,
} from '../providers/document-issue-attempts.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import { normalizeDocumentType } from '../resolvers/common.js';
import type { IGetIssuedDocumentsByClientIdsResult } from '../types.js';
import { getDocumentNameFromType } from './common.helper.js';
import { createBillingJudge, findWithdrawn, isCancelled } from './contracts-billing.helper.js';
import {
  billedAmount,
  contentKey,
  dateOf,
  isAlike,
  isForAmount,
  isSameAmount,
  isTwin,
  sumOfPayments,
} from './document-content.helper.js';
import { getDocumentsNotHere } from './documents-not-here.helper.js';

/** What a person looks at before a document is issued, and what stops it from being issued. */
export type DocumentIssueCheck = {
  /** Who it is emailed to, our own copy included. Empty when it is not emailed. */
  recipients: string[];
  /** Why it is not issued as it is. */
  problems: string[];
  /** What may be wrong with it. */
  warnings: string[];
  /** It was sent to Green Invoice, or another for what it bills, and that is not settled yet. */
  isUnconfirmed: boolean;
};

type Findings = Pick<DocumentIssueCheck, 'problems' | 'warnings'>;
type IssuedDocument = IGetIssuedDocumentsByClientIdsResult;

const NOT_CONFIRMED =
  'This document was sent to Green Invoice, and it is not known yet whether it was issued';

/** A document like this one, dated within this many days of it, may be this one. */
const ALIKE_DAYS = 7;
const EMAIL_ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const isDay = (text: string): text is TimelessDateString => {
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

/** What is wrong, or may be, with the document by itself. */
export function checkContent(input: DocumentIssueInput): Findings {
  const problems: string[] = [];
  const warnings: string[] = [];

  const isReceipt =
    input.type === DocumentType.Receipt || input.type === DocumentType.InvoiceReceipt;
  // Not `<= 0`: a sum that is not a number is no amount either
  if (isReceipt && !(sumOfPayments(input.payment) > 0)) {
    problems.push('The receipt has no payment');
  }
  if (input.type !== DocumentType.Receipt && !(billedAmount(input) > 0)) {
    problems.push('The document has no amount');
  }
  const otherCurrency = input.income?.find(({ currency }) => currency !== input.currency);
  if (otherCurrency) {
    warnings.push(
      `One of its lines is in ${otherCurrency.currency}, and the document is in ${input.currency}`,
    );
  }

  const notDays = [input.date, input.dueDate].filter(date => date && !isDay(date));
  for (const date of notDays) {
    problems.push(`"${date}" is not a date`);
  }
  if (notDays.length === 0) {
    const date = dateOf(input);
    if (date > todayTimelessDate()) {
      warnings.push(`The document is dated in the future: ${date}`);
    }
    if (input.dueDate && input.dueDate < date) {
      warnings.push(`The document is due on ${input.dueDate}, before its own date`);
    }
  }
  return { problems, warnings };
}

/** What may be wrong with the document for the contract's month or term, unless it was billed. */
function compareWithContract(
  input: DocumentIssueInput,
  contract: IGetContractsByIdsResult,
  judge: ReturnType<typeof createBillingJudge>,
  issueMonth: TimelessDateString,
): string[] {
  const warnings: string[] = [];
  const month = startOfTimelessMonth(issueMonth);
  if (!contract.is_active) {
    warnings.push('The contract is no longer active');
  }
  if (month > contract.end_date) {
    warnings.push(`The contract ended on ${contract.end_date}`);
  }

  const amount = billedAmount(input);
  if (!isSameAmount(amount, contract.amount) || input.currency !== contract.currency) {
    warnings.push(
      `The contract is for another amount: ${formatFinancialAmount(contract.amount, contract.currency).formatted}`,
    );
  }
  const contractType = normalizeDocumentType(contract.document_type);
  if (input.type !== contractType) {
    warnings.push(
      `The contract asks for another type of document: ${getDocumentNameFromType(contractType)}`,
    );
  }

  const isMonthly = normalizeBillingCycle(contract.billing_cycle) === 'MONTHLY';
  if (isMonthly && contract.start_date < month) {
    const before = judge(contract, addMonthsToTimelessDate(month, -1));
    const [last] = before?.documents ?? [];
    if (!last) {
      warnings.push('The contract was not billed for the month before');
    } else if (
      !before?.documents.some(
        document => document.currency_code === input.currency && isForAmount(document, amount),
      )
    ) {
      warnings.push(
        `The month before was for another amount: ${formatFinancialAmount(last.total_amount, last.currency_code).formatted}`,
      );
    }
  }
  return warnings;
}

const numbersOf = (documents: readonly IssuedDocument[]): string =>
  documents.map(({ serial_number, id }) => serial_number ?? id).join(', ');

/** The addresses the document is emailed to, and what is wrong with them. */
async function checkRecipients(
  injector: Injector,
  given: readonly string[] | null | undefined,
  greenInvoiceId: string,
): Promise<Findings & { recipients: string[] }> {
  let recipients: string[];
  try {
    recipients = await getRecipients(injector, given, greenInvoiceId);
  } catch (error) {
    return { recipients: [], problems: [(error as Error).message], warnings: [] };
  }
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const address of recipients) {
    if (!EMAIL_ADDRESS.test(address)) {
      problems.push(`"${address}" is not an email address`);
    }
  }
  if (recipients.every(address => address === COPY_ADDRESS)) {
    warnings.push('There is no email address for the client, so only our own copy is sent');
  }
  return { recipients, problems, warnings };
}

/**
 * Everything there is to check about a document before it is issued, against what was issued to the
 * client until this moment, here or in Green Invoice itself. Issuing runs it once more, so that it
 * does not depend on whether, or when, a person was shown this.
 */
export async function checkDocumentIssue(
  injector: Injector,
  ownerId: string,
  input: DocumentIssueInput,
  {
    sendEmail,
    attemptId,
  }: {
    sendEmail: boolean;
    /** The attempt to issue this very document, which does not count against it */
    attemptId?: string;
  },
): Promise<DocumentIssueCheck> {
  const { problems, warnings } = checkContent(input);
  const { client, billing } = input;
  if (!client) {
    problems.push('The document has no client');
    return { recipients: [], problems, warnings, isUnconfirmed: false };
  }

  // Before the documents: one that was saved meanwhile is then among them
  const attempts = (
    await injector.get(DocumentIssueAttemptsProvider).getAttemptsByOwnerIdLoader.load(ownerId)
  ).filter(({ id }) => id !== attemptId);
  const contractsProvider = injector.get(ContractsProvider);
  const [clientRecord, allDocuments, contracts, contract] = await Promise.all([
    injector.get(ClientsProvider).getClientByIdLoader.load(client.id),
    injector.get(IssuedDocumentsProvider).getIssuedDocumentsByClientIdLoader.load(client.id),
    billing ? contractsProvider.getContractsByClientIdLoader.load(client.id) : [],
    billing ? contractsProvider.getContractsByIdLoader.load(billing.contractId) : null,
  ]);
  const { greenInvoiceId } = parseStoredClientIntegrations(clientRecord?.integrations);
  const notHere = greenInvoiceId
    ? await getDocumentsNotHere(injector, ownerId, client.id, greenInvoiceId)
    : [];
  const documents = [...allDocuments.filter(({ owner_id }) => owner_id === ownerId), ...notHere];
  /** The documents that the findings name. */
  const named = new Set<IssuedDocument>();
  const nameAll = (found: readonly IssuedDocument[]): string => {
    for (const document of found) {
      named.add(document);
    }
    return numbersOf(found);
  };

  let recipients: string[] = [];
  if (!greenInvoiceId) {
    problems.push('The client is not connected to Green Invoice');
  } else if (sendEmail) {
    const found = await checkRecipients(injector, client.emails, greenInvoiceId);
    ({ recipients } = found);
    problems.push(...found.problems);
    warnings.push(...found.warnings);
  }

  // Whether its contract was billed for the month
  let isBilled = false;
  let isUnconfirmed = false;
  if (billing) {
    if (contract?.owner_id !== ownerId || contract.client_id !== client.id) {
      problems.push('The contract this document is for is not one of this client');
    } else {
      const siblings = contracts.filter(
        ({ id, owner_id, is_active }) => id !== contract.id && owner_id === ownerId && is_active,
      );
      const judge = createBillingJudge([contract, ...siblings], documents, attempts);
      const verdict = judge(contract, billing.issueMonth);
      isUnconfirmed = verdict?.status === 'PENDING';
      isBilled = verdict?.status === 'ISSUED';
      if (isBilled) {
        problems.push(
          `The contract was already billed for this period: ${nameAll(verdict?.documents ?? [])}`,
        );
      } else {
        if (verdict?.status === 'UNCLEAR') {
          warnings.push(
            `The contract may be billed already for this period: ${nameAll(verdict.documents)}`,
          );
        }
        warnings.push(...compareWithContract(input, contract, judge, billing.issueMonth));
      }
    }
  }

  // Two contracts of a client can ask for the same document, each for its own
  const isForAnotherContract = (attempt: DocumentIssueAttempt | undefined): boolean =>
    !!billing && !!attempt?.contract_id && attempt.contract_id !== billing.contractId;
  const key = contentKey(input);
  const attemptOf = new Map(attempts.map(attempt => [attempt.external_id, attempt]));
  const withdrawn = findWithdrawn(documents);
  const standing = documents.filter(
    document =>
      !isCancelled(document) &&
      !withdrawn.has(document.id) &&
      !isForAnotherContract(attemptOf.get(document.external_id)),
  );
  const isSame = (document: IssuedDocument): boolean =>
    isTwin(input, document) ||
    // Green Invoice may have come to another sum, such as a rounded one
    (attemptOf.get(document.external_id)?.content_key === key && document.date === dateOf(input));
  const isLikely = (document: IssuedDocument): boolean => {
    const date = dateOf(input);
    return (
      isAlike(input, document) &&
      !!document.date &&
      isDay(date) &&
      Math.abs(differenceInTimelessDays(document.date, date)) <= ALIKE_DAYS
    );
  };
  const same = standing.find(isSame);
  const alike = standing.filter(isLikely);
  if (same && !isBilled) {
    problems.push(
      `The same document was already issued: ${nameAll([same])}. If this is meant to be another one, change its description or remarks`,
    );
  } else if (!billing && alike.length > 0) {
    warnings.push(
      `A document of the same type and amount was issued to this client within a week of this one: ${nameAll(alike)}`,
    );
  }

  const namedNotHere = notHere.filter(document => named.has(document));
  if (namedNotHere.length > 0) {
    warnings.push(
      `Green Invoice has documents of this client that are not here: ${numbersOf(namedNotHere)}. Use Pull Green Invoice Documents in the user menu to bring them`,
    );
  }

  const unconfirmed = attempts.filter(
    attempt => !attempt.is_here && !isForAnotherContract(attempt),
  );
  isUnconfirmed ||= unconfirmed.some(({ content_key }) => content_key === key);
  if (isUnconfirmed) {
    problems.push(NOT_CONFIRMED);
  } else if (unconfirmed.some(attempt => isAlikeInput(input, attempt.input))) {
    warnings.push(
      'A document of the same type and amount was sent to Green Invoice for this client, and it is not known yet whether it was issued',
    );
  }

  return { recipients, problems, warnings, isUnconfirmed };
}

/** Whether both are the same kind of document for the same client and sum, whatever they say. */
const isAlikeInput = (input: DocumentIssueInput, other: DocumentIssueInput): boolean =>
  input.client?.id === other.client?.id &&
  input.type === other.type &&
  input.currency === other.currency &&
  isSameAmount(billedAmount(input), billedAmount(other));
