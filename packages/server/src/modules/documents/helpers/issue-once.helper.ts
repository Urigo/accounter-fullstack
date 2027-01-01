import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import { findIssuedTwin, issueKey } from './contracts-billing.helper.js';

/**
 * What is being issued right now, by `issueKey`. A batch sent twice at once is caught here: neither
 * of its copies has stored a document the other could find. Shared by all requests of the process.
 */
const beingIssued = new Set<string>();

/**
 * Runs `issue`, unless the client already has a document that says exactly the same: issuing bills
 * and emails the client, and cannot be undone.
 */
export async function issueOnce<T>(
  injector: Injector,
  ownerId: string,
  document: DocumentIssueInput,
  issue: () => Promise<T>,
): Promise<T> {
  const key = issueKey(document, ownerId);
  if (!key || !document.client) {
    return issue();
  }
  if (beingIssued.has(key)) {
    throw new GraphQLError('The same document is already being issued');
  }
  beingIssued.add(key);
  try {
    const clientDocuments = await injector
      .get(IssuedDocumentsProvider)
      .getIssuedDocumentsByClientIdLoader.load(document.client.id);
    const twin = findIssuedTwin(document, ownerId, clientDocuments);
    if (twin) {
      throw new GraphQLError(
        `The same document was already issued: ${twin.serial_number ?? twin.id}`,
      );
    }
    return await issue();
  } finally {
    beingIssued.delete(key);
  }
}
