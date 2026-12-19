import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IFillBusinessDetailsFromTransferOrderParams,
  IFillBusinessDetailsFromTransferOrderQuery,
  IFillSavedBeneficiaryBusinessesFromHistoryQuery,
  IGetBeneficiaryHistoryQuery,
  IGetBeneficiaryHistoryResult,
  IGetBusinessEnrichmentCandidatesQuery,
  IGetSavedBeneficiariesQuery,
  IGetSavedBeneficiaryBusinessesQuery,
  IGetSavedBeneficiaryBusinessesResult,
  IGetTransferOrdersByTransactionIdsQuery,
  IGetTransferOrdersByTransactionIdsResult,
  IGetUnassignedLinkedTransferOrdersQuery,
  ILinkTransferOrdersToTransactionsQuery,
  ISetSavedBeneficiaryBusinessQuery,
} from '../types.js';

// No owner filter: row-level security limits the rows to the request's business scope, so a
// caller scoped to several businesses gets the beneficiaries of all of them.
const getSavedBeneficiaries = sql<IGetSavedBeneficiariesQuery>`
  SELECT *
  FROM accounter_schema.poalim_foreign_transfer_beneficiaries
  ORDER BY last_transfer_date DESC NULLS LAST, name;`;

const getSavedBeneficiaryBusinesses = sql<IGetSavedBeneficiaryBusinessesQuery>`
  SELECT beneficiary_id, beneficiary_account, business_id
  FROM accounter_schema.poalim_foreign_transfer_beneficiaries
  WHERE owner_id = $ownerId
    AND business_id IS NOT NULL;`;

const setSavedBeneficiaryBusiness = sql<ISetSavedBeneficiaryBusinessQuery>`
  UPDATE accounter_schema.poalim_foreign_transfer_beneficiaries
  SET business_id = $businessId, updated_at = now()
  WHERE id = $id!
  RETURNING *;`;

/**
 * Sets the business of each saved beneficiary that has none, when every linked transfer to it
 * that has a counterparty has the same one. Ids are compared without leading zeros, as the two
 * endpoints may pad them differently.
 */
const fillSavedBeneficiaryBusinessesFromHistory = sql<IFillSavedBeneficiaryBusinessesFromHistoryQuery>`
  WITH history AS (
    SELECT
      LTRIM(TRIM(o.beneficiary_id), '0') AS beneficiary_key,
      (ARRAY_AGG(DISTINCT t.business_id))[1] AS business_id
    FROM accounter_schema.poalim_foreign_transfer_orders o
    INNER JOIN accounter_schema.transactions t
      ON t.id = o.transaction_id
    WHERE o.owner_id = $ownerId
      AND o.beneficiary_id IS NOT NULL
      AND t.business_id IS NOT NULL
    GROUP BY LTRIM(TRIM(o.beneficiary_id), '0')
    HAVING COUNT(DISTINCT t.business_id) = 1
  )
  UPDATE accounter_schema.poalim_foreign_transfer_beneficiaries b
  SET business_id = h.business_id, updated_at = now()
  FROM history h
  WHERE b.owner_id = $ownerId
    AND b.business_id IS NULL
    AND LTRIM(TRIM(b.beneficiary_id), '0') = h.beneficiary_key
  RETURNING b.id, b.name, b.business_id;`;

const getTransferOrdersByTransactionIds = sql<IGetTransferOrdersByTransactionIdsQuery>`
  SELECT *
  FROM accounter_schema.poalim_foreign_transfer_orders
  WHERE transaction_id IN $$transactionIds;`;

/**
 * Links each executed, still unlinked order to the transaction of its account statement row:
 * same account, the row reference is the last 5 digits of the order serial, same amount and
 * currency, and the row is dated from the order debit date to a week after it (weekends and
 * holidays). An order with more than one such row is left unlinked rather than guessed.
 */
const linkTransferOrdersToTransactions = sql<ILinkTransferOrdersToTransactionsQuery>`
  WITH candidates AS (
    SELECT o.id AS order_id, t.id AS transaction_id
    FROM accounter_schema.poalim_foreign_transfer_orders o
    INNER JOIN accounter_schema.poalim_foreign_account_transactions f
      ON f.bank_number = o.bank_number
      AND f.branch_number = o.branch_number
      AND f.account_number = o.account_number
      AND f.reference_number = CASE
        WHEN o.event_serial_id ~ '^[0-9]{5,}$' THEN RIGHT(o.event_serial_id, 5)::INTEGER
      END
      AND ABS(f.event_amount) = o.amount
      AND f.currency::TEXT = o.currency
      AND f.executing_date BETWEEN o.debit_date AND o.debit_date + 7
    INNER JOIN accounter_schema.transactions_raw_list tr
      ON tr.poalim_foreign_id = f.id
    INNER JOIN accounter_schema.transactions t
      ON t.source_id = tr.id
      AND t.owner_id = o.owner_id
      AND t.is_fee IS FALSE
    WHERE o.owner_id = $ownerId
      AND o.transaction_id IS NULL
      AND o.status_code = '06'
      AND o.debit_date IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM accounter_schema.poalim_foreign_transfer_orders linked
        WHERE linked.transaction_id = t.id
      )
  ),
  unique_candidates AS (
    SELECT order_id, MIN(transaction_id::TEXT)::UUID AS transaction_id
    FROM candidates
    GROUP BY order_id
    HAVING COUNT(DISTINCT transaction_id) = 1
  )
  UPDATE accounter_schema.poalim_foreign_transfer_orders o
  SET transaction_id = u.transaction_id,
    updated_at = NOW()
  FROM unique_candidates u
  WHERE o.id = u.order_id
    AND NOT EXISTS (
      SELECT 1
      FROM unique_candidates other
      WHERE other.transaction_id = u.transaction_id
        AND other.order_id <> u.order_id
    )
  RETURNING o.id, o.transaction_id;`;

/** Earlier orders whose transaction a person (or an automation) gave a counterparty. */
const getBeneficiaryHistory = sql<IGetBeneficiaryHistoryQuery>`
  SELECT o.beneficiary_name, o.beneficiary_account, o.beneficiary_id, t.business_id
  FROM accounter_schema.poalim_foreign_transfer_orders o
  INNER JOIN accounter_schema.transactions t
    ON t.id = o.transaction_id
  WHERE o.owner_id = $ownerId
    AND t.business_id IS NOT NULL;`;

const getUnassignedLinkedTransferOrders = sql<IGetUnassignedLinkedTransferOrdersQuery>`
  SELECT o.*, t.charge_id
  FROM accounter_schema.poalim_foreign_transfer_orders o
  INNER JOIN accounter_schema.transactions t
    ON t.id = o.transaction_id
  WHERE o.owner_id = $ownerId
    AND t.business_id IS NULL;`;

/**
 * The latest linked order with an address of each counterparty business, next to the business's own
 * address and country, with the country code the order beneficiary country name resolves to.
 */
const getBusinessEnrichmentCandidates = sql<IGetBusinessEnrichmentCandidatesQuery>`
  SELECT DISTINCT ON (b.id)
    b.id AS business_id,
    o.id AS order_id,
    o.owner_id,
    o.beneficiary_name,
    o.beneficiary_street,
    o.beneficiary_building_number,
    o.beneficiary_city,
    o.beneficiary_zip_code,
    o.beneficiary_country,
    c.code AS beneficiary_country_code,
    b.address AS business_address,
    b.city AS business_city,
    b.zip_code AS business_zip_code,
    b.country AS business_country
  FROM accounter_schema.poalim_foreign_transfer_orders o
  INNER JOIN accounter_schema.transactions t
    ON t.id = o.transaction_id
  INNER JOIN accounter_schema.businesses b
    ON b.id = t.business_id
  LEFT JOIN accounter_schema.countries c
    ON UPPER(c.name) = UPPER(TRIM(o.beneficiary_country))
  WHERE o.owner_id = $ownerId
    AND (COALESCE(TRIM(o.beneficiary_street), '') <> '' OR COALESCE(TRIM(o.beneficiary_city), '') <> '')
  ORDER BY b.id, o.debit_date DESC NULLS LAST, o.order_number DESC;`;

/**
 * Fills the empty address fields of a business from a transfer order, and replaces the placeholder
 * country (GAB, what a business gets when nobody chose one). An address line that is exactly the
 * zero-padded one an earlier run wrote is replaced by the clean one. Any other value is left as is.
 */
const fillBusinessDetailsFromTransferOrder = sql<IFillBusinessDetailsFromTransferOrderQuery>`
  UPDATE accounter_schema.businesses
  SET address = CASE
      WHEN $paddedAddress::text IS NOT NULL AND TRIM(address) = $paddedAddress THEN $address
      ELSE COALESCE(NULLIF(TRIM(address), ''), $address)
    END,
    city = COALESCE(NULLIF(TRIM(city), ''), $city),
    zip_code = COALESCE(NULLIF(TRIM(zip_code), ''), $zipCode),
    country = CASE WHEN country = 'GAB' THEN COALESCE($country, country) ELSE country END
  WHERE id = $businessId!
  RETURNING id, address, city, zip_code, country;`;

export type TransferOrder = IGetTransferOrdersByTransactionIdsResult;
export type BeneficiaryHistoryRow = IGetBeneficiaryHistoryResult;

/**
 * Bank transfer orders (who an outgoing foreign transfer paid), and their link to the
 * transactions of the account statement rows they describe.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TransferOrdersProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchTransferOrdersByTransactionIds(transactionIds: readonly string[]) {
    const orders = await getTransferOrdersByTransactionIds.run({ transactionIds }, this.db);
    return findByKeys(transactionIds, orders, order => order.transaction_id).map(
      order => order ?? null,
    );
  }

  /** The transfer order a transaction is the statement row of, or null. */
  public getTransferOrderByTransactionIdLoader = new DataLoader(
    (transactionIds: readonly string[]) => this.batchTransferOrdersByTransactionIds(transactionIds),
    { cache: false },
  );

  private beneficiaryHistoryCache = new Map<string, Promise<IGetBeneficiaryHistoryResult[]>>();

  /** Earlier orders of the owner whose transaction has a counterparty, cached per operation. */
  public getBeneficiaryHistory(ownerId: string) {
    let history = this.beneficiaryHistoryCache.get(ownerId);
    if (!history) {
      history = getBeneficiaryHistory.run({ ownerId }, this.db);
      this.beneficiaryHistoryCache.set(ownerId, history);
    }
    return history;
  }

  /** Links the owner's unlinked executed orders to their statement transactions. */
  public async linkTransferOrdersToTransactions(ownerId: string, client?: PoolClient) {
    this.beneficiaryHistoryCache.delete(ownerId);
    return linkTransferOrdersToTransactions.run({ ownerId }, client ?? this.db);
  }

  /** Linked orders whose transaction has no counterparty yet. */
  public getUnassignedLinkedTransferOrders(ownerId: string) {
    return getUnassignedLinkedTransferOrders.run({ ownerId }, this.db);
  }

  /** Counterparty businesses with no address, and the latest linked order to fill it from. */
  public getBusinessEnrichmentCandidates(ownerId: string) {
    return getBusinessEnrichmentCandidates.run({ ownerId }, this.db);
  }

  public async fillBusinessDetailsFromTransferOrder(
    params: IFillBusinessDetailsFromTransferOrderParams,
    client?: PoolClient,
  ) {
    const [updated] = await fillBusinessDetailsFromTransferOrder.run(params, client ?? this.db);
    return updated ?? null;
  }

  /** Forgets the cached history, after counterparties were assigned. */
  public clearBeneficiaryHistory(ownerId: string) {
    this.beneficiaryHistoryCache.delete(ownerId);
    this.savedBeneficiaryBusinessesCache.delete(ownerId);
  }

  /** The saved transfer beneficiaries in the request's business scope, the most recently paid first. */
  public getSavedBeneficiaries() {
    return getSavedBeneficiaries.run(undefined, this.db);
  }

  private savedBeneficiaryBusinessesCache = new Map<
    string,
    Promise<IGetSavedBeneficiaryBusinessesResult[]>
  >();

  /** The saved beneficiaries that have a business set, cached per operation. */
  public getSavedBeneficiaryBusinesses(ownerId: string) {
    let saved = this.savedBeneficiaryBusinessesCache.get(ownerId);
    if (!saved) {
      saved = getSavedBeneficiaryBusinesses.run({ ownerId }, this.db);
      this.savedBeneficiaryBusinessesCache.set(ownerId, saved);
    }
    return saved;
  }

  /** Sets (or, with null, clears) the business a saved beneficiary is. */
  public async setSavedBeneficiaryBusiness(id: string, businessId: string | null) {
    this.savedBeneficiaryBusinessesCache.clear();
    const [updated] = await setSavedBeneficiaryBusiness.run({ id, businessId }, this.db);
    return updated ?? null;
  }

  /** Sets the business of saved beneficiaries that have none, from their transfers' counterparties. */
  public async fillSavedBeneficiaryBusinessesFromHistory(ownerId: string, client?: PoolClient) {
    this.savedBeneficiaryBusinessesCache.delete(ownerId);
    return fillSavedBeneficiaryBusinessesFromHistory.run({ ownerId }, client ?? this.db);
  }
}
