import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetNetSuitePaymentBatchBeingPostedParams,
  IGetNetSuitePaymentBatchBeingPostedQuery,
  IGetNetSuitePaymentBatchesQuery,
  IGetNetSuitePaymentBatchesResult,
  IGetNetSuitePaymentItemsQuery,
  IGetNetSuitePaymentItemsResult,
  IGetOpenNetSuitePaymentItemsQuery,
  IGetOpenNetSuitePaymentItemsResult,
  IInsertNetSuitePaymentBatchParams,
  IInsertNetSuitePaymentBatchQuery,
  IInsertNetSuitePaymentItemsParams,
  IInsertNetSuitePaymentItemsQuery,
  ILockNetSuitePaymentBatchesQuery,
  ILockNetSuitePaymentBatchQuery,
  ILockNetSuitePaymentBatchResult,
  ISetNetSuitePaymentBatchPostingParams,
  ISetNetSuitePaymentBatchPostingQuery,
  ISetNetSuitePaymentBatchStatusParams,
  ISetNetSuitePaymentBatchStatusQuery,
  ISetNetSuitePaymentItemsResultParams,
  ISetNetSuitePaymentItemsResultQuery,
} from '../types.js';

const getNetSuitePaymentBatches = sql<IGetNetSuitePaymentBatchesQuery>`
  SELECT *
  FROM accounter_schema.netsuite_payment_batches
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND ($id::UUID IS NULL OR id = $id)
  ORDER BY payment_date DESC, created_at DESC;`;

const lockNetSuitePaymentBatches = sql<ILockNetSuitePaymentBatchesQuery>`
  SELECT pg_advisory_xact_lock(
    hashtextextended(format('netsuite-payment-batches:%s', $ownerId!::UUID), 0)
  ) AS locked;`;

// Telling NetSuite takes a minute or two, and an attempt that a restart cut off ends after ten.
const lockNetSuitePaymentBatch = sql<ILockNetSuitePaymentBatchQuery>`
  SELECT *,
    COALESCE(posting_since > now() - INTERVAL '10 minutes', FALSE) AS "is_being_posted!"
  FROM accounter_schema.netsuite_payment_batches
  WHERE id = $id!
    AND owner_id = $ownerId!
  FOR UPDATE;`;

const getNetSuitePaymentBatchBeingPosted = sql<IGetNetSuitePaymentBatchBeingPostedQuery>`
  SELECT name
  FROM accounter_schema.netsuite_payment_batches
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND posting_since > now() - INTERVAL '10 minutes'
  LIMIT 1;`;

const insertNetSuitePaymentBatch = sql<IInsertNetSuitePaymentBatchQuery>`
  INSERT INTO accounter_schema.netsuite_payment_batches (
    id, owner_id, netsuite_account_id, name, payment_date, payment_account_id, method, created_by
  )
  VALUES (
    $id!, $ownerId!, $netsuiteAccountId!, $name!, $paymentDate!, $paymentAccountId!, $method!,
    $createdBy
  )
  ON CONFLICT (owner_id, netsuite_account_id, name) DO NOTHING
  RETURNING *;`;

const insertNetSuitePaymentItems = sql<IInsertNetSuitePaymentItemsQuery>`
  INSERT INTO accounter_schema.netsuite_payment_batch_items (
    batch_id, owner_id, transaction_type, transaction_id, transaction_line, transaction_number,
    entity_id, entity_name, legal_name, tax_id, bank_code, branch_number, account_number,
    payable_account_id, subsidiary_id, currency, due_date, open_amount, withholding_rate,
    withholding_amount, amount, memo
  )
  VALUES $$items(
    batchId!, ownerId!, transactionType!, transactionId!, transactionLine, transactionNumber,
    entityId!, entityName!, legalName, taxId, bankCode, branchNumber, accountNumber,
    payableAccountId!, subsidiaryId, currency!, dueDate, openAmount!, withholdingRate!,
    withholdingAmount!, amount!, memo
  )
  RETURNING id;`;

// A payment that NetSuite gave no answer about can arrive there for a few minutes more.
const getNetSuitePaymentItems = sql<IGetNetSuitePaymentItemsQuery>`
  SELECT *,
    COALESCE(unanswered_at > now() - INTERVAL '10 minutes', FALSE) AS "may_still_arrive!"
  FROM accounter_schema.netsuite_payment_batch_items
  WHERE batch_id IN $$batchIds!
  ORDER BY entity_name, due_date, transaction_id;`;

const getOpenNetSuitePaymentItems = sql<IGetOpenNetSuitePaymentItemsQuery>`
  SELECT i.transaction_id, i.transaction_line, b.name AS batch_name
  FROM accounter_schema.netsuite_payment_batch_items i
  JOIN accounter_schema.netsuite_payment_batches b ON b.id = i.batch_id
  WHERE b.owner_id = $ownerId!
    AND b.netsuite_account_id = $netsuiteAccountId!
    AND b.status IN ('DRAFT', 'FILE_CREATED')
    AND i.netsuite_payment_id IS NULL;`;

const setNetSuitePaymentBatchStatus = sql<ISetNetSuitePaymentBatchStatusQuery>`
  UPDATE accounter_schema.netsuite_payment_batches
  SET status = $status!,
    file_created_at = CASE WHEN $status = 'FILE_CREATED' THEN now() ELSE file_created_at END,
    posted_at = CASE WHEN $status = 'POSTED' THEN now() ELSE posted_at END
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING *;`;

const setNetSuitePaymentBatchPosting = sql<ISetNetSuitePaymentBatchPostingQuery>`
  UPDATE accounter_schema.netsuite_payment_batches
  SET posting_since = CASE WHEN $isPosting!::BOOLEAN THEN now() END
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING id;`;

// A payment that NetSuite has stays, whatever a later attempt says.
const setNetSuitePaymentItemsResult = sql<ISetNetSuitePaymentItemsResultQuery>`
  UPDATE accounter_schema.netsuite_payment_batch_items
  SET netsuite_payment_id = COALESCE($netsuitePaymentId, netsuite_payment_id),
    last_error = CASE
      WHEN COALESCE($netsuitePaymentId, netsuite_payment_id) IS NULL THEN $error::TEXT
    END,
    unanswered_at = CASE WHEN $isUnanswered!::BOOLEAN THEN now() ELSE unanswered_at END
  WHERE owner_id = $ownerId!
    AND id IN $$ids!
  RETURNING id;`;

export type NetSuitePaymentBatchRow = IGetNetSuitePaymentBatchesResult;
export type NetSuitePaymentItemRow = IGetNetSuitePaymentItemsResult;

function batchNotFound(): GraphQLError {
  return new GraphQLError('This payment batch was not found', {
    extensions: { code: 'NOT_FOUND' },
  });
}

/** Batches of open NetSuite bills and expenses that are paid together */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuitePaymentsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Newest payment date first */
  public getBatches(
    ownerId: string,
    netsuiteAccountId: string,
  ): Promise<NetSuitePaymentBatchRow[]> {
    return getNetSuitePaymentBatches.run({ ownerId, netsuiteAccountId, id: null }, this.db);
  }

  public async requireBatch(
    ownerId: string,
    netsuiteAccountId: string,
    id: string,
  ): Promise<NetSuitePaymentBatchRow> {
    const [batch] = await getNetSuitePaymentBatches.run(
      { ownerId, netsuiteAccountId, id },
      this.db,
    );
    if (!batch) {
      throw batchNotFound();
    }
    return batch;
  }

  /** The batch, held until the scope ends so that nobody posts or cancels it meanwhile */
  public async lockBatch(
    ownerId: string,
    id: string,
    client: PoolClient,
  ): Promise<ILockNetSuitePaymentBatchResult> {
    const [batch] = await lockNetSuitePaymentBatch.run({ ownerId, id }, client);
    if (!batch) {
      throw batchNotFound();
    }
    return batch;
  }

  /** Holds back anyone else who is making or posting a batch of this business, until the scope ends */
  public async lockBatches(ownerId: string, client: PoolClient): Promise<void> {
    await lockNetSuitePaymentBatches.run({ ownerId }, client);
  }

  /** Null when the business already has a batch with this name */
  public async insertBatch(
    params: IInsertNetSuitePaymentBatchParams,
    client: PoolClient,
  ): Promise<NetSuitePaymentBatchRow | null> {
    const [batch] = await insertNetSuitePaymentBatch.run(params, client);
    return batch ?? null;
  }

  public async insertItems(
    items: IInsertNetSuitePaymentItemsParams['items'],
    client: PoolClient,
  ): Promise<void> {
    await insertNetSuitePaymentItems.run({ items }, client);
  }

  public itemsByBatchLoader = new DataLoader(async (batchIds: readonly string[]) => {
    const rows = await getNetSuitePaymentItems.run({ batchIds }, this.db);
    return filterByKeys(batchIds, rows, row => row.batch_id);
  });

  public getItems(batchId: string, client?: PoolClient): Promise<NetSuitePaymentItemRow[]> {
    return getNetSuitePaymentItems.run({ batchIds: [batchId] }, client ?? this.db);
  }

  /** What is in a batch that NetSuite was not told about yet, with the name of the batch */
  public getOpenItems(
    ownerId: string,
    netsuiteAccountId: string,
    client?: PoolClient,
  ): Promise<IGetOpenNetSuitePaymentItemsResult[]> {
    return getOpenNetSuitePaymentItems.run({ ownerId, netsuiteAccountId }, client ?? this.db);
  }

  public async setStatus(
    params: ISetNetSuitePaymentBatchStatusParams,
    client?: PoolClient,
  ): Promise<NetSuitePaymentBatchRow> {
    const [batch] = await setNetSuitePaymentBatchStatus.run(params, client ?? this.db);
    if (!batch) {
      throw batchNotFound();
    }
    return batch;
  }

  /** Says that NetSuite is being told about the batch, which keeps others from it, or that it ended */
  public async setPosting(
    params: ISetNetSuitePaymentBatchPostingParams,
    client?: PoolClient,
  ): Promise<void> {
    await setNetSuitePaymentBatchPosting.run(params, client ?? this.db);
  }

  /** The name of a batch that NetSuite is being told about at this moment */
  public async nameOfBatchBeingPosted(
    params: IGetNetSuitePaymentBatchBeingPostedParams,
    client: PoolClient,
  ): Promise<string | null> {
    const [batch] = await getNetSuitePaymentBatchBeingPosted.run(params, client);
    return batch?.name ?? null;
  }

  /**
   * The NetSuite payment that paid the items, or why there is none. `isUnanswered` is true when
   * NetSuite did not answer, so it may still make the payment
   */
  public async setItemsResult({
    isUnanswered = false,
    ...params
  }: Omit<ISetNetSuitePaymentItemsResultParams, 'isUnanswered'> & {
    isUnanswered?: boolean;
  }): Promise<void> {
    await setNetSuitePaymentItemsResult.run({ ...params, isUnanswered }, this.db);
    this.itemsByBatchLoader.clearAll();
  }
}
