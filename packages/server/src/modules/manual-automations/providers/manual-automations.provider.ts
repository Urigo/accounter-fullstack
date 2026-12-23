import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  ICalculateCreditcardDebitDateParams,
  ICalculateCreditcardDebitDateQuery,
  IDismissAddressSuggestionParams,
  IDismissAddressSuggestionQuery,
  IFlagForeignFeeTransactionsParams,
  IFlagForeignFeeTransactionsQuery,
  IGetAddressSuggestionDismissalsQuery,
  IGetDividendCorrectionTransactionsParams,
  IGetDividendCorrectionTransactionsQuery,
  IGetInvoicePaymentCandidatesParams,
  IGetInvoicePaymentCandidatesQuery,
  IGetReferenceMergeCandidatesParams,
  IGetReferenceMergeCandidatesQuery,
  IGetSwiftMergeCandidatesParams,
  IGetSwiftMergeCandidatesQuery,
  IGetTransferFeeMergeCandidatesParams,
  IGetTransferFeeMergeCandidatesQuery,
  IGetTransferOrdersForDocumentMatchParams,
  IGetTransferOrdersForDocumentMatchQuery,
  IGetUnpaidDocumentsForTransferMatchParams,
  IGetUnpaidDocumentsForTransferMatchQuery,
} from '../types.js';

const getReferenceMergeCandidates = sql<IGetReferenceMergeCandidatesQuery>`
  WITH transactions_origin_user_description AS (
    SELECT 
      t.id,
      COALESCE(
        p_ils.beneficiary_details_data_message_detail
        , p_foreign.event_details
        -- Add future description columns here as you expand:
        -- , oh_ils.description_column
        -- , discount.tx_details
      ) AS user_source_description
    FROM 
      accounter_schema.transactions t
    JOIN 
      accounter_schema.transactions_raw_list trl 
      ON t.source_id = trl.id
    LEFT JOIN 
      accounter_schema.poalim_ils_account_transactions p_ils 
      ON trl.poalim_ils_id = p_ils.id
    LEFT JOIN 
      accounter_schema.poalim_foreign_account_transactions p_foreign
      ON trl.poalim_foreign_id = p_foreign.id
    -- Add future LEFT JOINs here:
    -- LEFT JOIN accounter_schema.otsar_hahayal_ils_account_transactions oh_ils ON trl.otsar_hahayal_ils = oh_ils.id
    -- LEFT JOIN accounter_schema.bank_discount_transactions discount ON trl.bank_discount_id = discount.id
  ),
  transactions_with_descriptions AS (
    SELECT t.*, ud.user_source_description AS origin_user_description
    FROM accounter_schema.transactions t
    LEFT JOIN transactions_origin_user_description ud
        ON ud.id = t.id
  ),
  -- POALIM-specific alias extraction for foreign-securities records where the
  -- description contains a zero-padded numeric reference (e.g. 00XXXXXXXX).
  poalim_foreign_securities_reference_aliases AS (
    SELECT
      t.id AS transaction_id,
      t.event_date AS alias_event_date,
      LTRIM((embedded.match)[1], '0') AS normalized_reference
    FROM transactions_with_descriptions t
    CROSS JOIN LATERAL regexp_matches(
      COALESCE(t.source_description, '') || ' ' || COALESCE(t.origin_user_description, ''),
      '(0[0-9]{7,})',
      'g'
    ) AS embedded(match)
    WHERE t.owner_id = $ownerId
      AND t.source_origin = 'POALIM'
      AND (
        LOWER(COALESCE(t.source_description, '') || ' ' || COALESCE(t.origin_user_description, '')) LIKE '%fsec%'
        OR regexp_replace(
          LOWER(COALESCE(t.source_description, '') || ' ' || COALESCE(t.origin_user_description, '')),
          '["''׳״]',
          '',
          'g'
        ) LIKE '%ניעז%'
      )
      AND LENGTH(LTRIM((embedded.match)[1], '0')) >= 6
  ),
  -- POALIM-only linkage: keep only same-day cross-reference matches to avoid
  -- broad alias joins across unrelated transactions.
  poalim_foreign_securities_related_transactions AS (
    SELECT DISTINCT t.id
    FROM transactions_with_descriptions t
    JOIN poalim_foreign_securities_reference_aliases alias
      ON t.id = alias.transaction_id
      OR (
        t.source_origin = 'POALIM'
        AND LTRIM(t.source_reference, '0') = alias.normalized_reference
        AND t.event_date = alias.alias_event_date
      )
  )
  SELECT t.*
  FROM transactions_with_descriptions t
  LEFT JOIN (SELECT COUNT(et.*) AS counter, array_agg(DISTINCT et.charge_id) AS charge_ids, et.source_reference
          FROM accounter_schema.transactions et
          WHERE et.owner_id = $ownerId
          GROUP BY source_reference ) g
      ON g.source_reference = t.source_reference
  WHERE t.owner_id = $ownerId
      AND (
        (g.counter > 1 AND array_length(g.charge_ids, 1) > 1)
        -- Extra branch is intentionally POALIM-specific (via CTE definition above).
        OR t.id IN (SELECT id FROM poalim_foreign_securities_related_transactions)
      )
      AND t.source_reference NOT IN (
        SELECT account_number FROM accounter_schema.financial_accounts
        WHERE owner = $ownerId AND type = 'CREDIT_CARD'
      )
      AND t.source_reference <> '15997109' -- CUSTOM + V.A.T
  ORDER BY t.source_reference;`;

/**
 * Charges that hold nothing but SWIFT fee transactions, each paired with the Poalim transactions in
 * other charges that could be the transfer it belongs to: same currency, within three days, and
 * either the SWIFT amount (before or after the fee) or the payee name in the description. The SWIFT
 * trigger puts a fee straight into its transfer charge when the transfer is already there; this is
 * for the fees that came in first. `buildSwiftMergePlans` picks the transfer.
 */
const getSwiftMergeCandidates = sql<IGetSwiftMergeCandidatesQuery>`
  WITH swift_fees AS (
    SELECT
      t.id,
      t.charge_id,
      t.owner_id,
      t.currency,
      t.event_date,
      t.amount,
      t.source_description,
      t.source_reference AS swift_reference,
      UPPER(TRIM(LEFT(s.charge_party_name, 13))) AS party_name,
      CASE
        WHEN s.swift_currency_instructed_amount_33b <> ' ' THEN REPLACE(
          RIGHT(s.swift_currency_instructed_amount_33b, LENGTH(s.swift_currency_instructed_amount_33b) - 3),
          ',',
          '.'
        )::NUMERIC
        ELSE REPLACE(
          RIGHT(s.swift_value_date_currency_amount_32a, LENGTH(s.swift_value_date_currency_amount_32a) - 9),
          ',',
          '.'
        )::NUMERIC
      END AS instructed_amount
    FROM accounter_schema.transactions t
    JOIN accounter_schema.transactions_raw_list r ON r.id = t.source_id
    JOIN accounter_schema.poalim_swift_account_transactions s ON s.id = r.poalim_swift_id
    WHERE t.owner_id = $ownerId
  ),
  swift_only_fees AS (
    SELECT f.*
    FROM swift_fees f
    WHERE NOT EXISTS (
      SELECT 1
      FROM accounter_schema.transactions other
      WHERE other.charge_id = f.charge_id
        AND other.id NOT IN (SELECT id FROM swift_fees)
    )
  )
  SELECT
    f.id,
    f.charge_id,
    f.currency,
    f.event_date,
    f.amount,
    f.source_description,
    f.swift_reference,
    x.charge_id AS transfer_charge_id,
    ABS(x.amount) IN (f.instructed_amount, f.instructed_amount + f.amount) AS amount_match,
    (LENGTH(f.party_name) >= 3 AND UPPER(COALESCE(x.source_description, '')) LIKE '%' || f.party_name || '%') AS name_match,
    EXISTS (
      SELECT 1
      FROM swift_fees fee
      WHERE fee.charge_id = x.charge_id
    ) AS transfer_has_swift_fee
  FROM swift_only_fees f
  JOIN accounter_schema.transactions x
    ON x.owner_id = f.owner_id
    AND x.charge_id <> f.charge_id
    AND x.is_fee IS FALSE
    AND x.currency = f.currency
    AND x.source_origin = 'POALIM'
    AND x.event_date BETWEEN f.event_date - 3 AND f.event_date + 3
  WHERE ABS(x.amount) IN (f.instructed_amount, f.instructed_amount + f.amount)
    OR (LENGTH(f.party_name) >= 3 AND UPPER(COALESCE(x.source_description, '')) LIKE '%' || f.party_name || '%')
  ORDER BY f.charge_id;`;

/**
 * Incoming payments whose text names the number of an invoice the owner issued, each with that
 * invoice, when nothing else is on either side:
 *
 * - the invoice is of the payment's exact amount and currency, and dated from a year before the
 *   payment to a week after it. Its number has at least 4 digits, and stands alone in the text
 * - the payment has no counterparty, or the invoice's customer. It is the only transaction of its
 *   charge, fees aside, and that charge has no documents
 * - the invoice's charge has no transactions, and no other invoice or credit invoice
 */
const getInvoicePaymentCandidates = sql<IGetInvoicePaymentCandidatesQuery>`
  SELECT
    t.id,
    t.charge_id,
    t.business_id,
    t.currency,
    t.event_date,
    t.amount,
    t.source_description,
    d.serial_number AS "invoice_number!",
    d.charge_id AS "invoice_charge_id!",
    d.debtor_id AS "customer_id!"
  FROM accounter_schema.transactions t
  JOIN accounter_schema.documents d
    ON d.owner_id = t.owner_id
    AND d.creditor_id = d.owner_id
    AND d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'PROFORMA')
    AND d.debtor_id IS NOT NULL
    AND d.debtor_id = COALESCE(t.business_id, d.debtor_id)
    AND d.charge_id IS NOT NULL
    AND d.charge_id <> t.charge_id
    AND d.currency_code = t.currency
    AND ROUND(d.total_amount::NUMERIC, 2) = t.amount
    AND d.date BETWEEN t.event_date - 365 AND t.event_date + 7
    AND CASE
      WHEN LENGTH(d.serial_number) >= 4 AND d.serial_number !~ '[^0-9]'
        THEN t.source_description ~ ('(?<![0-9])' || d.serial_number || '(?![0-9])')
      ELSE FALSE
    END
  WHERE t.owner_id = $ownerId!
    AND t.is_fee IS FALSE
    AND t.amount > 0
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.documents own
      WHERE own.charge_id = t.charge_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.transactions other
      WHERE other.charge_id = t.charge_id
        AND other.id <> t.id
        AND other.is_fee IS FALSE
    )
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.transactions paid
      WHERE paid.charge_id = d.charge_id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.documents sibling
      WHERE sibling.charge_id = d.charge_id
        AND sibling.id <> d.id
        AND sibling.type IN ('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE')
    )
  ORDER BY t.event_date, t.id, d.id;
`;

/**
 * The Poalim ILS rows the transfer-fee merge works from: every transfer/deposit fee
 * (`TRANS/DEP FEE`) and every outgoing transfer of a kind the bank charges that fee for (a transfer
 * to another account, a transfer to another bank). The whole history comes back, not only the
 * unmerged rows: the pairs already in one charge are how `buildTransferFeeMergePlans` learns what
 * each kind of transfer costs.
 *
 * - Each kind is recognised by its Hebrew bank description as well as the English one: the Hebrew
 *   comes from a column the bank always fills, the English from one it may leave empty.
 * - Voucher payments (`VOUCHER PYMNT`) are left out. The bank charges them no transfer fee; the
 *   fees found in charges with vouchers were put there by hand and belong to the same-day transfers.
 * - A reference counts as shared when another transaction of the same account has it. Bank
 *   references are short numbers, so the same one turns up on other accounts and cards by chance.
 */
const getTransferFeeMergeCandidates = sql<IGetTransferFeeMergeCandidatesQuery>`
  WITH candidates AS (
    SELECT
      t.id,
      t.charge_id,
      t.account_id,
      t.event_date,
      t.amount,
      t.currency,
      t.source_reference,
      t.source_description,
      CASE
        WHEN t.source_description LIKE '%TRANS/DEP FEE%'
          OR t.source_description LIKE '%עמ העברה/הפקדה%' THEN 'FEE'
        WHEN t.source_description LIKE '%TR'' TO OTH%'
          OR t.source_description LIKE '%העברה לאחר%' THEN 'TO_OTHER'
        WHEN t.source_description LIKE '%TR OTH BNK%'
          OR t.source_description LIKE '%העברה מהבנק%' THEN 'OTHER_BANK'
      END AS kind
    FROM accounter_schema.transactions t
    WHERE t.owner_id = $ownerId
      AND t.source_origin = 'POALIM'
      AND t.currency = 'ILS'
      AND t.amount < 0
  ),
  reference_counts AS (
    SELECT t.account_id, t.source_reference, COUNT(*) AS transaction_count
    FROM accounter_schema.transactions t
    WHERE t.owner_id = $ownerId
      AND (t.account_id, t.source_reference) IN (
        SELECT c.account_id, c.source_reference FROM candidates c WHERE c.kind IS NOT NULL
      )
    GROUP BY t.account_id, t.source_reference
  ),
  charge_counts AS (
    SELECT t.charge_id, COUNT(*) AS transaction_count
    FROM accounter_schema.transactions t
    WHERE t.charge_id IN (SELECT c.charge_id FROM candidates c WHERE c.kind IS NOT NULL)
    GROUP BY t.charge_id
  )
  SELECT
    c.id,
    c.charge_id,
    c.account_id,
    c.event_date,
    c.amount,
    c.currency,
    c.source_reference,
    c.source_description,
    c.kind,
    COALESCE(cc.transaction_count, 0)::INT AS "charge_transaction_count!",
    COALESCE(rc.transaction_count, 0) > 1 AS "reference_shared!"
  FROM candidates c
  LEFT JOIN charge_counts cc ON cc.charge_id = c.charge_id
  LEFT JOIN reference_counts rc
    ON rc.account_id = c.account_id AND rc.source_reference = c.source_reference
  WHERE c.kind IS NOT NULL
  ORDER BY c.event_date, c.id;`;

const flagForeignFeeTransactions = sql<IFlagForeignFeeTransactionsQuery>`
  UPDATE accounter_schema.transactions t
  SET is_fee = TRUE
  FROM (SELECT t.id
        FROM accounter_schema.transactions t
                LEFT JOIN (SELECT count(t2.*)                      AS counter,
                                  array_agg(DISTINCT t2.charge_id) AS charge_ids,
                                  t2.source_reference
                            FROM accounter_schema.transactions t2
                            WHERE t2.owner_id = $ownerId
                            GROUP BY source_reference) g
                          ON g.source_reference = t.source_reference
        WHERE t.is_fee IS FALSE
          AND t.owner_id = $ownerId
          AND g.counter > 1
          AND t.currency <> 'ILS'
          AND t.amount <= 30
          AND t.amount >= -30
          AND t.source_description LIKE '%העברת מט%') matches
  WHERE t.id = matches.id
  RETURNING t.id;`;

const calculateCreditcardDebitDate = sql<ICalculateCreditcardDebitDateQuery>`
WITH alt_debit_date AS (SELECT p.event_date,
                               p.reference_number::text
                        FROM accounter_schema.poalim_ils_account_transactions p
                        WHERE p.activity_type_code = 491
                        ORDER BY p.event_date DESC),
     altered_transactions AS (SELECT DISTINCT ON (t.id) t.id,
                                                        alt_debit_date.event_date AS alt_debit_date,
                                                        t.owner_id
                              FROM accounter_schema.transactions t
                                       LEFT JOIN accounter_schema.financial_accounts a ON a.id = t.account_id
                                       LEFT JOIN alt_debit_date
                                                 ON alt_debit_date.reference_number = a.account_number AND
                                                    alt_debit_date.event_date > t.event_date AND
                                                    alt_debit_date.event_date < (t.event_date + '40 days'::interval) AND
                                                    alt_debit_date.event_date = ((SELECT min(add.event_date) AS min
                                                                                  FROM alt_debit_date add
                                                                                  WHERE add.reference_number = a.account_number
                                                                                    AND add.event_date > t.event_date
                                                                                    AND add.event_date < (t.event_date + '40 days'::interval)))
                              WHERE t.debit_date IS NULL
                                AND t.debit_date_override IS NULL
                                AND currency = 'ILS'
                                AND (t.source_origin = 'ISRACARD' OR t.source_origin = 'AMEX'))
UPDATE accounter_schema.transactions t
SET debit_date_override = at.alt_debit_date
FROM altered_transactions at
where at.id = t.id
  AND t.debit_date IS NULL
  AND t.debit_date_override IS NULL
  AND at.alt_debit_date IS NOT NULL
  AND at.owner_id = $ownerId
RETURNING t.id, t.debit_date_override;`;

// Transfers linked to a transaction whose charge has no documents, that name a number when sent.
const getTransferOrdersForDocumentMatch = sql<IGetTransferOrdersForDocumentMatchQuery>`
  SELECT
    o.id AS order_id,
    t.charge_id,
    t.business_id,
    o.amount,
    o.currency,
    o.reference,
    o.payment_details
  FROM accounter_schema.poalim_foreign_transfer_orders o
  INNER JOIN accounter_schema.transactions t
    ON t.id = o.transaction_id
  WHERE o.owner_id = $ownerId
    AND CONCAT(o.reference, ' ', o.payment_details) ~ '[0-9]'
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.documents d
      WHERE d.charge_id = t.charge_id
    );`;

// Documents the business received, numbered, in charges that have no transactions yet.
const getUnpaidDocumentsForTransferMatch = sql<IGetUnpaidDocumentsForTransferMatchQuery>`
  SELECT
    d.id,
    d.charge_id,
    d.serial_number,
    d.creditor_id,
    d.total_amount,
    d.currency_code,
    d.date::TEXT AS document_date
  FROM accounter_schema.documents d
  WHERE d.owner_id = $ownerId
    AND d.debtor_id = $ownerId
    AND d.charge_id IS NOT NULL
    AND d.serial_number ~ '[0-9]'
    AND d.type IN ('INVOICE', 'INVOICE_RECEIPT', 'PROFORMA', 'RECEIPT')
    AND NOT EXISTS (
      SELECT 1
      FROM accounter_schema.transactions t
      WHERE t.charge_id = d.charge_id
    );`;

/** The bank addresses a person ignored, per business, so the step does not offer them again. */
const getAddressSuggestionDismissals = sql<IGetAddressSuggestionDismissalsQuery>`
  SELECT business_id, fingerprint
  FROM accounter_schema.business_address_suggestion_dismissals
  WHERE owner_id = $ownerId!;`;

/** Remembers a bank address a person chose to ignore for a business. */
const dismissAddressSuggestion = sql<IDismissAddressSuggestionQuery>`
  INSERT INTO accounter_schema.business_address_suggestion_dismissals (
    owner_id, business_id, fingerprint, address, city, zip_code, country
  )
  VALUES ($ownerId!, $businessId!, $fingerprint!, $address, $city, $zipCode, $country)
  ON CONFLICT (owner_id, business_id, fingerprint) DO NOTHING;`;

/**
 * Every transaction of each charge that holds a transaction whose cash moved on one of the given
 * days (its event date or its effective debit date): the cash and commission movements of a
 * withholding correction, and whatever else their charges hold.
 */
const getDividendCorrectionTransactions = sql<IGetDividendCorrectionTransactionsQuery>`
  SELECT t.id, t.charge_id, t.amount, t.currency, t.event_date, t.debit_date,
    t.debit_date_override, t.account_id, t.source_description, t.source_reference, t.is_fee
  FROM accounter_schema.transactions t
  WHERE t.owner_id = $ownerId!
    AND t.charge_id IN (
      SELECT d.charge_id
      FROM accounter_schema.transactions d
      WHERE d.owner_id = $ownerId!
        AND d.charge_id IS NOT NULL
        AND (d.event_date = ANY($dates!::date[])
          OR COALESCE(d.debit_date_override, d.debit_date) = ANY($dates!::date[])))
  ORDER BY t.event_date, t.id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ManualAutomationsProvider {
  constructor(private db: TenantAwareDBClient) {}

  public async getReferenceMergeCandidates(params: IGetReferenceMergeCandidatesParams) {
    return getReferenceMergeCandidates.run(params, this.db);
  }

  public async getSwiftMergeCandidates(params: IGetSwiftMergeCandidatesParams) {
    return getSwiftMergeCandidates.run(params, this.db);
  }

  public async getInvoicePaymentCandidates(params: IGetInvoicePaymentCandidatesParams) {
    return getInvoicePaymentCandidates.run(params, this.db);
  }

  public async getTransferFeeMergeCandidates(params: IGetTransferFeeMergeCandidatesParams) {
    return getTransferFeeMergeCandidates.run(params, this.db);
  }

  public async getDividendCorrectionTransactions(params: IGetDividendCorrectionTransactionsParams) {
    if (params.dates.length === 0) {
      return [];
    }
    return getDividendCorrectionTransactions.run(params, this.db);
  }

  public async flagForeignFeeTransactions(params: IFlagForeignFeeTransactionsParams) {
    return flagForeignFeeTransactions.run(params, this.db);
  }

  public async getTransferOrdersForDocumentMatch(params: IGetTransferOrdersForDocumentMatchParams) {
    return getTransferOrdersForDocumentMatch.run(params, this.db);
  }

  public async getUnpaidDocumentsForTransferMatch(
    params: IGetUnpaidDocumentsForTransferMatchParams,
  ) {
    return getUnpaidDocumentsForTransferMatch.run(params, this.db);
  }

  public async calculateCreditcardDebitDate(params: ICalculateCreditcardDebitDateParams) {
    return calculateCreditcardDebitDate.run(params, this.db);
  }

  /** Ignored bank addresses, as `business id → fingerprints`. */
  public async getAddressSuggestionDismissals(ownerId: string): Promise<Map<string, Set<string>>> {
    const rows = await getAddressSuggestionDismissals.run({ ownerId }, this.db);
    const byBusiness = new Map<string, Set<string>>();
    for (const row of rows) {
      const fingerprints = byBusiness.get(row.business_id) ?? new Set<string>();
      fingerprints.add(row.fingerprint);
      byBusiness.set(row.business_id, fingerprints);
    }
    return byBusiness;
  }

  public async dismissAddressSuggestion(params: IDismissAddressSuggestionParams) {
    await dismissAddressSuggestion.run(params, this.db);
  }
}
