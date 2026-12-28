import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import { DocumentType } from '../../../shared/enums.js';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import type { Optional, TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteDocumentParams,
  IDeleteDocumentQuery,
  IFillDocumentFromOcrParams,
  IFillDocumentFromOcrQuery,
  IGetAllDocumentsParams,
  IGetAllDocumentsQuery,
  IGetAllDocumentsResult,
  IGetDocumentsAllocationStatusQuery,
  IGetDocumentsByBusinessIdsQuery,
  IGetDocumentsByChargeIdQuery,
  IGetDocumentsByExtendedFiltersParams,
  IGetDocumentsByExtendedFiltersQuery,
  IGetDocumentsByFiltersParams,
  IGetDocumentsByFiltersQuery,
  IGetDocumentsByHashesQuery,
  IGetDocumentsByIdsQuery,
  IGetDocumentsByMissingRequiredInfoQuery,
  IGetIssuedInvoicesByNumbersQuery,
  IInsertDocumentsParams,
  IInsertDocumentsQuery,
  IReplaceDocumentsChargeIdParams,
  IReplaceDocumentsChargeIdQuery,
  IUpdateDocumentParams,
  IUpdateDocumentQuery,
} from '../types.js';

const getAllDocuments = sql<IGetAllDocumentsQuery>`
  SELECT *
  FROM accounter_schema.documents
  ORDER BY created_at DESC;
`;

const getDocumentsAllocationStatus = sql<IGetDocumentsAllocationStatusQuery>`
  SELECT document_id, status
  FROM accounter_schema.documents_allocation_status($documentIds!::UUID[]);
`;

/**
 * Whether an invoice needs an allocation number and has one, as
 * `accounter_schema.documents_allocation_status` decides: the one definition of the rule.
 */
export type DocumentAllocationStatus =
  'NOT_REQUIRED' | 'PRESENT' | 'MISSING' | 'INCOMPLETE' | 'NO_RATE';

const getIssuedInvoicesByNumbers = sql<IGetIssuedInvoicesByNumbersQuery>`
  SELECT owner_id, serial_number, debtor_id, total_amount, currency_code
  FROM accounter_schema.documents
  WHERE owner_id = ANY ($ownerIds!)
    AND creditor_id = owner_id
    AND serial_number = ANY ($serialNumbers!)
    AND type IN ('INVOICE', 'INVOICE_RECEIPT', 'PROFORMA');
`;

const getDocumentsByChargeId = sql<IGetDocumentsByChargeIdQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE charge_id in $$chargeIds
  ORDER BY created_at DESC;
`;

const getDocumentsByIds = sql<IGetDocumentsByIdsQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE id IN $$Ids;
`;

const getDocumentsByBusinessIds = sql<IGetDocumentsByBusinessIdsQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE debtor_id IN $$Ids OR creditor_id IN $$Ids;
`;

const getDocumentsByHashes = sql<IGetDocumentsByHashesQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE file_hash IN $$hashes;
`;

const getDocumentsByMissingRequiredInfo = sql<IGetDocumentsByMissingRequiredInfoQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE charge_id IS NOT NULL
  AND (image_url IS NULL AND file_url IS NULL) -- missing link
  OR (type <> 'OTHER'
      AND (serial_number IS NULL
          OR date IS NULL
          OR total_amount IS NULL
          OR currency_code IS NULL
          OR vat_amount IS NULL
          OR debtor_id IS NULL
          OR creditor_id IS NULL));
`;

const updateDocument = sql<IUpdateDocumentQuery>`
  UPDATE accounter_schema.documents
  SET
  charge_id = CASE
    WHEN $chargeId='00000000-0000-0000-0000-000000000000' THEN NULL
    ELSE COALESCE(
      $chargeId::UUID,
      charge_id,
      NULL
    ) END,
  currency_code = COALESCE(
    $currencyCode,
    currency_code,
    NULL
  ),
  date = COALESCE(
    $date,
    date,
    NULL
  ),
  file_url = COALESCE(
    $fileUrl,
    file_url,
    NULL
  ),
  id = COALESCE(
    id,
    id,
    NULL
  ),
  image_url = COALESCE(
    $imageUrl,
    image_url,
    NULL
  ),
  updated_at = NOW(),
  serial_number = COALESCE(
    $serialNumber,
    serial_number,
    NULL
  ),
  total_amount = COALESCE(
    $totalAmount,
    total_amount,
    NULL
  ),
  type = COALESCE(
    $type,
    type,
    NULL
  ),
  vat_amount = COALESCE(
    $vatAmount,
    vat_amount,
    NULL
  ),
  is_reviewed = COALESCE(
    $isReviewed,
    is_reviewed
  ),
  creditor_id = COALESCE(
    $creditorId,
    creditor_id
  ),
  debtor_id = COALESCE(
    $debtorId,
    debtor_id
  ),
  no_vat_amount = COALESCE(
    $noVatAmount,
    no_vat_amount
  ),
  vat_report_date_override = COALESCE(
    $vatReportDateOverride,
    vat_report_date_override
  ),
  allocation_number = COALESCE(
    $allocationNumber,
    allocation_number
  ),
  exchange_rate_override = COALESCE(
    $exchangeRateOverride,
    exchange_rate_override
  ),
  description = COALESCE(
    $description,
    description
  ),
  remarks = COALESCE(
    $remarks,
    remarks
  )
  WHERE
    id = $documentId
  RETURNING *;
`;

const deleteDocument = sql<IDeleteDocumentQuery>`
  DELETE FROM accounter_schema.documents
  WHERE id = $documentId
  RETURNING id;
`;

const insertDocuments = sql<IInsertDocumentsQuery>`
    INSERT INTO accounter_schema.documents (
      image_url,
      file_url,
      type,
      serial_number,
      date,
      total_amount,
      currency_code,
      vat_amount,
      charge_id,
      vat_report_date_override,
      no_vat_amount,
      creditor_id,
      debtor_id,
      allocation_number,
      exchange_rate_override,
      file_hash,
      description,
      remarks,
      owner_id
    )
    VALUES $$documents(
      image,
      file,
      documentType,
      serialNumber,
      date,
      amount,
      currencyCode,
      vat,
      chargeId,
      vatReportDateOverride,
      noVatAmount,
      creditorId,
      debtorId,
      allocationNumber,
      exchangeRateOverride,
      fileHash,
      description,
      remarks,
      ownerId!
    )
    RETURNING *;`;

// With includeWithoutVatDate, a document that has neither a date nor a VAT report date override
// passes the VAT date filters too. Such a document belongs to no month, so the VAT report lists it
// in every month until it is given a date, where it used to appear in none (#4978).
const getDocumentsByFilters = sql<IGetDocumentsByFiltersQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE
    ($IDs::UUID[] IS NULL OR id = ANY($IDs::UUID[]))
    AND (
      $fromVatDate ::TEXT IS NULL
      OR COALESCE(vat_report_date_override ,date) >= $fromVatDate ::DATE
      OR ($includeWithoutVatDate::BOOLEAN IS TRUE AND COALESCE(vat_report_date_override ,date) IS NULL)
    )
    AND (
      $toVatDate ::TEXT IS NULL
      OR COALESCE(vat_report_date_override ,date) <= $toVatDate ::DATE
      OR ($includeWithoutVatDate::BOOLEAN IS TRUE AND COALESCE(vat_report_date_override ,date) IS NULL)
    )
    AND ($businessIDs::UUID[] IS NULL OR debtor_id = ANY($businessIDs::UUID[]) OR creditor_id = ANY($businessIDs::UUID[]))
    AND ($ownerIDs::UUID[] IS NULL OR owner_id = ANY($ownerIDs::UUID[]))
  ORDER BY created_at DESC;
`;

const getDocumentsByExtendedFilters = sql<IGetDocumentsByExtendedFiltersQuery>`
  SELECT *
  FROM accounter_schema.documents
  WHERE
    ($IDs::UUID[] IS NULL OR id = ANY($IDs::UUID[]))
    AND ($fromVatDate ::TEXT IS NULL OR COALESCE(vat_report_date_override ,date) >= $fromVatDate ::DATE)
    AND ($toVatDate ::TEXT IS NULL OR COALESCE(vat_report_date_override ,date) <= $toVatDate ::DATE)
    AND ($fromDate ::TEXT IS NULL OR date >= $fromDate ::DATE)
    AND ($toDate ::TEXT IS NULL OR date <= $toDate ::DATE)
    AND ($businessIDs::UUID[] IS NULL OR debtor_id = ANY($businessIDs::UUID[]) OR creditor_id = ANY($businessIDs::UUID[]))
    AND ($ownerIDs::UUID[] IS NULL OR owner_id = ANY($ownerIDs::UUID[]))
    AND ($chargeIDs::UUID[] IS NULL OR charge_id = ANY($chargeIDs::UUID[]))
    AND ($types::accounter_schema.document_type[] IS NULL OR type = ANY($types::accounter_schema.document_type[]))
    AND ($isMissingCounterparty = 0 OR debtor_id IS NULL OR creditor_id IS NULL)
    AND ($isUnmatched = 0 OR NOT EXISTS (
      SELECT 1
      FROM accounter_schema.transactions t
      WHERE t.charge_id = documents.charge_id
    ))
    AND ($freeText::TEXT IS NULL OR (
      serial_number ILIKE '%' || $freeText || '%'
      OR description ILIKE '%' || $freeText || '%'
      OR remarks ILIKE '%' || $freeText || '%'
      -- match amounts. freeTextNumeric has thousands separators stripped
      -- so both "1,234.56" and "1234.56" match the plain value stored in the DB.
      OR ($freeTextNumeric::TEXT IS NOT NULL AND (
        total_amount::TEXT ILIKE '%' || $freeTextNumeric || '%'
        OR ABS(total_amount)::TEXT ILIKE '%' || $freeTextNumeric || '%'
      ))
      -- match counterparty (creditor / debtor) business names
      OR EXISTS (
        SELECT 1 FROM accounter_schema.financial_entities fe
        WHERE fe.id = documents.creditor_id AND fe.name ILIKE '%' || $freeText || '%'
      )
      OR EXISTS (
        SELECT 1 FROM accounter_schema.financial_entities fe
        WHERE fe.id = documents.debtor_id AND fe.name ILIKE '%' || $freeText || '%'
      )
    ))
  ORDER BY created_at DESC;
`;

type IGetAdjustedDocumentsByFiltersParams = Optional<
  IGetDocumentsByFiltersParams,
  'IDs' | 'businessIDs' | 'ownerIDs'
>;

type IGetAdjustedDocumentsByExtendedFiltersParams = Omit<
  IGetDocumentsByExtendedFiltersParams,
  | 'fromDate'
  | 'toDate'
  | 'isUnmatched'
  | 'types'
  | 'isMissingCounterparty'
  | 'freeTextNumeric'
  | 'IDs'
  | 'businessIDs'
  | 'ownerIDs'
  | 'chargeIDs'
> & {
  IDs?: readonly string[] | null;
  businessIDs?: readonly string[] | null;
  ownerIDs?: readonly string[] | null;
  chargeIDs?: readonly string[] | null;
  fromDate?: TimelessDateString | null;
  toDate?: TimelessDateString | null;
  unmatched?: boolean | null;
  type?: readonly DocumentType[] | null;
  missingCounterparty?: boolean | null;
  missingInfo?: boolean | null;
};

/**
 * Fill a document's empty columns from an OCR pass, without ever overwriting what is already there.
 *
 * Deliberately not expressed as `updateDocument` with pre-filtered parameters. Re-OCR reads the
 * document, spends minutes downloading and extracting, and only then writes; deciding which columns
 * are blank from that stale pre-OCR read would let an accountant who filled a field in the meantime
 * be silently overwritten. Here the decision is part of the statement, so it is made against the row
 * as it is at write time.
 *
 * Note the COALESCE argument order is the reverse of `updateDocument`'s: the column comes first, so
 * it wins and the parameter only ever lands in a NULL. `type` cannot use that rule — it is never
 * NULL — so UNPROCESSED stands in for "no type yet", which is the state re-OCR exists to resolve.
 *
 * The WHERE clause repeats the same conditions so that a pass with nothing to contribute matches no
 * rows at all, rather than touching `updated_at` and re-flagging the charge for accountant review.
 */
const fillDocumentFromOcr = sql<IFillDocumentFromOcrQuery>`
  UPDATE accounter_schema.documents
  SET
    serial_number = COALESCE(serial_number, $serialNumber::text),
    date = COALESCE(date, $date::date),
    total_amount = COALESCE(total_amount, $totalAmount::double precision),
    currency_code = COALESCE(currency_code, $currencyCode::accounter_schema.currency),
    vat_amount = COALESCE(vat_amount, $vatAmount::double precision),
    allocation_number = COALESCE(allocation_number, $allocationNumber::varchar),
    description = COALESCE(description, $description::text),
    remarks = COALESCE(remarks, $remarks::text),
    creditor_id = COALESCE(creditor_id, $creditorId::uuid),
    debtor_id = COALESCE(debtor_id, $debtorId::uuid),
    type = CASE WHEN type = 'UNPROCESSED' THEN COALESCE($type::accounter_schema.document_type, type) ELSE type END,
    updated_at = NOW()
  WHERE id = $documentId::uuid
    AND (
      (serial_number IS NULL AND $serialNumber::text IS NOT NULL)
      OR (date IS NULL AND $date::date IS NOT NULL)
      OR (total_amount IS NULL AND $totalAmount::double precision IS NOT NULL)
      OR (currency_code IS NULL AND $currencyCode::accounter_schema.currency IS NOT NULL)
      OR (vat_amount IS NULL AND $vatAmount::double precision IS NOT NULL)
      OR (allocation_number IS NULL AND $allocationNumber::varchar IS NOT NULL)
      OR (description IS NULL AND $description::text IS NOT NULL)
      OR (remarks IS NULL AND $remarks::text IS NOT NULL)
      OR (creditor_id IS NULL AND $creditorId::uuid IS NOT NULL)
      OR (debtor_id IS NULL AND $debtorId::uuid IS NOT NULL)
      OR (type = 'UNPROCESSED' AND $type::accounter_schema.document_type IS NOT NULL AND $type::accounter_schema.document_type <> 'UNPROCESSED')
    )
  RETURNING *;
`;

const replaceDocumentsChargeId = sql<IReplaceDocumentsChargeIdQuery>`
  UPDATE accounter_schema.documents
  SET charge_id = $assertChargeID
  WHERE charge_id = $replaceChargeID
  RETURNING id;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class DocumentsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private allDocumentsCache: Promise<IGetAllDocumentsResult[]> | null = null;
  public async getAllDocuments(params: IGetAllDocumentsParams) {
    if (this.allDocumentsCache) {
      return this.allDocumentsCache;
    }
    this.allDocumentsCache = getAllDocuments.run(params, this.db).then(docs => {
      docs.map(doc => {
        this.getDocumentsByIdLoader.prime(doc.id, doc);
      });
      return docs;
    });
    return this.allDocumentsCache;
  }

  private async batchDocumentsByChargeIds(chargeIds: readonly string[]) {
    const uniqueIDs = [...new Set(chargeIds)];
    try {
      const docs = await getDocumentsByChargeId.run({ chargeIds: uniqueIDs }, this.db);

      for (const doc of docs) {
        this.getDocumentsByIdLoader.prime(doc.id, doc);
      }
      return filterByKeys(chargeIds, docs, doc => doc.charge_id);
    } catch (e) {
      console.error(e);
      return chargeIds.map(() => []);
    }
  }

  public getDocumentsByChargeIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchDocumentsByChargeIds(keys),
  );

  public getDocumentsByFilters(params: IGetAdjustedDocumentsByFiltersParams) {
    const isIDs = !!params?.IDs?.filter(Boolean).length;
    const isBusinessIDs = !!params?.businessIDs?.filter(Boolean).length;
    const isOwnerIDs = !!params?.ownerIDs?.filter(Boolean).length;

    const fullParams: IGetDocumentsByFiltersParams = {
      fromVatDate: null,
      toVatDate: null,
      includeWithoutVatDate: false,
      ...params,
      IDs: isIDs ? params.IDs! : null,
      businessIDs: isBusinessIDs ? params.businessIDs! : null,
      ownerIDs: isOwnerIDs ? params.ownerIDs! : null,
    };
    return getDocumentsByFilters.run(fullParams, this.db).then(docs => {
      docs.map(doc => {
        this.getDocumentsByIdLoader.prime(doc.id, doc);
      });
      return docs;
    });
  }

  public getDocumentsByExtendedFilters(params: IGetAdjustedDocumentsByExtendedFiltersParams) {
    // pull out the wrapper-only fields so only pgtyped-recognized params are
    // forwarded to the query below. `missingInfo` is applied in the resolver.
    const {
      type,
      missingCounterparty,
      missingInfo: _missingInfo,
      unmatched,
      ...sqlParams
    } = params;

    const isIDs = !!sqlParams.IDs?.filter(Boolean).length;
    const isBusinessIDs = !!sqlParams.businessIDs?.filter(Boolean).length;
    const isOwnerIDs = !!sqlParams.ownerIDs?.filter(Boolean).length;
    const isChargeIDs = !!sqlParams.chargeIDs?.filter(Boolean).length;
    const isTypes = !!type?.filter(Boolean).length;

    const fullParams: IGetDocumentsByExtendedFiltersParams = {
      fromVatDate: null,
      toVatDate: null,
      ...sqlParams,
      isMissingCounterparty: missingCounterparty ? 1 : 0,
      isUnmatched: unmatched ? 1 : 0,
      // A NULL list means no filter. Spread: the generated params take mutable arrays.
      IDs: isIDs ? [...sqlParams.IDs!] : null,
      businessIDs: isBusinessIDs ? [...sqlParams.businessIDs!] : null,
      ownerIDs: isOwnerIDs ? [...sqlParams.ownerIDs!] : null,
      chargeIDs: isChargeIDs ? [...sqlParams.chargeIDs!] : null,
      types: isTypes ? [...type!] : null,
      // strip thousands separators so amount searches match the plain value stored in the DB
      freeTextNumeric: sqlParams.freeText ? sqlParams.freeText.replaceAll(',', '') : null,
    };
    return getDocumentsByExtendedFilters.run(fullParams, this.db);
  }

  private async batchDocumentsByIds(ids: readonly string[]) {
    const uniqueIDs = [...new Set(ids)];
    try {
      const docs = await getDocumentsByIds.run({ Ids: uniqueIDs }, this.db);

      return findByKeys(ids, docs, doc => doc.id);
    } catch (e) {
      console.error(e);
      return ids.map(() => null);
    }
  }

  public getDocumentsByIdLoader = new DataLoader((keys: readonly string[]) =>
    this.batchDocumentsByIds(keys),
  );

  private async batchAllocationStatusByDocumentIds(
    documentIds: readonly string[],
  ): Promise<(DocumentAllocationStatus | Error)[]> {
    const rows = await getDocumentsAllocationStatus.run(
      { documentIds: [...new Set(documentIds)] },
      this.db,
    );
    const statuses = new Map(rows.map(row => [row.document_id, row.status]));
    return documentIds.map(
      id =>
        (statuses.get(id) as DocumentAllocationStatus | null | undefined) ??
        new Error(`Document ID="${id}" not found`),
    );
  }

  /** The allocation-number status of a stored document; see {@link DocumentAllocationStatus} */
  public getAllocationStatusByDocumentIdLoader = new DataLoader((documentIds: readonly string[]) =>
    this.batchAllocationStatusByDocumentIds(documentIds),
  );

  private async batchDocumentsByBusinessIds(businessIds: readonly string[]) {
    const uniqueIDs = [...new Set(businessIds)];
    try {
      const docs = await getDocumentsByBusinessIds.run({ Ids: uniqueIDs }, this.db);

      docs.map(doc => {
        this.getDocumentsByIdLoader.prime(doc.id, doc);
      });

      return businessIds.map(id =>
        docs.filter(doc => doc.creditor_id === id || doc.debtor_id === id),
      );
    } catch (e) {
      console.error(e);
      return businessIds.map(() => null);
    }
  }

  public getDocumentsByBusinessIdLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchDocumentsByBusinessIds(businessIds),
  );

  private async batchIssuedInvoicesByNumber(
    keys: readonly { ownerId: string; serialNumber: string }[],
  ) {
    const invoices = await getIssuedInvoicesByNumbers.run(
      {
        ownerIds: [...new Set(keys.map(key => key.ownerId))],
        serialNumbers: [...new Set(keys.map(key => key.serialNumber))],
      },
      this.db,
    );
    return filterByKeys(
      keys.map(key => `${key.ownerId}|${key.serialNumber}`),
      invoices,
      invoice => `${invoice.owner_id}|${invoice.serial_number}`,
    );
  }

  /** The invoices an owner issued under a number, credit invoices aside. */
  public getIssuedInvoicesByNumberLoader = new DataLoader(
    (keys: readonly { ownerId: string; serialNumber: string }[]) =>
      this.batchIssuedInvoicesByNumber(keys),
    { cache: false },
  );

  private async batchDocumentsByHash(hashes: readonly number[]) {
    const uniqueHashes = [...new Set(hashes)];
    try {
      const docs = await getDocumentsByHashes.run(
        { hashes: uniqueHashes.map(hash => hash.toString()) },
        this.db,
      );

      docs.map(doc => {
        this.getDocumentsByIdLoader.prime(doc.id, doc);
      });

      return findByKeys(
        hashes.map(hash => hash.toString()),
        docs,
        doc => doc.file_hash,
      );
    } catch (e) {
      console.error(e);
      return hashes.map(() => null);
    }
  }

  public getDocumentByHash = new DataLoader((hashes: readonly number[]) =>
    this.batchDocumentsByHash(hashes),
  );

  public async getDocumentsByMissingRequiredInfo() {
    return getDocumentsByMissingRequiredInfo.run(undefined, this.db);
  }

  /**
   * Pass `dbConnection` to run the update in a transaction scope. The document is read through
   * `getDocumentsByIdLoader` before the write so its pre-write keys are known, and all affected
   * loader entries are cleared after the write resolves.
   */
  public async updateDocument(params: IUpdateDocumentParams, dbConnection?: IDatabaseConnection) {
    const previous = params.documentId
      ? await this.getDocumentsByIdLoader.load(params.documentId).catch(() => undefined)
      : undefined;
    const totalAmount = params.totalAmount == null ? undefined : Math.abs(params.totalAmount); // ensure amount is positive, as the sign is determined by debtor/creditor
    const result = await updateDocument.run({ ...params, totalAmount }, dbConnection ?? this.db);
    if (previous) this.clearDocumentCacheKeys(previous);
    if (result[0]) {
      this.clearDocumentCacheKeys(result[0]);
    } else if (params.documentId) {
      this.clearDocumentCacheKeys({ id: params.documentId });
    }
    return result;
  }

  /**
   * Fill blank columns from an OCR pass. Returns the updated row, or nothing at all when the pass
   * had nothing the document was missing — see {@link fillDocumentFromOcr} for why that distinction
   * is made in SQL rather than by the caller.
   */
  public async fillDocumentFromOcr(params: IFillDocumentFromOcrParams) {
    const previous = params.documentId
      ? await this.getDocumentsByIdLoader.load(params.documentId).catch(() => undefined)
      : undefined;
    const totalAmount = params.totalAmount == null ? undefined : Math.abs(params.totalAmount); // ensure amount is positive, as the sign is determined by debtor/creditor
    const result = await fillDocumentFromOcr.run({ ...params, totalAmount }, this.db);
    if (previous) this.clearDocumentCacheKeys(previous);
    if (result[0]) {
      this.clearDocumentCacheKeys(result[0]);
    } else if (params.documentId) {
      this.clearDocumentCacheKeys({ id: params.documentId });
    }
    return result;
  }

  /** Pass `client` to run the delete in a transaction scope. */
  public async deleteDocument(params: IDeleteDocumentParams, client?: PoolClient) {
    const previous = params.documentId
      ? await this.getDocumentsByIdLoader.load(params.documentId).catch(() => undefined)
      : undefined;
    const result = await deleteDocument.run(params, client ?? this.db);
    if (previous) {
      this.clearDocumentCacheKeys(previous);
    } else if (params.documentId) {
      this.clearDocumentCacheKeys({ id: params.documentId });
    }
    return result;
  }

  public async insertDocuments(params: IInsertDocumentsParams, dbConnection?: IDatabaseConnection) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const documentsWithOwnerId = params.documents.map(doc =>
      reassureOwnerIdExists(
        { ...doc, amount: doc.amount == null ? undefined : Math.abs(doc.amount) }, // ensure amount is positive, as the sign is determined by debtor/creditor
        ownerId,
      ),
    );
    const result = await insertDocuments.run(
      { documents: documentsWithOwnerId },
      dbConnection ?? this.db,
    );
    for (const doc of params.documents) {
      if (doc.chargeId) this.getDocumentsByChargeIdLoader.clear(doc.chargeId);
      if (doc.debtorId) this.getDocumentsByBusinessIdLoader.clear(doc.debtorId);
      if (doc.creditorId) this.getDocumentsByBusinessIdLoader.clear(doc.creditorId);
    }
    for (const document of result) {
      this.clearDocumentCacheKeys(document);
    }
    if (params.documents.length) this.allDocumentsCache = null;
    return result;
  }

  public async replaceDocumentsChargeId(
    params: IReplaceDocumentsChargeIdParams,
    client?: PoolClient,
  ) {
    const result = await replaceDocumentsChargeId.run(params, client ?? this.db);
    // Clear after the move: invalidating the asserted charge loads the moved documents and clears
    // their by-id entries; the replaced charge key is cleared directly.
    if (params.assertChargeID) await this.invalidateByChargeId(params.assertChargeID);
    if (params.replaceChargeID) {
      this.getDocumentsByChargeIdLoader.clear(params.replaceChargeID);
    }
    this.allDocumentsCache = null;
    return result;
  }

  /** Clears every loader key a document row can be cached under. */
  private clearDocumentCacheKeys(document: {
    id?: string | null;
    charge_id?: string | null;
    file_hash?: string | number | null;
    debtor_id?: string | null;
    creditor_id?: string | null;
  }) {
    if (document.id) {
      this.getDocumentsByIdLoader.clear(document.id);
      this.getAllocationStatusByDocumentIdLoader.clear(document.id);
    }
    if (document.charge_id) this.getDocumentsByChargeIdLoader.clear(document.charge_id);
    if (document.file_hash) this.getDocumentByHash.clear(Number(document.file_hash));
    if (document.debtor_id) this.getDocumentsByBusinessIdLoader.clear(document.debtor_id);
    if (document.creditor_id) this.getDocumentsByBusinessIdLoader.clear(document.creditor_id);
    this.allDocumentsCache = null;
  }

  public async invalidateById(id: string) {
    const document = await this.getDocumentsByIdLoader.load(id).catch(() => undefined);
    if (document) {
      this.clearDocumentCacheKeys(document);
    } else {
      this.clearDocumentCacheKeys({ id });
    }
  }

  public async invalidateByChargeId(chargeId: string) {
    const documents = await this.getDocumentsByChargeIdLoader.load(chargeId);
    documents.map(doc => {
      this.getDocumentsByIdLoader.clear(doc.id);
      this.getAllocationStatusByDocumentIdLoader.clear(doc.id);
      if (doc.debtor_id) this.getDocumentsByBusinessIdLoader.clear(doc.debtor_id);
      if (doc.creditor_id) this.getDocumentsByBusinessIdLoader.clear(doc.creditor_id);
    });
    this.getDocumentsByChargeIdLoader.clear(chargeId);
    this.allDocumentsCache = null;
  }

  public clearCache() {
    this.getDocumentsByIdLoader.clearAll();
    this.getDocumentsByChargeIdLoader.clearAll();
    this.getDocumentsByBusinessIdLoader.clearAll();
    this.getDocumentByHash.clearAll();
    this.getAllocationStatusByDocumentIdLoader.clearAll();
    this.allDocumentsCache = null;
  }
}
