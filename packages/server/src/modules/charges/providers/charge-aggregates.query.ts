import { qb } from './charges.knex.js';

/**
 * Per-charge aggregates, one CTE builder each, shared by `getChargesByFilters` and
 * `getSimilarCharges`. Each takes the name of the CTE holding the charges to aggregate (joined as
 * `fc`), so it reads only the rows of those charges.
 *
 * Knex has no FILTER clause, `array_agg` or `bool_or`, so those columns are raw expressions; the
 * FROM, JOIN and GROUP BY around them are Knex.
 */

const raw = (sql: string) => qb.raw(sql);

type DocumentType =
  'INVOICE' | 'INVOICE_RECEIPT' | 'RECEIPT' | 'CREDIT_INVOICE' | 'PROFORMA' | 'UNPROCESSED';

const documentTypeIn = (...types: DocumentType[]) =>
  `d.type = ANY (ARRAY[${types.map(type => `'${type}'::accounter_schema.document_type`).join(', ')}])`;

const IS_ACCOUNTING_DOCUMENT = documentTypeIn(
  'INVOICE',
  'INVOICE_RECEIPT',
  'RECEIPT',
  'CREDIT_INVOICE',
);
const IS_INVOICE = documentTypeIn('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE');
const IS_RECEIPT = documentTypeIn('RECEIPT', 'INVOICE_RECEIPT');
const IS_PROFORMA = documentTypeIn('PROFORMA');
const IS_SETTLED_RECEIPT = `businesses.can_settle_with_receipt = true AND ${IS_RECEIPT}`;

/** A document amount, positive when the owner issued it (is the creditor). */
const ownerIssued = (column: string) =>
  `${column} * CASE WHEN d.creditor_id = fc.owner_id THEN 1 ELSE '-1'::integer END::double precision`;

/** A document amount, negative when the owner received it (is the debtor). */
const ownerReceived = (column: string) =>
  `${column} * CASE WHEN d.debtor_id = fc.owner_id THEN '-1'::integer ELSE 1 END::double precision`;

const DEBIT_DATE = 'COALESCE(t.debit_date_override, t.debit_date)';

export function transactionsByCharge(charges: string) {
  return qb
    .select('t.charge_id')
    .min({ min_event_date: 't.event_date' })
    .max({ max_event_date: 't.event_date' })
    .select(
      raw(`min(${DEBIT_DATE}) AS min_debit_date`),
      raw(`max(${DEBIT_DATE}) AS max_debit_date`),
      raw('min(COALESCE(t.debit_timestamp, t.debit_date)) AS min_debit_timestamp'),
      raw('max(COALESCE(t.debit_timestamp, t.debit_date)) AS max_debit_timestamp'),
      raw(
        `COALESCE(sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE), sum(t.amount))
          AS fee_excluded_event_amount`,
      ),
      raw(
        `COALESCE(
          array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE),
          array_agg(DISTINCT t.currency)
        ) AS fee_excluded_currency_array`,
      ),
    )
    .sum({ event_amount: 't.amount' })
    .count({ transactions_count: '*' })
    .select(
      raw(
        `count(*) FILTER (WHERE t.business_id IS NULL OR ${DEBIT_DATE} IS NULL) > 0
          AS invalid_transactions`,
      ),
      raw('count(*) FILTER (WHERE t.business_id IS NULL) > 0 AS missing_counterparty_transactions'),
      raw('array_agg(DISTINCT t.currency) AS currency_array'),
      raw('array_agg(DISTINCT t.account_id) AS account_array'),
    )
    .from('accounter_schema.transactions as t')
    .join(`${charges} as fc`, 'fc.id', 't.charge_id')
    .groupBy('t.charge_id');
}

export function documentsByCharge(charges: string) {
  return (
    qb
      .select('d.charge_id')
      .select(
        raw(`min(d.date) FILTER (WHERE ${IS_ACCOUNTING_DOCUMENT}) AS min_event_date`),
        raw('min(d.date) AS min_any_event_date'),
        raw(`max(d.date) FILTER (WHERE ${IS_ACCOUNTING_DOCUMENT}) AS max_event_date`),
        raw('max(d.date) AS max_any_event_date'),
        raw(
          `sum(${ownerIssued('d.total_amount')}) FILTER (WHERE ${IS_SETTLED_RECEIPT}) AS receipt_event_amount`,
        ),
        raw(
          `sum(${ownerIssued('d.total_amount')}) FILTER (WHERE ${IS_INVOICE}) AS invoice_event_amount`,
        ),
        raw(
          `sum(${ownerIssued('d.vat_amount')}) FILTER (WHERE ${IS_SETTLED_RECEIPT}) AS receipt_vat_amount`,
        ),
        raw(
          `sum(${ownerIssued('d.vat_amount')}) FILTER (WHERE ${IS_INVOICE}) AS invoice_vat_amount`,
        ),
        raw(`count(*) FILTER (WHERE ${IS_INVOICE}) AS invoices_count`),
        raw(`count(*) FILTER (WHERE ${IS_RECEIPT}) AS receipts_count`),
        raw('count(*) AS documents_count'),
        raw(
          `count(*) FILTER (
            WHERE (${IS_ACCOUNTING_DOCUMENT})
            AND (
              d.debtor_id IS NULL OR d.creditor_id IS NULL OR d.date IS NULL
              OR d.serial_number IS NULL OR d.vat_amount IS NULL OR d.total_amount IS NULL
              OR d.charge_id IS NULL OR d.currency_code IS NULL
            )
            OR d.type = 'UNPROCESSED'::accounter_schema.document_type
          ) > 0 AS invalid_documents`,
        ),
        raw(
          `count(*) FILTER (
            WHERE ${IS_ACCOUNTING_DOCUMENT} AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)
          ) > 0 AS missing_counterparty_documents`,
        ),
        raw(
          `array_agg(d.currency_code) FILTER (WHERE (${IS_SETTLED_RECEIPT}) OR ${IS_INVOICE})
            AS currency_array`,
        ),
        raw(
          `sum(${ownerReceived('d.total_amount')}) FILTER (WHERE ${IS_INVOICE}) AS js_invoice_event_amount`,
        ),
        raw(
          `sum(${ownerReceived('d.total_amount')}) FILTER (WHERE ${IS_RECEIPT}) AS js_receipt_event_amount`,
        ),
        raw(
          `sum(${ownerReceived('d.total_amount')}) FILTER (WHERE ${IS_PROFORMA}) AS js_proforma_event_amount`,
        ),
        raw(
          `sum(${ownerReceived('d.vat_amount')}) FILTER (WHERE ${IS_INVOICE}) AS js_invoice_vat_amount`,
        ),
        raw(
          `sum(${ownerReceived('d.vat_amount')}) FILTER (WHERE ${IS_RECEIPT}) AS js_receipt_vat_amount`,
        ),
        raw(
          `array_agg(DISTINCT d.currency_code)
            FILTER (WHERE d.currency_code IS NOT NULL AND ${IS_ACCOUNTING_DOCUMENT})
            AS js_accountancy_currency_array`,
        ),
        raw(
          `array_agg(DISTINCT d.currency_code)
            FILTER (WHERE d.currency_code IS NOT NULL AND ${IS_PROFORMA})
            AS js_proforma_currency_array`,
        ),
        raw(`COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false) AS open_docs_flag`),
      )
      .from('accounter_schema.documents as d')
      .join(`${charges} as fc`, 'fc.id', 'd.charge_id')
      // The counterparty is whichever side of the document is not the owner. Written as an
      // equality (not "creditor = owner AND debtor = business OR ...") so Postgres can use a
      // hash/index join instead of a nested loop over every (document, business) pair.
      .leftJoin(
        'accounter_schema.businesses',
        'businesses.id',
        raw(
          `CASE
            WHEN d.creditor_id = fc.owner_id THEN d.debtor_id
            WHEN d.debtor_id = fc.owner_id THEN d.creditor_id
          END`,
        ),
      )
      .leftJoin('accounter_schema.documents_issued as doc_issued', 'd.id', 'doc_issued.id')
      .groupBy('d.charge_id')
  );
}

/** Where a charge's counterparties come from: an entity column, and whether it is a fee side. */
type CounterpartySource = { table: string; entity: string; isFee: string };

const TRANSACTION_AND_DOCUMENT_SOURCES: CounterpartySource[] = [
  { table: 'transactions', entity: 'business_id', isFee: 'x.is_fee' },
  { table: 'documents', entity: 'creditor_id', isFee: 'false' },
  { table: 'documents', entity: 'debtor_id', isFee: 'false' },
  { table: 'ledger_records', entity: 'credit_entity1', isFee: 'true' },
  { table: 'ledger_records', entity: 'credit_entity2', isFee: 'true' },
  { table: 'ledger_records', entity: 'debit_entity1', isFee: 'true' },
  { table: 'ledger_records', entity: 'debit_entity2', isFee: 'true' },
];

const MISC_EXPENSE_SOURCES: CounterpartySource[] = [
  { table: 'misc_expenses', entity: 'creditor_id', isFee: 'true' },
  { table: 'misc_expenses', entity: 'debtor_id', isFee: 'true' },
];

function counterpartiesFrom(charges: string, { table, entity, isFee }: CounterpartySource) {
  return qb
    .select('x.charge_id', { business_id: `x.${entity}` }, raw(`${isFee} AS is_fee`))
    .from(`accounter_schema.${table} as x`)
    .join(`${charges} as fc`, 'fc.id', 'x.charge_id')
    .whereNotNull(`x.${entity}`);
}

/**
 * Every counterparty of a charge other than its owner (`business_array`), and those that are not
 * on a fee side (`filtered_business_array`, the candidates for its main counterparty).
 */
export function businessesByCharge(
  charges: string,
  { withMiscExpenses }: { withMiscExpenses: boolean },
) {
  const sources = withMiscExpenses
    ? [...TRANSACTION_AND_DOCUMENT_SOURCES, ...MISC_EXPENSE_SOURCES]
    : TRANSACTION_AND_DOCUMENT_SOURCES;
  const [first, ...rest] = sources.map(source => counterpartiesFrom(charges, source));
  const counterparties = first!.union(rest);

  const perCharge = qb
    .select(
      'b.charge_id',
      raw('array_agg(DISTINCT b.business_id) AS business_array'),
      raw(
        `array_remove(
          array_agg(DISTINCT CASE WHEN b.is_fee THEN NULL::uuid ELSE b.business_id END),
          NULL::uuid
        ) AS filtered_business_array`,
      ),
    )
    .from(counterparties.as('b'))
    .groupBy('b.charge_id');

  return qb
    .select(
      'base.charge_id',
      raw('array_remove(base.business_array, fc.owner_id) AS business_array'),
      raw('array_remove(base.filtered_business_array, fc.owner_id) AS filtered_business_array'),
    )
    .from(perCharge.as('base'))
    .join(`${charges} as fc`, 'fc.id', 'base.charge_id');
}

export function tagsByCharge(charges: string) {
  return qb
    .select('ct.charge_id', raw('array_agg(ct.tag_id) AS tags_array'))
    .from('accounter_schema.charge_tags as ct')
    .join(`${charges} as fc`, 'fc.id', 'ct.charge_id')
    .groupBy('ct.charge_id');
}

export function ledgerByCharge(charges: string) {
  const entitiesPerRecord = qb
    .select(
      'lr.charge_id',
      'lr.id',
      'lr.value_date',
      'lr.invoice_date',
      raw(
        `unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2])
          AS financial_entity`,
      ),
    )
    .from('accounter_schema.ledger_records as lr')
    .join(`${charges} as fc`, 'fc.id', 'lr.charge_id');

  return qb
    .countDistinct({ ledger_count: 'x.id' })
    .select(
      raw(
        'array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid) AS ledger_financial_entities',
      ),
    )
    .min({ min_value_date: 'x.value_date' })
    .max({ max_value_date: 'x.value_date' })
    .min({ min_invoice_date: 'x.invoice_date' })
    .max({ max_invoice_date: 'x.invoice_date' })
    .select('x.charge_id')
    .from(entitiesPerRecord.as('x'))
    .groupBy('x.charge_id');
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates until a
 * ledger is generated for it.
 */
export function securitiesExecutionsByCharge(charges: string) {
  return qb
    .select(
      'cse.charge_id',
      raw('min(COALESCE(pst.value_date, pst.trade_date)) AS min_date'),
      raw('max(COALESCE(pst.value_date, pst.trade_date)) AS max_date'),
    )
    .from('accounter_schema.charges_securities_executions as cse')
    .join(`${charges} as fc`, 'fc.id', 'cse.charge_id')
    .join('accounter_schema.poalim_securities_transactions as pst', 'pst.id', 'cse.execution_id')
    .groupBy('cse.charge_id');
}

export function yearsOfRelevance(charges: string) {
  return qb
    .select('cs.charge_id', raw('array_agg(cs.year_of_relevance) AS years_of_relevance'))
    .from('accounter_schema.charge_spread as cs')
    .join(`${charges} as fc`, 'fc.id', 'cs.charge_id')
    .groupBy('cs.charge_id');
}
