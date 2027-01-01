import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type {
  _DOLLAR_defs_addDocumentRequest_Input,
  _DOLLAR_defs_Document,
} from '@accounter/green-invoice-graphql';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { getLogger, type LogFields } from '../../../observability/log.js';
import { sleep, withTimeout } from '../../../shared/helpers/index.js';
import {
  cleanUpstreamMessage,
  GreenInvoiceClientProvider,
  upstreamErrorDetails,
} from '../../app-providers/green-invoice-client.js';
import { retryOnRateLimit } from '../../app-providers/green-invoice-rate-limit.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { ContractsProvider } from '../../contracts/providers/contracts.provider.js';
import { parseStoredClientIntegrations } from '../../financial-entities/helpers/clients.helper.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import {
  convertDocumentInputIntoGreenInvoiceInput,
  insertNewDocumentFromGreenInvoice,
  normalizeGreenInvoiceDocumentType,
} from '../../green-invoice/helpers/green-invoice.helper.js';
import {
  DocumentIssueAttemptsProvider,
  type DocumentIssueAttempt,
} from '../providers/document-issue-attempts.provider.js';
import { DocumentsProvider } from '../providers/documents.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import { billingPeriodOf } from './contracts-billing.helper.js';
import { contentKey } from './document-content.helper.js';
import { isIssuedFrom } from './documents-not-here.helper.js';
import { checkDocumentIssue } from './issue-check.helper.js';
import { getOpenLinkedDocumentIds, validateDocumentLinkType } from './issue-document.helper.js';

/*
 * Issues a document, at most once.
 *
 * Green Invoice issues and emails whatever it is sent, and cannot be told that two requests are one.
 * So the right to issue a document is claimed in the database first, where one attempt at a time can
 * hold it, and is given up only once the document is known not to have been issued:
 *
 * 1. claim: refused while another attempt at the same document, or at the same bill, is open;
 * 2. check: all that `checkDocumentIssue` finds, now that nobody else can issue it meanwhile;
 * 3. send: a refusal gives the claim up. No answer does not: Green Invoice is asked what it has;
 * 4. save: tried a few times, and again by whoever tries to issue the document later.
 *
 * Wherever this stops (a lost connection, a restart, an error), the attempt says how far it got, and
 * `settleAttempt` takes it from there.
 */

const { log } = getLogger(import.meta.url);

/** How long Green Invoice has to issue the document. Mostly it takes a second or two. */
const ANSWER_TIMEOUT_MS = 60_000;
/** How long it has to list its documents, after that. */
const LIST_TIMEOUT_MS = 20_000;
/** An attempt this fresh is still on its way, not stuck. */
const UNDER_WAY_MS = 90_000;
/** When to look in Green Invoice for a document it did not confirm. */
const LOOK_AFTER_MS = [2000, 5000];
/** How far apart the clocks here and there may be. */
const CLOCK_DIFFERENCE_MS = 5 * 60_000;
const SAVE_TRIES = 3;
const SAVE_AGAIN_AFTER_MS = 1000;
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

const BEING_ISSUED = 'This document is being issued right now';
const NO_ANSWER =
  'Green Invoice did not confirm this document, so it may have been issued. Try again in a few minutes. It is looked for there first, and not issued twice';
const NOT_SAVED =
  'This document was issued, but it could not be saved here. Try again. It is saved then, and not issued twice';

/** What a log line says of a failure. The error's own message can hold what was sent. */
const failureOf = (error: unknown): LogFields => ({
  ...upstreamErrorDetails(error),
  message: cleanUpstreamMessage(error instanceof Error ? error.message : String(error)),
});

/** Thrown for a document that may be out, or is: sent and not confirmed, or not saved here. */
class UnconfirmedError extends GraphQLError {}

/** Whether the document may have been issued, though it failed. */
export const isUnconfirmed = (error: unknown): boolean => error instanceof UnconfirmedError;

/** Whether it failed because Green Invoice did not say what became of the document. */
export const isUnanswered = (error: unknown): boolean =>
  error instanceof UnconfirmedError && error.message === NO_ANSWER;

type IssueRequest = {
  input: DocumentIssueInput;
  sendEmail: boolean;
  emailContent?: string | null;
  attachment?: boolean | null;
  /** Where the document goes. None: the charge of the first linked document, or a new one */
  chargeId?: string | null;
};

type SavedDocument = NonNullable<
  Awaited<ReturnType<DocumentsProvider['getDocumentsByIdLoader']['load']>>
>;

type Attempt = Pick<DocumentIssueAttempt, 'id' | 'owner_id' | 'input' | 'charge_id' | 'created_at'>;

/** The document, saved here, whoever issued it. Throws when it was not issued, or may not be. */
export async function issueOnce(
  injector: Injector,
  ownerId: string,
  request: IssueRequest,
): Promise<SavedDocument> {
  validateDocumentLinkType(request.input);
  const claimed = await claim(injector, ownerId, request);
  if ('issued' in claimed) {
    return claimed.issued;
  }
  const { attempt } = claimed;

  let input: _DOLLAR_defs_addDocumentRequest_Input;
  try {
    input = await prepare(injector, attempt, request);
  } catch (error) {
    await giveUp(injector, attempt);
    throw error;
  }
  return save(injector, attempt, await send(injector, attempt, input));
}

async function claim(
  injector: Injector,
  ownerId: string,
  { input, chargeId }: IssueRequest,
): Promise<{ attempt: Attempt } | { issued: SavedDocument }> {
  const attempts = injector.get(DocumentIssueAttemptsProvider);
  const key = contentKey(input);
  const contract = input.billing
    ? await injector.get(ContractsProvider).getContractsByIdLoader.load(input.billing.contractId)
    : null;
  const contractId = contract?.id ?? null;
  const billingPeriod =
    contract && input.billing ? billingPeriodOf(contract, input.billing.issueMonth) : null;

  const tryToClaim = async (): Promise<{ attempt: Attempt } | null> => {
    const created_at = new Date();
    const id = await attempts.claim({
      ownerId,
      contentKey: key,
      input,
      chargeId,
      contractId,
      billingPeriod,
    });
    return id === null
      ? null
      : { attempt: { id, owner_id: ownerId, input, charge_id: chargeId ?? null, created_at } };
  };

  const claimed = await tryToClaim();
  if (claimed) {
    return claimed;
  }
  const holder = (await attempts.getAttemptsByOwnerIdLoader.load(ownerId)).find(
    attempt =>
      !attempt.saved_at &&
      (contractId
        ? attempt.contract_id === contractId && attempt.billing_period === billingPeriod
        : !attempt.contract_id && attempt.content_key === key),
  );
  if (holder) {
    const settled = await settleAttempt(injector, holder);
    if (settled.status === 'UNKNOWN') {
      throw new UnconfirmedError(settled.reason);
    }
    if (settled.status === 'SAVED' && holder.content_key === key) {
      return { issued: settled.document };
    }
  }
  const claimedAfterAll = await tryToClaim();
  if (!claimedAfterAll) {
    throw new UnconfirmedError(BEING_ISSUED);
  }
  return claimedAfterAll;
}

/** Gives up the claim of a document that was not issued. */
async function giveUp(injector: Injector, { id }: Attempt): Promise<void> {
  try {
    await injector.get(DocumentIssueAttemptsProvider).release(id);
  } catch (error) {
    // It is given up once it is old enough, then
    log('error', 'document-issue-claim-kept', { attemptId: id, ...failureOf(error) });
  }
}

/** Checks the document, and makes it what Green Invoice is sent. */
async function prepare(
  injector: Injector,
  { id, owner_id }: Attempt,
  { input, sendEmail, emailContent, attachment, chargeId }: IssueRequest,
): Promise<_DOLLAR_defs_addDocumentRequest_Input> {
  const { problems } = await checkDocumentIssue(injector, owner_id, input, {
    sendEmail,
    attemptId: id,
  });
  if (problems[0]) {
    throw new GraphQLError(problems[0]);
  }
  if (chargeId) {
    const charge = await injector.get(ChargesProvider).getChargeByIdLoader.load(chargeId);
    if (charge?.owner_id !== owner_id) {
      throw new GraphQLError(`Charge with ID "${chargeId}" not found`);
    }
  }
  const converted = await convertDocumentInputIntoGreenInvoiceInput(input, injector);
  return {
    ...converted,
    // With no address, Green Invoice emails nobody
    client:
      converted.client && (sendEmail ? converted.client : { ...converted.client, emails: [] }),
    emailContent: emailContent ?? undefined,
    attachment: attachment ?? true,
  };
}

/** What Green Invoice refused the document for. Null: it may have been issued all the same. */
function refusalOf(error: unknown): GraphQLError | null {
  const { status, upstreamMessage } = upstreamErrorDetails(error) ?? {};
  // 408 says that it took too long, not that it was refused
  if (!status || status < 400 || status >= 500 || status === 408) {
    return null;
  }
  const reason = upstreamMessage ?? `HTTP ${status}`;
  return new GraphQLError(`Green Invoice refused the document: ${reason}`);
}

/** Hands the document over, once. Its Green Invoice id. */
async function send(
  injector: Injector,
  attempt: Attempt,
  input: _DOLLAR_defs_addDocumentRequest_Input,
): Promise<string> {
  const attempts = injector.get(DocumentIssueAttemptsProvider);
  let isHandedOver = false;
  try {
    const answer = await retryOnRateLimit(async () => {
      isHandedOver = false;
      if (!(await attempts.markSent(attempt.id))) {
        throw new UnconfirmedError(BEING_ISSUED);
      }
      isHandedOver = true;
      return withTimeout(
        injector.get(GreenInvoiceClientProvider).addDocuments({ input }),
        ANSWER_TIMEOUT_MS,
      );
    });
    if (answer && 'id' in answer && answer.id) {
      return answer.id;
    }
    log('error', 'document-issue-unconfirmed', {
      attemptId: attempt.id,
      detail: 'answered without a document id',
      code: answer && 'errorCode' in answer ? (answer.errorCode ?? null) : null,
    });
  } catch (error) {
    const refusal = isHandedOver ? refusalOf(error) : error;
    if (refusal) {
      await giveUp(injector, attempt);
      throw refusal;
    }
    log('error', 'document-issue-unconfirmed', { attemptId: attempt.id, ...failureOf(error) });
  }

  for (const ms of LOOK_AFTER_MS) {
    await sleep(ms);
    try {
      const found = await findInGreenInvoice(injector, attempt);
      if (found.externalId) {
        return found.externalId;
      }
    } catch (error) {
      log('warn', 'document-issue-not-looked-up', { attemptId: attempt.id, ...failureOf(error) });
    }
  }
  throw new UnconfirmedError(NO_ANSWER);
}

const createdAt = ({ creationDate }: _DOLLAR_defs_Document): number => creationDate * 1000;

/** All that was created in Green Invoice since then. Throws rather than leave some of it out. */
async function getDocumentsCreatedSince(
  injector: Injector,
  since: number,
): Promise<_DOLLAR_defs_Document[]> {
  const created: _DOLLAR_defs_Document[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await retryOnRateLimit(() =>
      withTimeout(
        injector.get(GreenInvoiceClientProvider).searchDocuments({
          input: { pageSize: PAGE_SIZE, sort: 'creationDate', page },
        }),
        LIST_TIMEOUT_MS,
      ),
    );
    if (!result?.items) {
      throw new Error('Green Invoice did not list its documents');
    }
    const documents = result.items.filter(document => document !== null);
    created.push(...documents.filter(document => createdAt(document) >= since));
    if (result.items.length < PAGE_SIZE) {
      return created;
    }
    const newest = createdAt(documents[0]!);
    const oldest = createdAt(documents.at(-1)!);
    if (newest < oldest) {
      throw new Error('Green Invoice did not list its documents newest first');
    }
    if (oldest < since) {
      return created;
    }
  }
  throw new Error('Green Invoice has too many new documents to look through');
}

/**
 * Looks for the document among those created in Green Invoice since the attempt. `others` are the
 * numbers of documents that are not known here and may be it, though they do not say the same.
 */
async function findInGreenInvoice(
  injector: Injector,
  { input, created_at }: Attempt,
): Promise<{ externalId?: string; others: string[] }> {
  const since = created_at.getTime() - CLOCK_DIFFERENCE_MS;
  const created = (await getDocumentsCreatedSince(injector, since)).filter(
    ({ type }) => normalizeGreenInvoiceDocumentType(type) === input.type,
  );
  const known = await injector
    .get(DocumentIssueAttemptsProvider)
    .getKnownExternalIds(created.map(({ id }) => id));
  const clients = injector.get(ClientsProvider);
  const client = input.client && (await clients.getClientByIdLoader.load(input.client.id));
  const greenInvoiceId = parseStoredClientIntegrations(client?.integrations).greenInvoiceId;

  const others: string[] = [];
  for (const document of created.filter(({ id }) => !known.has(id))) {
    const isOwn = !!greenInvoiceId && document.client.id === greenInvoiceId;
    if (isOwn && isIssuedFrom(input, document)) {
      return { externalId: document.id, others: [] };
    }
    // Of a client that is not here: this one's, if its Green Invoice id was changed meanwhile
    const isOfAnother =
      !isOwn &&
      !!document.client.id &&
      !!(await clients.getClientByGreenInvoiceIdLoader.load(document.client.id));
    if (!isOfAnother) {
      others.push(document.number);
    }
  }
  return { others };
}

/** Saves an issued document here. Nothing changes when it was saved already. */
async function save(
  injector: Injector,
  attempt: Attempt,
  externalId: string,
): Promise<SavedDocument> {
  const attempts = injector.get(DocumentIssueAttemptsProvider);
  for (let tries = 1; ; tries += 1) {
    try {
      await attempts.markIssued(attempt.id, externalId);
      const document = await store(injector, attempt, externalId);
      await attempts.markSaved(attempt.id);
      return document;
    } catch (error) {
      log('error', 'issued-document-not-saved', {
        attemptId: attempt.id,
        externalId,
        tries,
        ...failureOf(error),
      });
      if (tries === SAVE_TRIES) {
        throw new UnconfirmedError(NOT_SAVED);
      }
      await sleep(SAVE_AGAIN_AFTER_MS);
    }
  }
}

async function store(
  injector: Injector,
  { owner_id, charge_id, input }: Attempt,
  externalId: string,
): Promise<SavedDocument> {
  const greenInvoice = injector.get(GreenInvoiceClientProvider);
  const issuedDocuments = injector.get(IssuedDocumentsProvider);

  // A cancelling link makes Green Invoice cancel the linked documents on its own (and closing one
  // that is no longer open fails), so only plainly linked documents are closed here - and only those
  // still open: a partial credit links to an invoice-receipt that is already closed.
  const isCancellation = input.linkType === 'CANCEL';
  const linkedIds = [...(input.linkedDocumentIds ?? [])];
  const settledIds = isCancellation
    ? linkedIds
    : await getOpenLinkedDocumentIds(injector, linkedIds);
  if (!isCancellation) {
    await Promise.all(
      settledIds.map(id =>
        greenInvoice.closeDocument(id).catch(error => {
          log('error', 'linked-document-not-closed', { externalId: id, ...failureOf(error) });
        }),
      ),
    );
  }

  const saved = await issuedDocuments.getIssuedDocumentsByExternalIdLoader
    .clear(externalId)
    .load(externalId);
  let documentId = saved?.id;
  if (!documentId) {
    greenInvoice.invalidateDocument(externalId);
    const document = await greenInvoice.documentLoader.load(externalId);
    // An error can also come as the answer itself, which has no id
    if (document?.id !== externalId) {
      throw new Error('Green Invoice does not show the document it issued');
    }
    ({ id: documentId } = await insertNewDocumentFromGreenInvoice(
      injector,
      document,
      owner_id,
      charge_id,
    ));
  }

  await Promise.all(
    settledIds.map(id =>
      issuedDocuments.updateIssuedDocumentByExternalId({
        externalId: id,
        status: isCancellation ? 'CANCELLED_BY_OTHER_DOC' : 'CLOSED',
      }),
    ),
  );

  const document = await injector
    .get(DocumentsProvider)
    .getDocumentsByIdLoader.clear(documentId)
    .load(documentId);
  if (!document) {
    throw new Error('The saved document is not here');
  }
  return document;
}

export type SettledAttempt =
  | { status: 'SAVED'; document: SavedDocument }
  /** The claim was given up, so the document can be issued */
  | { status: 'NOT_ISSUED' }
  | { status: 'UNKNOWN'; reason: string };

/** Finds out what became of an attempt that is not saved, and finishes it. Issues nothing. */
export async function settleAttempt(
  injector: Injector,
  attempt: DocumentIssueAttempt,
): Promise<SettledAttempt> {
  let externalId = attempt.external_id ?? undefined;
  try {
    if (!externalId && attempt.sent_at) {
      const found = await findInGreenInvoice(injector, attempt);
      if (!found.externalId && found.others.length > 0) {
        return {
          status: 'UNKNOWN',
          reason: `Green Invoice has a newer document of this client that is not here: ${found.others.join(', ')}. Use Pull Green Invoice Documents in the user menu, and try again`,
        };
      }
      externalId = found.externalId;
    }
    if (!externalId) {
      if (await injector.get(DocumentIssueAttemptsProvider).releaseAbandoned(attempt.id)) {
        return { status: 'NOT_ISSUED' };
      }
      const lastSeen = (attempt.sent_at ?? attempt.created_at).getTime();
      return {
        status: 'UNKNOWN',
        reason: Date.now() - lastSeen < UNDER_WAY_MS ? BEING_ISSUED : NO_ANSWER,
      };
    }
  } catch (error) {
    log('error', 'document-issue-not-settled', { attemptId: attempt.id, ...failureOf(error) });
    return { status: 'UNKNOWN', reason: NO_ANSWER };
  }
  try {
    return { status: 'SAVED', document: await save(injector, attempt, externalId) };
  } catch {
    return { status: 'UNKNOWN', reason: NOT_SAVED };
  }
}

/** Settles all of a business's attempts that are not saved here, one after the other. */
export async function settleAttempts(
  injector: Injector,
  ownerId: string,
): Promise<{ attempt: DocumentIssueAttempt; settled: SettledAttempt }[]> {
  const attempts = await injector
    .get(DocumentIssueAttemptsProvider)
    .getAttemptsByOwnerIdLoader.load(ownerId);
  const results: { attempt: DocumentIssueAttempt; settled: SettledAttempt }[] = [];
  for (const attempt of attempts.filter(({ saved_at, is_here }) => !saved_at || !is_here)) {
    results.push({ attempt, settled: await settleAttempt(injector, attempt) });
  }
  return results;
}
