import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { _DOLLAR_defs_Document } from '@accounter/green-invoice-graphql';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { getLogger } from '../../../observability/log.js';
import { DocumentType } from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/index.js';
import {
  GreenInvoiceClientProvider,
  upstreamErrorDetails,
} from '../../app-providers/green-invoice-client.js';
import {
  greenInvoiceToDocumentStatus,
  normalizeGreenInvoiceDocumentType,
} from '../../green-invoice/helpers/green-invoice.helper.js';
import { DocumentIssueAttemptsProvider } from '../providers/document-issue-attempts.provider.js';
import type { IGetIssuedDocumentsByClientIdsResult } from '../types.js';
import {
  comparedText,
  isSameAmount,
  sumOfLines,
  sumOfPayments,
} from './document-content.helper.js';

/*
 * The documents that Green Invoice has and this database does not: made on Green Invoice's own site,
 * or issued from here while the answer was lost.
 */

const { log } = getLogger(import.meta.url);

/** Whether the document in Green Invoice is the one that was asked for. */
export function isIssuedFrom(input: DocumentIssueInput, document: _DOLLAR_defs_Document): boolean {
  const says = (asked: string | null | undefined, got: string | null | undefined): boolean =>
    !comparedText(asked) || comparedText(asked) === comparedText(got);
  const lines =
    document.income?.reduce((sum, line) => sum + (line ? line.price * line.quantity : 0), 0) ?? 0;
  const payments = document.payment?.reduce((sum, payment) => sum + (payment?.price ?? 0), 0) ?? 0;
  // A receipt is for its payments, and a bill for its lines: the others may not be on it
  const isForLines = input.type !== DocumentType.Receipt;
  const isForPayments =
    input.type === DocumentType.Receipt || input.type === DocumentType.InvoiceReceipt;
  return (
    normalizeGreenInvoiceDocumentType(document.type) === input.type &&
    formatCurrency(document.currency) === input.currency &&
    (!input.date || document.documentDate === input.date) &&
    says(input.description, document.description) &&
    says(input.remarks, document.remarks) &&
    (!isForLines || isSameAmount(lines, sumOfLines(input.income))) &&
    (!isForPayments || isSameAmount(payments, sumOfPayments(input.payment)))
  );
}

/**
 * Those of the Green Invoice documents that are not here, and that no attempt lays claim to. An
 * attempt saves its own: it knows which charge the document is for, and which contract it bills.
 */
export async function leaveOutKnown(
  injector: Injector,
  ownerId: string,
  documents: readonly _DOLLAR_defs_Document[],
): Promise<_DOLLAR_defs_Document[]> {
  if (documents.length === 0) {
    return [];
  }
  const provider = injector.get(DocumentIssueAttemptsProvider);
  const unanswered = (await provider.getAttemptsByOwnerIdLoader.load(ownerId)).filter(
    ({ sent_at, external_id }) => sent_at && !external_id,
  );
  // After the attempts: one that got its answer meanwhile is then known by it
  const known = await provider.getKnownExternalIds(documents.map(({ id }) => id));
  return documents.filter(
    document =>
      !known.has(document.id) && !unanswered.some(({ input }) => isIssuedFrom(input, document)),
  );
}

/**
 * A client's documents that are only in Green Invoice, as they would be here after a sync: as far as
 * a check of what was issued looks at them. Throws when Green Invoice does not list its documents.
 */
export async function getDocumentsNotHere(
  injector: Injector,
  ownerId: string,
  clientId: string,
  greenInvoiceClientId: string,
): Promise<IGetIssuedDocumentsByClientIdsResult[]> {
  const newest = await injector
    .get(GreenInvoiceClientProvider)
    .getNewestDocuments()
    .catch((error: unknown) => {
      log('warn', 'green-invoice-documents-not-listed', { ...upstreamErrorDetails(error) });
      throw new GraphQLError(
        'Green Invoice did not list its documents, so it is not known what was issued there',
      );
    });
  const notHere = await leaveOutKnown(
    injector,
    ownerId,
    newest.filter(({ client }) => client.id === greenInvoiceClientId),
  );
  return notHere.map(
    document =>
      ({
        id: document.id,
        external_id: document.id,
        owner_id: ownerId,
        creditor_id: ownerId,
        debtor_id: clientId,
        type: normalizeGreenInvoiceDocumentType(document.type),
        status: greenInvoiceToDocumentStatus(document.status),
        serial_number: document.number,
        date: document.documentDate,
        currency_code: formatCurrency(document.currency),
        total_amount: document.amount,
        vat_amount: document.vat,
        description: document.description || null,
        remarks: document.remarks || null,
        linked_document_ids: null,
        charge_id: null,
      }) as IGetIssuedDocumentsByClientIdsResult,
  );
}
