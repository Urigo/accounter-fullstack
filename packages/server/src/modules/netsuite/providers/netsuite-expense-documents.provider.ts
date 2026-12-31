import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IAttachExpensesToNetSuiteDocumentQuery,
  IDeleteNetSuiteDocumentQuery,
  IGetNetSuiteDocumentByNetSuiteIdParams,
  IGetNetSuiteDocumentByNetSuiteIdQuery,
  IGetNetSuiteDocumentsByIdsQuery,
  IGetNetSuiteDocumentsParams,
  IGetNetSuiteDocumentsQuery,
  IGetNetSuiteDocumentsResult,
  IGetNetSuiteEntryDueDatesQuery,
  IInsertNetSuiteDocumentParams,
  IInsertNetSuiteDocumentQuery,
  ILockNetSuiteDocumentQuery,
  IMarkNetSuiteDocumentFailedQuery,
  IMarkNetSuiteDocumentSentQuery,
  ISetExpensesOfNetSuiteDocumentPaidQuery,
  ISetExpenseTaxCodeQuery,
  IStartSendingNetSuiteDocumentQuery,
  IUpdateNetSuiteDocumentStateParams,
  IUpdateNetSuiteDocumentStateQuery,
  IUpdateNetSuiteEntryParams,
  IUpdateNetSuiteEntryQuery,
} from '../types.js';

const insertNetSuiteDocument = sql<IInsertNetSuiteDocumentQuery>`
  INSERT INTO accounter_schema.netsuite_expense_documents (
    id, owner_id, netsuite_account_id, record_type, purpose, source, employee_id,
    business_trip_id, recharged_subsidiary_id, external_id, netsuite_id, number, memo, date,
    due_date, currency, sync_state, netsuite_status, total_amount, open_amount, paid_at, synced_at
  )
  VALUES (
    $id!, $ownerId!, $netsuiteAccountId!, $recordType!, $purpose!, $source!, $employeeId!,
    $businessTripId, $rechargedSubsidiaryId, $externalId!, $netsuiteId, $number, $memo, $date!,
    $dueDate, $currency!, $syncState!, $netsuiteStatus, $totalAmount, $openAmount, $paidAt,
    $syncedAt
  )
  RETURNING *;`;

const getNetSuiteDocuments = sql<IGetNetSuiteDocumentsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_expense_documents
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND ($purpose::TEXT IS NULL OR purpose = $purpose)
    AND ($employeeId::UUID IS NULL OR employee_id = $employeeId)
    AND ($businessTripId::UUID IS NULL OR business_trip_id = $businessTripId)
    AND ($fromDate::DATE IS NULL OR date >= $fromDate)
    AND ($toDate::DATE IS NULL OR date <= $toDate)
    AND (NOT $unpaidOnly!::BOOLEAN OR paid_at IS NULL)
    -- an entry that only moves costs owes no employee anything, so it is done once NetSuite has it
    AND (
      NOT $openOnly!::BOOLEAN
      OR (paid_at IS NULL AND (purpose = 'EXPENSES' OR sync_state <> 'SYNCED'))
    )
  ORDER BY date DESC, id DESC;`;

const getNetSuiteDocumentsByIds = sql<IGetNetSuiteDocumentsByIdsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_expense_documents
  WHERE id IN $$ids!;`;

const getNetSuiteDocumentByNetSuiteId = sql<IGetNetSuiteDocumentByNetSuiteIdQuery>`
  SELECT *
  FROM accounter_schema.netsuite_expense_documents
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = $recordType!
    AND netsuite_id = $netsuiteId!
    AND employee_id = $employeeId!;`;

// An entry that owes several employees was made in NetSuite, and nobody knows when it is due.
const getNetSuiteEntryDueDates = sql<IGetNetSuiteEntryDueDatesQuery>`
  SELECT netsuite_id AS "netsuite_id!", due_date AS "due_date!"
  FROM accounter_schema.netsuite_expense_documents
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = 'JOURNAL_ENTRY'
    AND purpose = 'EXPENSES'
    AND source = 'ACCOUNTER'
    AND due_date IS NOT NULL
    AND netsuite_id IN $$netsuiteIds!;`;

const lockNetSuiteDocument = sql<ILockNetSuiteDocumentQuery>`
  SELECT *
  FROM accounter_schema.netsuite_expense_documents
  WHERE id = $id!
    AND owner_id = $ownerId!
  FOR UPDATE;`;

// One attempt can take a few minutes, and one that a restart cut off ends by itself after ten. One
// that got no answer keeps its time as well, though nothing stops it from being sent again. An entry
// that says something else since its sender stored it is for whoever changed it to send.
const startSendingNetSuiteDocument = sql<IStartSendingNetSuiteDocumentQuery>`
  UPDATE accounter_schema.netsuite_expense_documents
  SET sync_state = 'PENDING',
    sending_since = now(),
    last_error = NULL
  WHERE id = $id!
    AND owner_id = $ownerId!
    AND (
      sync_state <> 'PENDING'
      OR sending_since IS NULL
      OR sending_since < now() - INTERVAL '10 minutes'
    )
    AND (
      $memo::TEXT IS NULL
      OR (memo = $memo AND date = $date::DATE AND total_amount = $totalAmount::NUMERIC)
    )
  RETURNING *;`;

const markNetSuiteDocumentSent = sql<IMarkNetSuiteDocumentSentQuery>`
  UPDATE accounter_schema.netsuite_expense_documents
  SET sync_state = 'SYNCED',
    netsuite_id = $netsuiteId!,
    receipts_sent = $receiptsSent,
    receipts_kept = NULL,
    sending_since = NULL,
    last_error = NULL,
    synced_at = now()
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING id;`;

const markNetSuiteDocumentFailed = sql<IMarkNetSuiteDocumentFailedQuery>`
  UPDATE accounter_schema.netsuite_expense_documents
  SET sync_state = 'FAILED',
    netsuite_id = COALESCE($netsuiteId, netsuite_id),
    sending_since = CASE WHEN $mayHaveArrived!::BOOLEAN THEN sending_since END,
    last_error = $error!
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING id;`;

const updateNetSuiteDocumentState = sql<IUpdateNetSuiteDocumentStateQuery>`
  UPDATE accounter_schema.netsuite_expense_documents
  SET number = $number,
    netsuite_status = $netsuiteStatus,
    total_amount = COALESCE($totalAmount, total_amount),
    open_amount = $openAmount,
    receipts_kept = $receiptsKept,
    paid_at = $paidAt,
    synced_at = now()
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING *;`;

// `netsuite_id` is the record that NetSuite has under the external id, if it has one.
const updateNetSuiteEntry = sql<IUpdateNetSuiteEntryQuery>`
  UPDATE accounter_schema.netsuite_expense_documents
  SET external_id = $externalId!,
    netsuite_id = $netsuiteId,
    recharged_subsidiary_id = $rechargedSubsidiaryId,
    date = $date!,
    memo = $memo!,
    currency = $currency!,
    total_amount = $totalAmount!,
    sync_state = 'PENDING',
    sending_since = NULL,
    last_error = NULL
  WHERE id = $id!
    AND owner_id = $ownerId!
    AND purpose <> 'EXPENSES'
    AND (
      sync_state <> 'PENDING'
      OR sending_since IS NULL
      OR sending_since < now() - INTERVAL '10 minutes'
    )
  RETURNING id;`;

// NetSuite may still take one that is on its way, and nobody here would know of it any more. One that
// was sent again since somebody looked for it in NetSuite is another record there.
const deleteNetSuiteDocument = sql<IDeleteNetSuiteDocumentQuery>`
  DELETE FROM accounter_schema.netsuite_expense_documents
  WHERE id = $id!
    AND owner_id = $ownerId!
    AND netsuite_id IS NOT DISTINCT FROM $netsuiteId
    AND (sending_since IS NULL OR sending_since < now() - INTERVAL '10 minutes')
  RETURNING id;`;

const attachExpensesToNetSuiteDocument = sql<IAttachExpensesToNetSuiteDocumentQuery>`
  UPDATE accounter_schema.employee_expenses
  SET netsuite_document_id = $documentId!
  WHERE owner_id = $ownerId!
    AND id IN $$expenseIds!
  RETURNING id;`;

// A payment recorded in Accounter stays: NetSuite only adds what it knows.
const setExpensesOfNetSuiteDocumentPaid = sql<ISetExpensesOfNetSuiteDocumentPaidQuery>`
  UPDATE accounter_schema.employee_expenses
  SET paid_at = $paidAt!,
    status = 'PAID'
  WHERE owner_id = $ownerId!
    AND netsuite_document_id = $documentId!
    AND status = 'APPROVED'
  RETURNING id;`;

const setExpenseTaxCode = sql<ISetExpenseTaxCodeQuery>`
  UPDATE accounter_schema.employee_expenses
  SET tax_code_id = $taxCodeId
  WHERE owner_id = $ownerId!
    AND id IN $$expenseIds!
  RETURNING id;`;

export type NetSuiteDocumentRow = IGetNetSuiteDocumentsResult;
type DocumentKey = Pick<NetSuiteDocumentRow, 'owner_id' | 'id' | 'netsuite_id'>;

/** What an entry said when its sender stored it */
export type StoredEntry = { memo: string; date: TimelessDateString; totalAmount: number };

type DocumentFilters = Partial<Omit<IGetNetSuiteDocumentsParams, 'ownerId' | 'netsuiteAccountId'>>;

function documentNotFound(): GraphQLError {
  return new GraphQLError('This NetSuite document was not found', {
    extensions: { code: 'NOT_FOUND' },
  });
}

/** The NetSuite expense reports and journal entries that hold employee expenses */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteExpenseDocumentsProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Newest first */
  public getDocuments(
    ownerId: string,
    netsuiteAccountId: string,
    filters: DocumentFilters = {},
    client?: PoolClient,
  ): Promise<NetSuiteDocumentRow[]> {
    return getNetSuiteDocuments.run(
      {
        ownerId,
        netsuiteAccountId,
        purpose: filters.purpose ?? null,
        employeeId: filters.employeeId ?? null,
        businessTripId: filters.businessTripId ?? null,
        fromDate: filters.fromDate ?? null,
        toDate: filters.toDate ?? null,
        unpaidOnly: filters.unpaidOnly ?? false,
        openOnly: filters.openOnly ?? false,
      },
      client ?? this.db,
    );
  }

  public documentByIdLoader = new DataLoader(async (ids: readonly string[]) => {
    const rows = await getNetSuiteDocumentsByIds.run({ ids }, this.db);
    return findByKeys(ids, rows, row => row.id);
  });

  /** The expenses of an employee in one record of NetSuite, when they are here */
  public async findDocument(
    params: IGetNetSuiteDocumentByNetSuiteIdParams,
    client?: PoolClient,
  ): Promise<NetSuiteDocumentRow | null> {
    const [row] = await getNetSuiteDocumentByNetSuiteId.run(params, client ?? this.db);
    return row ?? null;
  }

  /**
   * When the journal entries that Accounter sent have to be paid, by their id in NetSuite, which
   * keeps no such day on an entry
   */
  public async getEntryDueDates(
    ownerId: string,
    netsuiteAccountId: string,
    netsuiteIds: readonly string[],
  ): Promise<Map<string, TimelessDateString>> {
    if (netsuiteIds.length === 0) {
      return new Map();
    }
    const rows = await getNetSuiteEntryDueDates.run(
      { ownerId, netsuiteAccountId, netsuiteIds },
      this.db,
    );
    return new Map(rows.map(row => [row.netsuite_id, row.due_date]));
  }

  /** The document as it is stored now; fails when the business has none with the id */
  public async requireDocument(ownerId: string, id: string): Promise<NetSuiteDocumentRow> {
    const [row] = await getNetSuiteDocumentsByIds.run({ ids: [id] }, this.db);
    if (row?.owner_id !== ownerId) {
      throw documentNotFound();
    }
    return row;
  }

  /** The document, held until the scope ends so that nobody sends or removes it meanwhile */
  public async lockDocument(
    ownerId: string,
    id: string,
    client: PoolClient,
  ): Promise<NetSuiteDocumentRow> {
    const [row] = await lockNetSuiteDocument.run({ ownerId, id }, client);
    if (!row) {
      throw documentNotFound();
    }
    return row;
  }

  public async insertDocument(
    params: IInsertNetSuiteDocumentParams,
    client?: PoolClient,
  ): Promise<NetSuiteDocumentRow> {
    const [row] = await insertNetSuiteDocument.run(params, client ?? this.db);
    if (!row) {
      throw new Error('Failed to store a NetSuite document');
    }
    return row;
  }

  public async attachExpenses(
    params: { ownerId: string; documentId: string; expenseIds: string[] },
    client?: PoolClient,
  ): Promise<void> {
    await attachExpensesToNetSuiteDocument.run(params, client ?? this.db);
  }

  /**
   * The document, marked as on its way to NetSuite until `markSent` or `markFailed`. Null when there
   * is nothing to send: it was removed meanwhile, somebody else is sending it at this moment, or it
   * is an entry that does not say any more what was `stored`.
   */
  public async startSending(
    ownerId: string,
    id: string,
    stored?: StoredEntry,
  ): Promise<NetSuiteDocumentRow | null> {
    const [row] = await startSendingNetSuiteDocument.run(
      {
        ownerId,
        id,
        memo: stored?.memo ?? null,
        date: stored?.date ?? null,
        totalAmount: stored?.totalAmount ?? null,
      },
      this.db,
    );
    this.documentByIdLoader.clear(id);
    return row ?? null;
  }

  public async markSent(
    params: { ownerId: string; id: string; netsuiteId: string; receiptsSent: number | null },
    client?: PoolClient,
  ): Promise<void> {
    await markNetSuiteDocumentSent.run(params, client ?? this.db);
    this.documentByIdLoader.clear(params.id);
  }

  /**
   * `mayHaveArrived` is true when NetSuite did not answer, so it may still take the document, and
   * `netsuiteId` is the record that it turned out to have of it
   */
  public async markFailed(
    {
      mayHaveArrived = false,
      netsuiteId = null,
      ...params
    }: {
      ownerId: string;
      id: string;
      error: string;
      mayHaveArrived?: boolean;
      netsuiteId?: string | null;
    },
    client?: PoolClient,
  ): Promise<void> {
    await markNetSuiteDocumentFailed.run(
      { ...params, mayHaveArrived, netsuiteId },
      client ?? this.db,
    );
    this.documentByIdLoader.clear(params.id);
  }

  /** What NetSuite says about the document now; its expenses are paid once it is */
  public async updateState(
    params: IUpdateNetSuiteDocumentStateParams,
    client?: PoolClient,
  ): Promise<void> {
    const scope = client ?? this.db;
    await updateNetSuiteDocumentState.run(params, scope);
    if (params.paidAt) {
      await setExpensesOfNetSuiteDocumentPaid.run(
        { ownerId: params.ownerId, documentId: params.id, paidAt: params.paidAt },
        scope,
      );
    }
    this.documentByIdLoader.clear(params.id);
  }

  /**
   * What an entry that moves the costs of a trip will say once it is sent again. False when nothing
   * was changed, because the entry is on its way to NetSuite at this moment.
   */
  public async updateEntry(
    params: IUpdateNetSuiteEntryParams,
    client?: PoolClient,
  ): Promise<boolean> {
    const updated = await updateNetSuiteEntry.run(params, client ?? this.db);
    this.documentByIdLoader.clear(params.id!);
    return updated.length > 0;
  }

  /**
   * Removes the document here; its expenses are free to be sent again. `netsuite_id` is the record it
   * was when somebody saw that NetSuite does not have it. False when it stays, because it is on its
   * way to NetSuite at this moment, or was sent again since.
   */
  public async deleteDocument(
    { owner_id: ownerId, id, netsuite_id: netsuiteId }: DocumentKey,
    client?: PoolClient,
  ): Promise<boolean> {
    const deleted = await deleteNetSuiteDocument.run(
      { ownerId, id, netsuiteId },
      client ?? this.db,
    );
    this.documentByIdLoader.clear(id);
    return deleted.length > 0;
  }

  public async setTaxCode(
    params: { ownerId: string; expenseIds: string[]; taxCodeId: string | null },
    client?: PoolClient,
  ): Promise<void> {
    await setExpenseTaxCode.run(params, client ?? this.db);
  }
}
