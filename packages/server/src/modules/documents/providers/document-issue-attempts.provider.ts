import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IClaimDocumentIssueParams,
  IClaimDocumentIssueQuery,
  IGetDocumentIssueAttemptsQuery,
  IGetDocumentIssueAttemptsResult,
  IGetKnownGreenInvoiceIdsQuery,
  IMarkDocumentIssuedQuery,
  IMarkDocumentSentQuery,
  IMarkIssuedDocumentSavedQuery,
  IReleaseAbandonedDocumentIssueQuery,
  IReleaseDocumentIssueQuery,
} from '../types.js';

// The queries here take clock_timestamp(), as now() is when the transaction began: the time before a
// call to Green Invoice, when a read came before it.

// Nothing comes back when an unsaved attempt at the same document, or the same bill, is there.
const claimDocumentIssue = sql<IClaimDocumentIssueQuery>`
  INSERT INTO accounter_schema.document_issue_attempts
    (owner_id, content_key, input, charge_id, contract_id, billing_period, created_at)
  VALUES (
    $ownerId!,
    $contentKey!,
    $input!,
    $chargeId,
    $contractId,
    $billingPeriod,
    clock_timestamp()
  )
  ON CONFLICT DO NOTHING
  RETURNING id;`;

const getDocumentIssueAttempts = sql<IGetDocumentIssueAttemptsQuery>`
  SELECT
    attempt.*,
    EXISTS (
      SELECT 1
      FROM accounter_schema.documents_issued issued
      WHERE issued.external_id = attempt.external_id
    ) AS "is_here!"
  FROM accounter_schema.document_issue_attempts attempt
  WHERE attempt.owner_id IN $$ownerIds
  ORDER BY attempt.created_at, attempt.id;`;

const getKnownGreenInvoiceIds = sql<IGetKnownGreenInvoiceIdsQuery>`
  SELECT external_id AS "external_id!"
  FROM accounter_schema.documents_issued
  WHERE external_id IN $$externalIds
  UNION
  SELECT external_id AS "external_id!"
  FROM accounter_schema.document_issue_attempts
  WHERE external_id IN $$externalIds;`;

const markDocumentSent = sql<IMarkDocumentSentQuery>`
  UPDATE accounter_schema.document_issue_attempts
  SET sent_at = clock_timestamp()
  WHERE id = $id! AND external_id IS NULL
  RETURNING id;`;

const markDocumentIssued = sql<IMarkDocumentIssuedQuery>`
  UPDATE accounter_schema.document_issue_attempts
  SET external_id = $externalId!
  WHERE id = $id! AND external_id IS NULL;`;

const markIssuedDocumentSaved = sql<IMarkIssuedDocumentSavedQuery>`
  UPDATE accounter_schema.document_issue_attempts
  SET saved_at = clock_timestamp()
  WHERE id = $id! AND saved_at IS NULL;`;

const releaseDocumentIssue = sql<IReleaseDocumentIssueQuery>`
  DELETE FROM accounter_schema.document_issue_attempts
  WHERE id = $id! AND external_id IS NULL;`;

// The times are compared here, not by the caller: the one who holds it may hand it over meanwhile.
const releaseAbandonedDocumentIssue = sql<IReleaseAbandonedDocumentIssueQuery>`
  DELETE FROM accounter_schema.document_issue_attempts
  WHERE id = $id!
    AND external_id IS NULL
    AND created_at < clock_timestamp() - make_interval(mins => $unsentMinutes!)
    AND (
      sent_at IS NULL
      OR sent_at < clock_timestamp() - make_interval(mins => $sentMinutes!)
    )
  RETURNING id;`;

/** `is_here`: the document it issued is among the issued documents of this database. */
export type DocumentIssueAttempt = Omit<IGetDocumentIssueAttemptsResult, 'input'> & {
  input: DocumentIssueInput;
};

/** For how long an attempt is left to whoever holds it, when it was not handed over. */
const UNSENT_MINUTES = 2;
/**
 * For how long after it was handed over a document that is not in Green Invoice may still turn up
 * there. Far longer than any answer takes, as giving up too early is what would issue it twice.
 */
const SENT_MINUTES = 10;

/**
 * The documents handed to Green Invoice, each written down before it is. Every write here is on its
 * own, never inside a `transaction()`: it has to be in the database before the next step is taken.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DocumentIssueAttemptsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** The id of the right to issue the document. Null: another attempt at it holds that right. */
  public async claim(
    params: Omit<IClaimDocumentIssueParams, 'input'> & { input: DocumentIssueInput },
  ): Promise<string | null> {
    const [attempt] = await claimDocumentIssue.run(
      { ...params, input: JSON.stringify(params.input) },
      this.db,
    );
    return attempt?.id ?? null;
  }

  private async batchAttemptsByOwnerIds(
    ownerIds: readonly string[],
  ): Promise<DocumentIssueAttempt[][]> {
    const attempts = await getDocumentIssueAttempts.run(
      { ownerIds: [...new Set(ownerIds)] },
      this.db,
    );
    return ownerIds.map(id =>
      attempts
        .filter(({ owner_id }) => owner_id === id)
        // `claim` is the only one to write the input
        .map(attempt => ({ ...attempt, input: attempt.input as DocumentIssueInput })),
    );
  }

  /** Every attempt of a business, oldest first. Not cached, as other requests write them too. */
  public getAttemptsByOwnerIdLoader = new DataLoader(
    (ownerIds: readonly string[]) => this.batchAttemptsByOwnerIds(ownerIds),
    { cache: false },
  );

  /** Which of these Green Invoice documents are saved here, or belong to an attempt. */
  public async getKnownExternalIds(externalIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (externalIds.length === 0) {
      return new Set();
    }
    const known = await getKnownGreenInvoiceIds.run({ externalIds: [...externalIds] }, this.db);
    return new Set(known.map(({ external_id }) => external_id));
  }

  /** To call right before the document is handed over. False: the claim was given to another. */
  public async markSent(id: string): Promise<boolean> {
    return (await markDocumentSent.run({ id }, this.db)).length > 0;
  }

  public async markIssued(id: string, externalId: string): Promise<void> {
    await markDocumentIssued.run({ id, externalId }, this.db);
  }

  public async markSaved(id: string): Promise<void> {
    await markIssuedDocumentSaved.run({ id }, this.db);
  }

  /** Gives up one's own claim: the document was not issued. */
  public async release(id: string): Promise<void> {
    await releaseDocumentIssue.run({ id }, this.db);
  }

  /** Gives up another's claim, if it was left behind: whether it was. */
  public async releaseAbandoned(id: string): Promise<boolean> {
    const released = await releaseAbandonedDocumentIssue.run(
      { id, unsentMinutes: UNSENT_MINUTES, sentMinutes: SENT_MINUTES },
      this.db,
    );
    return released.length > 0;
  }
}
