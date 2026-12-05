import { Brackets, type SelectQueryBuilder } from 'typeorm';
import type { charge_type } from './charge.entity.js';
import { ChargeEntity } from './charge.entity.js';
import { TABLE, type Table } from './tables.js';
import { compileByShape, lateral, selectColumns, shapeOf, type NewQuery } from './typeorm.js';

/*
 * The two read queries of `ChargesProvider` that aggregate a charge's transactions, documents,
 * ledger and counterparties: `getChargesByFilters` (the charges list) and `getSimilarCharges`.
 *
 * Each CTE has a builder below. A filter that is not set adds nothing to the SQL (no `$isX = 0 OR`
 * flags), and the missing-info computation is added only when the list is filtered by it.
 *
 * The SQL expressions themselves (aggregates, CASEs, array operators) stay SQL: TypeORM's builder
 * assembles clauses, it has no expression language.
 */

type Query = SelectQueryBuilder<object>;

/** The CTE every aggregate starts from: the charges in scope, joined as `fc`. */
type ChargeSource = 'filtered_charges' | 'owner_charges';

// ---------------------------------------------------------------------------------------------
// SQL snippets shared by the CTEs
// ---------------------------------------------------------------------------------------------

/** `d.type` is one of these document types. */
function docTypeIn(...types: string[]): string {
  const values = types.map(type => `'${type}'::accounter_schema.document_type`).join(', ');
  return `d.type = ANY (ARRAY[${values}])`;
}

const IS_ACCOUNTANCY_DOC = docTypeIn('INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_INVOICE');
const IS_INVOICE = docTypeIn('INVOICE', 'INVOICE_RECEIPT', 'CREDIT_INVOICE');
const IS_RECEIPT = docTypeIn('RECEIPT', 'INVOICE_RECEIPT');
const IS_PROFORMA = `d.type = 'PROFORMA'::accounter_schema.document_type`;
const IS_SETTLING_RECEIPT = `businesses.can_settle_with_receipt = true AND ${IS_RECEIPT}`;

/** A document amount, positive when the owner is the creditor. */
const creditorSigned = (column: string) =>
  `d.${column} * CASE WHEN d.creditor_id = fc.owner_id THEN 1 ELSE '-1'::integer END::double precision`;

/** A document amount, negative when the owner is the debtor. */
const debtorSigned = (column: string) =>
  `d.${column} * CASE WHEN d.debtor_id = fc.owner_id THEN '-1'::integer ELSE 1 END::double precision`;

const sumWhere = (amount: string, condition: string) =>
  `sum(${amount}) FILTER (WHERE ${condition})`;

/** `column` contains the text parameter, case-insensitively. */
const contains = (column: string, param: string) => `${column} ILIKE '%' || :${param} || '%'`;

/** The number, signed or not, contains the (separator-free) numeric parameter. */
const amountContains = (column: string, param: string) =>
  `${column}::TEXT ILIKE '%' || :${param} || '%' OR ABS(${column})::TEXT ILIKE '%' || :${param} || '%'`;

/** A FROM-less step of a per-charge computation, fenced with OFFSET 0 so Postgres runs it once. */
function step(q: NewQuery, columns: Record<string, string>, from?: [string, string]): Query {
  const query = from ? q().from(...from) : q().fromDummy();
  return selectColumns(query, columns).offset(0);
}

const subQuery = (query: Query) => `(${query.getQuery()})`;

// ---------------------------------------------------------------------------------------------
// Per-charge aggregates
// ---------------------------------------------------------------------------------------------

/** `SELECT <alias>.charge_id, <columns> FROM <table> <alias> JOIN <source> fc ... GROUP BY`. */
function aggregatePerCharge(
  q: NewQuery,
  source: ChargeSource,
  [table, alias]: [Table, string],
  columns: Record<string, string>,
): Query {
  const query = q()
    .select(`${alias}.charge_id`, 'charge_id')
    .from(table, alias)
    .innerJoin(source, 'fc', `fc.id = ${alias}.charge_id`);
  return selectColumns(query, columns).groupBy(`${alias}.charge_id`);
}

function yearsOfRelevance(q: NewQuery): Query {
  return aggregatePerCharge(q, 'filtered_charges', [TABLE.chargeSpread, 'cs'], {
    years_of_relevance: 'array_agg(cs.year_of_relevance)',
  });
}

const DEBIT_DATE = 'COALESCE(t.debit_date_override, t.debit_date)';
const DEBIT_TIMESTAMP = 'COALESCE(t.debit_timestamp, t.debit_date)';

function transactionsByCharge(q: NewQuery): Query {
  return aggregatePerCharge(q, 'filtered_charges', [TABLE.transactions, 't'], {
    min_event_date: 'min(t.event_date)',
    max_event_date: 'max(t.event_date)',
    min_debit_date: `min(${DEBIT_DATE})`,
    max_debit_date: `max(${DEBIT_DATE})`,
    min_debit_timestamp: `min(${DEBIT_TIMESTAMP})`,
    max_debit_timestamp: `max(${DEBIT_TIMESTAMP})`,
    fee_excluded_event_amount:
      'COALESCE(sum(t.amount) FILTER (WHERE t.is_fee IS NOT TRUE), sum(t.amount))',
    fee_excluded_currency_array:
      'COALESCE(array_agg(DISTINCT t.currency) FILTER (WHERE t.is_fee IS NOT TRUE), array_agg(DISTINCT t.currency))',
    event_amount: 'sum(t.amount)',
    transactions_count: 'count(*)',
    invalid_transactions: `count(*) FILTER (WHERE t.business_id IS NULL OR ${DEBIT_DATE} IS NULL) > 0`,
    missing_counterparty_transactions: 'count(*) FILTER (WHERE t.business_id IS NULL) > 0',
    currency_array: 'array_agg(DISTINCT t.currency)',
    account_array: 'array_agg(DISTINCT t.account_id)',
    search_text: `string_agg(COALESCE(t.source_description, '') || ' ' || COALESCE(t.source_reference, ''), ' ')`,
  });
}

const DOCUMENT_HAS_GAPS = [
  'd.debtor_id IS NULL',
  'd.creditor_id IS NULL',
  'd.date IS NULL',
  'd.serial_number IS NULL',
  'd.vat_amount IS NULL',
  'd.total_amount IS NULL',
  'd.charge_id IS NULL',
  'd.currency_code IS NULL',
].join(' OR ');

function documentsByCharge(q: NewQuery): Query {
  return (
    aggregatePerCharge(q, 'filtered_charges', [TABLE.documents, 'd'], {
      min_event_date: `min(d.date) FILTER (WHERE ${IS_ACCOUNTANCY_DOC})`,
      min_any_event_date: 'min(d.date)',
      max_event_date: `max(d.date) FILTER (WHERE ${IS_ACCOUNTANCY_DOC})`,
      max_any_event_date: 'max(d.date)',
      receipt_event_amount: sumWhere(creditorSigned('total_amount'), IS_SETTLING_RECEIPT),
      invoice_event_amount: sumWhere(creditorSigned('total_amount'), IS_INVOICE),
      receipt_vat_amount: sumWhere(creditorSigned('vat_amount'), IS_SETTLING_RECEIPT),
      invoice_vat_amount: sumWhere(creditorSigned('vat_amount'), IS_INVOICE),
      invoices_count: `count(*) FILTER (WHERE ${IS_INVOICE})`,
      receipts_count: `count(*) FILTER (WHERE ${IS_RECEIPT})`,
      documents_count: 'count(*)',
      invalid_documents: `count(*) FILTER (WHERE (${IS_ACCOUNTANCY_DOC}) AND (${DOCUMENT_HAS_GAPS}) OR d.type = 'UNPROCESSED'::accounter_schema.document_type) > 0`,
      missing_counterparty_documents: `count(*) FILTER (WHERE ${IS_ACCOUNTANCY_DOC} AND (d.creditor_id IS NULL OR d.debtor_id IS NULL)) > 0`,
      currency_array: `array_agg(d.currency_code) FILTER (WHERE (${IS_SETTLING_RECEIPT}) OR ${IS_INVOICE})`,
      js_invoice_event_amount: sumWhere(debtorSigned('total_amount'), IS_INVOICE),
      js_receipt_event_amount: sumWhere(debtorSigned('total_amount'), IS_RECEIPT),
      js_proforma_event_amount: sumWhere(debtorSigned('total_amount'), IS_PROFORMA),
      js_invoice_vat_amount: sumWhere(debtorSigned('vat_amount'), IS_INVOICE),
      js_receipt_vat_amount: sumWhere(debtorSigned('vat_amount'), IS_RECEIPT),
      js_accountancy_currency_array: `array_agg(DISTINCT d.currency_code) FILTER (WHERE d.currency_code IS NOT NULL AND ${IS_ACCOUNTANCY_DOC})`,
      js_proforma_currency_array: `array_agg(DISTINCT d.currency_code) FILTER (WHERE d.currency_code IS NOT NULL AND ${IS_PROFORMA})`,
      open_docs_flag: `COALESCE(BOOL_OR(doc_issued.status = 'OPEN'), false)`,
      search_text: `string_agg(COALESCE(d.description, '') || ' ' || COALESCE(d.remarks, '') || ' ' || COALESCE(d.serial_number, ''), ' ')`,
    })
      // The counterparty is whichever side of the document is not the owner. Written as an
      // equality (not "creditor = owner AND debtor = business OR ...") so Postgres can use a
      // hash/index join instead of a nested loop over every (document, business) pair.
      .leftJoin(
        TABLE.businesses,
        'businesses',
        `businesses.id = CASE WHEN d.creditor_id = fc.owner_id THEN d.debtor_id WHEN d.debtor_id = fc.owner_id THEN d.creditor_id END`,
      )
      .leftJoin(TABLE.documentsIssued, 'doc_issued', 'd.id = doc_issued.id')
  );
}

/**
 * Every business a charge touches, from each place one is recorded. `isFee` marks those that are
 * not candidates for the charge's main counterparty.
 */
const COUNTERPARTY_SOURCES: {
  table: Table;
  alias: string;
  column: string;
  isFee: string;
  miscExpense?: true;
}[] = [
  { table: TABLE.transactions, alias: 't', column: 'business_id', isFee: 't.is_fee' },
  { table: TABLE.documents, alias: 'd', column: 'creditor_id', isFee: 'false' },
  { table: TABLE.documents, alias: 'd', column: 'debtor_id', isFee: 'false' },
  { table: TABLE.ledgerRecords, alias: 'lr', column: 'credit_entity1', isFee: 'true' },
  { table: TABLE.ledgerRecords, alias: 'lr', column: 'credit_entity2', isFee: 'true' },
  { table: TABLE.ledgerRecords, alias: 'lr', column: 'debit_entity1', isFee: 'true' },
  { table: TABLE.ledgerRecords, alias: 'lr', column: 'debit_entity2', isFee: 'true' },
  {
    table: TABLE.miscExpenses,
    alias: 'me',
    column: 'creditor_id',
    isFee: 'true',
    miscExpense: true,
  },
  { table: TABLE.miscExpenses, alias: 'me', column: 'debtor_id', isFee: 'true', miscExpense: true },
];

/**
 * The counterparties of each charge, the owner left out: all of them, and those that may be its
 * main counterparty. The list query counts misc expenses; the similar-charges query never did.
 */
function businessesByCharge(
  q: NewQuery,
  source: ChargeSource,
  { withMiscExpenses }: { withMiscExpenses: boolean },
): Query {
  const counterparties = COUNTERPARTY_SOURCES.filter(s => withMiscExpenses || !s.miscExpense)
    .map(({ table, alias, column, isFee }) =>
      q()
        .select(`${alias}.charge_id`, 'charge_id')
        .addSelect(`${alias}.${column}`, 'business_id')
        .addSelect(isFee, 'is_fee')
        .from(table, alias)
        .innerJoin(source, 'fc', `fc.id = ${alias}.charge_id`)
        .where(`${alias}.${column} IS NOT NULL`)
        .getQuery(),
    )
    .join(' UNION ');

  const perCharge = selectColumns(q().select('b.charge_id', 'charge_id'), {
    business_array: 'array_agg(DISTINCT b.business_id)',
    filtered_business_array:
      'array_remove(array_agg(DISTINCT CASE WHEN b.is_fee THEN NULL::uuid ELSE b.business_id END), NULL::uuid)',
  })
    .from(`(${counterparties})`, 'b')
    .groupBy('b.charge_id');

  return q()
    .select('base.charge_id', 'charge_id')
    .addSelect('array_remove(base.business_array, fc.owner_id)', 'business_array')
    .addSelect('array_remove(base.filtered_business_array, fc.owner_id)', 'filtered_business_array')
    .from(subQuery(perCharge), 'base')
    .innerJoin(source, 'fc', 'fc.id = base.charge_id');
}

function tagsByCharge(q: NewQuery, source: ChargeSource): Query {
  return aggregatePerCharge(q, source, [TABLE.chargeTags, 'ct'], {
    tags_array: 'array_agg(ct.tag_id)',
  });
}

function ledgerByCharge(q: NewQuery): Query {
  // one row per (ledger record, entity side)
  const entities = selectColumns(q().from(TABLE.ledgerRecords, 'lr'), {
    charge_id: 'lr.charge_id',
    id: 'lr.id',
    value_date: 'lr.value_date',
    invoice_date: 'lr.invoice_date',
    financial_entity:
      'unnest(ARRAY[lr.credit_entity1, lr.credit_entity2, lr.debit_entity1, lr.debit_entity2])',
  }).innerJoin('filtered_charges', 'fc', 'fc.id = lr.charge_id');

  return selectColumns(q().select('x.charge_id', 'charge_id'), {
    ledger_count: 'count(DISTINCT x.id)',
    ledger_financial_entities: 'array_remove(array_agg(DISTINCT x.financial_entity), NULL::uuid)',
    min_value_date: 'min(x.value_date)',
    max_value_date: 'max(x.value_date)',
    min_invoice_date: 'min(x.invoice_date)',
    max_invoice_date: 'max(x.invoice_date)',
  })
    .from(subQuery(entities), 'x')
    .groupBy('x.charge_id');
}

/**
 * Securities executions a charge books directly (stock distributions) carry its only dates until a
 * ledger is generated for it.
 */
function securitiesExecutionsByCharge(q: NewQuery): Query {
  return aggregatePerCharge(q, 'filtered_charges', [TABLE.chargesSecuritiesExecutions, 'cse'], {
    min_date: 'min(COALESCE(pst.value_date, pst.trade_date))',
    max_date: 'max(COALESCE(pst.value_date, pst.trade_date))',
  }).innerJoin(TABLE.poalimSecuritiesTransactions, 'pst', 'pst.id = cse.execution_id');
}

/** One row per filtered charge, with everything the list shows and filters by. */
function enrichedCharges(q: NewQuery): Query {
  const columns = {
    id: 'c.id',
    owner_id: 'c.owner_id',
    is_property: 'c.is_property',
    accountant_status: 'c.accountant_status',
    user_description: 'c.user_description',
    created_at: 'c.created_at',
    updated_at: 'c.updated_at',
    tax_category_id: 'COALESCE(c.tax_category_id, tcm.tax_category_id)',
    event_amount: `COALESCE(
      CASE
        WHEN dbc.invoices_count > 0 THEN dbc.js_invoice_event_amount
        WHEN dbc.receipts_count > 0 THEN dbc.js_receipt_event_amount
        ELSE dbc.js_proforma_event_amount
      END::numeric,
      tbc.event_amount)`,
    transactions_min_event_date: 'tbc.min_event_date',
    transactions_max_event_date: 'tbc.max_event_date',
    transactions_min_debit_date: 'tbc.min_debit_date',
    transactions_max_debit_date: 'tbc.max_debit_date',
    transactions_min_debit_timestamp: 'tbc.min_debit_timestamp',
    transactions_max_debit_timestamp: 'tbc.max_debit_timestamp',
    transactions_fee_excluded_amount: 'tbc.fee_excluded_event_amount',
    account_array: 'tbc.account_array',
    // Enum arrays go out as TEXT[]: node-postgres has no array parser for the custom
    // accounter_schema.currency OID, so a currency[] would arrive as the raw literal ('{USD}').
    transactions_fee_excluded_currencies: 'tbc.fee_excluded_currency_array::TEXT[]',
    transactions_event_amount: 'tbc.event_amount',
    transactions_currency: `CASE WHEN array_length(tbc.currency_array, 1) = 1 THEN tbc.currency_array[1] ELSE NULL::accounter_schema.currency END`,
    transactions_count: 'tbc.transactions_count',
    invalid_transactions: 'tbc.invalid_transactions',
    missing_counterparty_transactions: 'tbc.missing_counterparty_transactions',
    missing_counterparty_documents: 'dbc.missing_counterparty_documents',
    documents_min_date: 'COALESCE(dbc.min_event_date, dbc.min_any_event_date)',
    documents_max_date: 'COALESCE(dbc.max_event_date, dbc.max_any_event_date)',
    documents_event_amount: 'COALESCE(dbc.invoice_event_amount, dbc.receipt_event_amount)',
    documents_vat_amount: 'COALESCE(dbc.invoice_vat_amount, dbc.receipt_vat_amount)',
    documents_invoice_amount: 'dbc.js_invoice_event_amount',
    documents_receipt_amount: 'dbc.js_receipt_event_amount',
    documents_proforma_amount: 'dbc.js_proforma_event_amount',
    documents_invoice_vat_amount: 'dbc.js_invoice_vat_amount',
    documents_receipt_vat_amount: 'dbc.js_receipt_vat_amount',
    documents_accountancy_currencies: 'dbc.js_accountancy_currency_array::TEXT[]',
    documents_proforma_currencies: 'dbc.js_proforma_currency_array::TEXT[]',
    documents_currency: `CASE WHEN array_length(dbc.currency_array, 1) = 1 THEN dbc.currency_array[1] ELSE NULL::accounter_schema.currency END`,
    invoices_count: 'dbc.invoices_count',
    receipts_count: 'dbc.receipts_count',
    documents_count: 'dbc.documents_count',
    invalid_documents: 'dbc.invalid_documents',
    open_docs_flag: 'dbc.open_docs_flag',
    business_array: 'bbc.business_array',
    main_business_array: 'bbc.filtered_business_array',
    // Parenthesized: TypeORM hoists a bare `<entity alias>.<column>` selection to the front of the
    // list, and the row's columns keep the order they always had.
    business_id: '(b.id)',
    can_settle_with_receipt: 'COALESCE(b.can_settle_with_receipt, false)',
    tags: 'tgc.tags_array',
    business_trip_id: 'btc.business_trip_id',
    ledger_count: 'lbc.ledger_count',
    ledger_financial_entities: 'lbc.ledger_financial_entities',
    ledger_min_value_date: 'lbc.min_value_date',
    ledger_max_value_date: 'lbc.max_value_date',
    ledger_min_invoice_date: 'lbc.min_invoice_date',
    ledger_max_invoice_date: 'lbc.max_invoice_date',
    securities_executions_min_date: 'sebc.min_date',
    securities_executions_max_date: 'sebc.max_date',
    years_of_relevance: 'y.years_of_relevance',
    invoice_payment_currency_diff: 'c.invoice_payment_currency_diff',
    type: 'c.type',
    optional_vat: 'c.optional_vat',
    no_invoices_required: 'COALESCE(b.no_invoices_required, false)',
    documents_optional_flag: 'c.documents_optional_flag',
  };

  return selectColumns(q().from('filtered_charges', 'c'), columns)
    .leftJoin('transactions_by_charge', 'tbc', 'tbc.charge_id = c.id')
    .leftJoin('documents_by_charge', 'dbc', 'dbc.charge_id = c.id')
    .leftJoin('businesses_by_charge', 'bbc', 'bbc.charge_id = c.id')
    .leftJoin(
      TABLE.businesses,
      'b',
      'b.id = bbc.filtered_business_array[1] AND array_length(bbc.filtered_business_array, 1) = 1',
    )
    .leftJoin(
      TABLE.businessTaxCategoryMatch,
      'tcm',
      'tcm.business_id = b.id AND tcm.owner_id = c.owner_id',
    )
    .leftJoin('tags_by_charge', 'tgc', 'tgc.charge_id = c.id')
    .leftJoin(TABLE.businessTripCharges, 'btc', 'btc.charge_id = c.id')
    .leftJoin('ledger_by_charge', 'lbc', 'lbc.charge_id = c.id')
    .leftJoin('securities_executions_by_charge', 'sebc', 'sebc.charge_id = c.id')
    .leftJoin('years_of_relevance', 'y', 'y.charge_id = c.id');
}

// ---------------------------------------------------------------------------------------------
// Free-text search
// ---------------------------------------------------------------------------------------------

/**
 * Ids of the charges whose description, transactions, documents or counterparty names contain
 * the `text` parameter, or whose amounts contain the `numeric` one (when it is set). Used as
 * `search_matches` for the search and `excluded_matches` for its negative.
 */
function textMatches(q: NewQuery, text: string, numeric: string | null): string {
  const counterpartyNamed = (alias: string, table: Table, column: string) =>
    q()
      .select(`${alias}.charge_id`, 'id')
      .from(table, alias)
      .innerJoin(TABLE.financialEntities, 'fe', `fe.id = ${alias}.${column}`)
      .where(contains('fe.name', text));

  const branches = [
    q().select('ch.id', 'id').from(ChargeEntity, 'ch').where(contains('ch.user_description', text)),
    q()
      .select('t.charge_id', 'id')
      .from(TABLE.transactions, 't')
      .where(
        `${contains('t.source_description', text)} OR ${contains('t.source_reference', text)}`,
      ),
    q()
      .select('d.charge_id', 'id')
      .from(TABLE.documents, 'd')
      .where(
        ['d.description', 'd.remarks', 'd.serial_number'].map(c => contains(c, text)).join(' OR '),
      ),
    // Amounts, matched against the number with thousands separators stripped.
    ...(numeric
      ? [
          q()
            .select('t.charge_id', 'id')
            .from(TABLE.transactions, 't')
            .where(amountContains('t.amount', numeric)),
          q()
            .select('d.charge_id', 'id')
            .from(TABLE.documents, 'd')
            .where(
              `${amountContains('d.total_amount', numeric)} OR ${amountContains('d.vat_amount', numeric)}`,
            ),
        ]
      : []),
    // Counterparty names: of the transactions, and of either side of the documents.
    counterpartyNamed('t', TABLE.transactions, 'business_id'),
    counterpartyNamed('d', TABLE.documents, 'creditor_id'),
    counterpartyNamed('d', TABLE.documents, 'debtor_id'),
  ];
  return branches.map(branch => branch.getQuery()).join(' UNION ');
}

// ---------------------------------------------------------------------------------------------
// Missing info
// ---------------------------------------------------------------------------------------------
//
// What validateCharge (helpers/validate.helper.ts) reports a charge as missing, worked out in SQL
// so the list can filter by it. Same reasons, same order, and each step names the TypeScript it
// mirrors. Two deliberate differences: it uses the admin context of the owner of each charge (the
// TypeScript uses that of the request), and an invoice whose exchange rate is missing counts as
// missing its allocation number (the TypeScript throws). The steps are per-charge expressions over
// the CTEs, each fenced with OFFSET 0 so Postgres computes it once: without it the planner copies a
// step into every expression that reads it.

/** getAllSecurityBusinessIds */
function miSecurityBusinesses(q: NewQuery): Query {
  return q().select('bs.id', 'id').from(TABLE.businessesSecurities, 'bs');
}

/**
 * linkedExecutionBusinessIds: whether a charge books securities executions directly, and the
 * securities of those it does when it is a securities charge (by Poalim key, else by ISIN).
 */
function miExecutions(q: NewQuery): Query {
  return aggregatePerCharge(q, 'filtered_charges', [TABLE.chargesSecuritiesExecutions, 'cse'], {
    linked_business_ids:
      'array_remove(array_agg(DISTINCT COALESCE(by_key.business_id, by_isin.business_id)), NULL)',
  })
    .leftJoin(
      TABLE.poalimSecuritiesTransactions,
      'pst',
      `pst.id = cse.execution_id AND pst.owner_id = fc.owner_id AND fc.type = 'FOREIGN_SECURITIES'`,
    )
    .leftJoin(
      TABLE.securityIdentifiers,
      'by_key',
      `by_key.owner_id = fc.owner_id AND by_key.identifier_type = 'POALIM_SECURITY_KEY' AND by_key.identifier_value = pst.security`,
    )
    .leftJoin(
      TABLE.securityIdentifiers,
      'by_isin',
      `by_key.business_id IS NULL AND by_isin.owner_id = fc.owner_id AND by_isin.identifier_type = 'ISIN' AND by_isin.identifier_value = NULLIF(pst.isin, '')`,
    );
}

/** pruneOffsettingSecurityCandidates: the securities whose trades in a charge net to zero in every currency */
function miOffsetting(q: NewQuery): Query {
  const netPerCurrency = q()
    .select('t.charge_id', 'charge_id')
    .addSelect('t.business_id', 'business_id')
    .addSelect('round(sum(t.amount)::NUMERIC, 2)', 'net')
    .from(TABLE.transactions, 't')
    .innerJoin('filtered_charges', 'fc', 'fc.id = t.charge_id')
    .innerJoin('mi_security_businesses', 'sb', 'sb.id = t.business_id')
    .where('t.is_fee IS NOT TRUE')
    .groupBy('t.charge_id, t.business_id, t.currency');

  const offsetting = q()
    .select('nets.charge_id', 'charge_id')
    .addSelect('nets.business_id', 'business_id')
    .from(subQuery(netPerCurrency), 'nets')
    .groupBy('nets.charge_id, nets.business_id')
    .having('bool_and(nets.net = 0)');

  return q()
    .select('offsetting.charge_id', 'charge_id')
    .addSelect('array_agg(offsetting.business_id)', 'business_ids')
    .from(subQuery(offsetting), 'offsetting')
    .groupBy('offsetting.charge_id');
}

/**
 * Whether an invoice's amount before VAT, in the owner's local currency at the latest rate on or
 * before its date, is under the allocation-number bar for its year.
 */
function underAllocationBar(q: NewQuery): string {
  const latestRate = q()
    .select('*')
    .from(TABLE.exchangeRates, 'er')
    .where('er.exchange_date <= d.date')
    .orderBy('er.exchange_date', 'DESC')
    .limit(1);

  const localAmountUnderBar = `(abs(d.total_amount) - abs(d.vat_amount)) * CASE
      WHEN d.currency_code = uc.default_local_currency THEN 1
      ELSE CASE d.currency_code
        WHEN 'USD' THEN er.usd
        WHEN 'EUR' THEN er.eur
        WHEN 'GBP' THEN er.gbp
        WHEN 'CAD' THEN er.cad
        WHEN 'JPY' THEN er.jpy
        WHEN 'AUD' THEN er.aud
        WHEN 'SEK' THEN er.sek
      END::DOUBLE PRECISION
    END < CASE
      WHEN EXTRACT(YEAR FROM d.date) = 2025 THEN 20000
      WHEN EXTRACT(YEAR FROM d.date) = 2026 AND EXTRACT(MONTH FROM d.date) < 6 THEN 10000
      ELSE 5000
    END`;

  return subQuery(
    q()
      .select(localAmountUnderBar)
      .from('(SELECT 1)', 'one')
      .leftJoin(lateral(latestRate), 'er', 'd.currency_code <> uc.default_local_currency'),
  );
}

/** basicDocumentValidation, and validateDocumentAllocation for the invoices it asks an allocation number of */
function miDocuments(q: NewQuery): Query {
  const isInvalid = `NOT CASE
      WHEN d.type = 'UNPROCESSED' THEN FALSE
      WHEN d.type = 'OTHER' THEN TRUE
      ELSE d.debtor_id IS NOT NULL
        AND d.creditor_id IS NOT NULL
        AND d.date IS NOT NULL
        AND d.total_amount IS NOT NULL
        AND d.currency_code IS NOT NULL
        AND COALESCE(d.serial_number, '') <> ''
        AND d.charge_id IS NOT NULL
        AND (d.type NOT IN ('INVOICE', 'CREDIT_INVOICE', 'INVOICE_RECEIPT') OR d.vat_amount IS NOT NULL)
    END`;
  const missesAllocationNumber = `d.type IN ('INVOICE', 'INVOICE_RECEIPT')
      AND COALESCE(d.vat_amount, 0) <> 0
      AND (
        d.date IS NULL
        OR COALESCE(d.total_amount, 0) = 0
        OR d.currency_code IS NULL
        OR (
          COALESCE(d.allocation_number, '') = ''
          AND d.date >= '2025-01-01'
          AND NOT COALESCE(${underAllocationBar(q)}, FALSE)
        )
      )`;

  return aggregatePerCharge(q, 'filtered_charges', [TABLE.documents, 'd'], {
    has_invalid: `bool_or(${isInvalid})`,
    missing_allocation_number: `bool_or(${missesAllocationNumber})`,
  }).innerJoin(TABLE.userContext, 'uc', 'uc.owner_id = fc.owner_id');
}

/** One row per charge, so the list joins the lot once. */
function miFacts(q: NewQuery): Query {
  return selectColumns(q().select('fc.id', 'charge_id').from('filtered_charges', 'fc'), {
    bank_deposit_business_id: 'uc.bank_deposit_business_id',
    securities_context: 'uc.securities_context',
    dividend_withholding_tax_business_id: 'uc.dividend_withholding_tax_business_id',
    vat_business_id: 'uc.vat_business_id',
    isracard_business_id: 'uc.isracard_business_id',
    amex_business_id: 'uc.amex_business_id',
    cal_business_id: 'uc.cal_business_id',
    otsar_hahayal_credit_card_business_id: 'uc.otsar_hahayal_credit_card_business_id',
    general_fee_tax_category_id: 'uc.general_fee_tax_category_id',
    locality: 'uc.locality',
    has_executions: 'mx.charge_id IS NOT NULL',
    linked_business_ids: `COALESCE(mx.linked_business_ids, '{}'::UUID[])`,
    offsetting_business_ids: `COALESCE(mo.business_ids, '{}'::UUID[])`,
    has_invalid_documents: 'md.has_invalid',
    missing_allocation_number: 'md.missing_allocation_number',
  })
    .innerJoin(TABLE.userContext, 'uc', 'uc.owner_id = fc.owner_id')
    .leftJoin('mi_executions', 'mx', 'mx.charge_id = fc.id')
    .leftJoin('mi_offsetting', 'mo', 'mo.charge_id = fc.id')
    .leftJoin('mi_documents', 'md', 'md.charge_id = fc.id');
}

/** The main business, the charge type and what the type asks of the charge (`mb`). */
function mainBusinessAndType(q: NewQuery) {
  // getChargeBusinesses: the candidates for main counterparty
  const candidates = step(q, {
    sql_main: `COALESCE(ec.main_business_array, '{}'::UUID[])`,
    candidates: `COALESCE(ec.main_business_array, '{}'::UUID[]) || ARRAY(
      SELECT unnest(f.linked_business_ids)
      EXCEPT
      SELECT unnest(COALESCE(ec.main_business_array, '{}'::UUID[]))
    )`,
    all_business_ids: `COALESCE(ec.business_array, '{}'::UUID[]) || f.linked_business_ids`,
    security_ids: `(SELECT COALESCE(array_agg(sb.id), '{}'::UUID[]) FROM mi_security_businesses sb)`,
  });

  // pruneOffsettingSecurityCandidates: when a security carries exposure, the securities that net
  // to zero give way
  const kept = step(q, {
    kept: 'ARRAY(SELECT u FROM unnest(cand.candidates) u WHERE NOT u = ANY (f.offsetting_business_ids))',
  });
  const narrowed = step(
    q,
    {
      main_ids: `CASE WHEN cardinality(cand.candidates) > 1 AND kept && cand.security_ids
        THEN kept ELSE cand.candidates
      END`,
    },
    [subQuery(kept), 'k'],
  );

  const mainBusiness = step(q, {
    main_business_id: `CASE
      WHEN cardinality(cand.candidates) > cardinality(cand.sql_main)
        THEN CASE WHEN cardinality(narrowed.main_ids) = 1 THEN narrowed.main_ids[1] END
      ELSE COALESCE(
        ec.business_id,
        CASE WHEN cardinality(cand.sql_main) > 1 AND cardinality(narrowed.main_ids) = 1
          THEN narrowed.main_ids[1]
        END
      )
    END`,
    spans_several_securities:
      'cardinality(narrowed.main_ids) > 1 AND narrowed.main_ids <@ cand.security_ids',
  });

  // getChargeType / deriveChargeType
  const chargeType = step(q, {
    charge_type: `COALESCE(ec.type, CASE
      WHEN ec.business_trip_id IS NOT NULL THEN 'BUSINESS_TRIP'
      WHEN f.bank_deposit_business_id IS NOT NULL
        AND (biz.main_business_id = f.bank_deposit_business_id
             OR f.bank_deposit_business_id = ANY (cand.all_business_ids)) THEN 'BANK_DEPOSIT'
      WHEN biz.main_business_id = ANY (cand.security_ids)
        OR cand.all_business_ids && cand.security_ids
        OR lower(f.securities_context ->> 'foreignSecuritiesBusinessId')
          = ANY ((cand.all_business_ids || biz.main_business_id)::TEXT[])
        THEN 'FOREIGN_SECURITIES'
      WHEN cardinality(array_remove(ec.account_array, NULL)) > 1 THEN 'INTERNAL'
      WHEN cand.all_business_ids && (
        ARRAY[f.dividend_withholding_tax_business_id] || :dividendPaymentBusinessIds::UUID[]
      ) THEN 'DIVIDEND'
      WHEN biz.main_business_id = f.vat_business_id THEN 'VAT'
      WHEN biz.main_business_id = ANY (ARRAY[
        f.isracard_business_id,
        f.amex_business_id,
        f.cal_business_id,
        f.otsar_hahayal_credit_card_business_id
      ]) THEN 'CREDITCARD_BANK'
      ELSE 'COMMON'
    END::accounter_schema.charge_type)`,
    is_general_fees: 'COALESCE(ec.tax_category_id = f.general_fee_tax_category_id, FALSE)',
  });

  const requirements = step(q, {
    books_security_executions: `ct.charge_type = 'FOREIGN_SECURITIES' AND f.has_executions`,
    is_multi_security: `ct.charge_type = 'FOREIGN_SECURITIES' AND biz.spans_several_securities`,
    business_not_required: `ct.charge_type IN ('INTERNAL', 'PAYROLL', 'FINANCIAL') OR ct.is_general_fees`,
  });

  return lateral(
    q()
      .select(['biz.main_business_id', 'ct.charge_type', 'ct.is_general_fees', 'req.*'])
      .from(subQuery(candidates), 'cand')
      .innerJoin(lateral(narrowed), 'narrowed', 'TRUE')
      .innerJoin(lateral(mainBusiness), 'biz', 'TRUE')
      .innerJoin(lateral(chargeType), 'ct', 'TRUE')
      .innerJoin(lateral(requirements), 'req', 'TRUE'),
  );
}

/** String.prototype.trim: whitespace and line terminators */
const JS_WHITESPACE = `(SELECT string_agg(chr(code), '') FROM unnest(
  ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8232, 8233, 8239, 8287, 12288, 65279]
  || ARRAY(SELECT generate_series(8192, 8202))
) code)`;

const MISSING_INFO_CHECKS = [
  ['COUNTERPARTY', 'NOT r.business_is_fine'],
  ['DOCUMENTS', 'NOT r.documents_are_fine'],
  ['TRANSACTIONS', 'NOT r.transactions_are_fine'],
  ['DESCRIPTION', 'NOT r.description_is_fine'],
  ['TAGS', 'COALESCE(array_length(ec.tags, 1), 0) = 0'],
  ['VAT', 'NOT r.vat_is_fine'],
  ['TAX_CATEGORY', 'NOT r.tax_category_is_fine'],
] as const;

/** The missing-info list of each charge (`mi`), over `mb` and the main business `b`. */
function missingInfoList(q: NewQuery) {
  const shouldHaveDocuments = step(q, {
    should_have_documents: `mb.charge_type NOT IN (
        'PAYROLL', 'INTERNAL', 'DIVIDEND', 'CONVERSION', 'VAT', 'CREDITCARD_BANK', 'FINANCIAL',
        'BUSINESS_TRIP', 'BANK_DEPOSIT', 'FOREIGN_SECURITIES'
      )
      AND NOT mb.is_general_fees
      AND b.no_invoices_required IS NOT TRUE
      AND ec.documents_optional_flag IS NOT TRUE`,
  });

  const vatAmount = 'COALESCE(ec.documents_invoice_vat_amount, ec.documents_receipt_vat_amount)';
  const reasons = step(q, {
    business_is_fine: `mb.business_not_required
      OR b.id IS NOT NULL
      OR (mb.books_security_executions AND mb.main_business_id IS NULL)
      OR mb.is_multi_security`,
    documents_are_fine: `NOT sd.should_have_documents
      OR (
        f.has_invalid_documents IS NOT TRUE
        AND (
          COALESCE(ec.invoices_count, 0) > 0
          OR (b.can_settle_with_receipt IS TRUE AND COALESCE(ec.receipts_count, 0) > 0)
        )
        AND f.missing_allocation_number IS NOT TRUE
      )`,
    transactions_are_fine: `mb.charge_type = 'FINANCIAL'
      OR (
        (COALESCE(ec.transactions_count, 0) >= 1 OR mb.books_security_executions)
        AND ec.invalid_transactions IS NOT TRUE
      )`,
    description_is_fine: `length(btrim(COALESCE(ec.user_description, ''), ${JS_WHITESPACE})) > 0`,
    vat_is_fine: `NOT sd.should_have_documents
      OR mb.is_general_fees
      OR (
        ${vatAmount} IS NOT NULL
        AND (
          ec.optional_vat IS TRUE
          OR (b.id IS NOT NULL AND (
            b.country IS DISTINCT FROM f.locality
            OR b.exempt_dealer IS TRUE
            OR b.optional_vat IS TRUE
          ))
          OR ${vatAmount} <> 0
        )
      )`,
    tax_category_is_fine: `mb.charge_type IN ('PAYROLL', 'INTERNAL', 'FOREIGN_SECURITIES')
      OR ec.tax_category_id IS NOT NULL`,
  });

  const list = MISSING_INFO_CHECKS.map(
    ([reason, check]) => `CASE WHEN ${check} THEN '${reason}' END`,
  );

  return lateral(
    q()
      .select(`array_remove(ARRAY[${list.join(', ')}]::TEXT[], NULL)`, 'missing_info')
      .from(subQuery(shouldHaveDocuments), 'sd')
      .innerJoin(lateral(reasons), 'r', 'TRUE')
      .where('f.charge_id IS NOT NULL'),
  );
}

// ---------------------------------------------------------------------------------------------
// The charges list
// ---------------------------------------------------------------------------------------------

export type ChargesListSort = {
  column: 'event_date' | 'event_amount' | 'abs_event_amount';
  asc: boolean;
};

/**
 * The filters as the list query reads them. A list or value left `null` is not filtered by.
 * Free text arrives normalized (see `normalizeSearchText`).
 */
export type ChargesListFilters = {
  IDs: readonly (string | null | void)[] | null;
  ownerIds: readonly (string | null | void)[] | null;
  freeText: string | null;
  freeTextNumeric: string | null;
  excludedFreeText: string | null;
  excludedFreeTextNumeric: string | null;
  businessIds: readonly string[] | null;
  excludedBusinessIds: readonly string[] | null;
  tags: readonly string[] | null;
  excludedTags: readonly string[] | null;
  accountIds: readonly string[] | null;
  excludedAccountIds: readonly string[] | null;
  businessTripIds: readonly string[] | null;
  accountantStatuses: readonly string[] | null;
  fromDate: string | null;
  toDate: string | null;
  fromAnyDate: string | null;
  toAnyDate: string | null;
  /** 'ALL', 'INCOME' or 'EXPENSE'; anything else matches nothing. */
  chargeType: string;
  type: charge_type | null;
  withoutInvoice: boolean;
  withoutReceipt: boolean;
  withoutDocuments: boolean;
  withoutTransactions: boolean;
  withOpenDocuments: boolean;
  withoutLedger: boolean;
  withoutTags: boolean;
  withMissingCounterparty: boolean;
  missingInfo: readonly string[] | null;
  dividendPaymentBusinessIds: readonly string[];
  sort: ChargesListSort | null;
  limit: number | string | null;
  offset: number | string | null;
};

const EVENT_DATE_SORT_KEY = `(COALESCE(ec.transactions_min_debit_date, ec.transactions_min_event_date, ec.documents_min_date, ec.ledger_min_value_date, ec.ledger_min_invoice_date, ec.securities_executions_min_date), COALESCE(ec.documents_min_date, ec.transactions_min_event_date), ec.id)`;

const SORT_KEYS: Record<ChargesListSort['column'], string> = {
  event_date: EVENT_DATE_SORT_KEY,
  event_amount: '(ec.event_amount, ec.id)',
  abs_event_amount: 'ABS(cast(ec.event_amount as DECIMAL))',
};

/** The filtered charges themselves: id/owner scope, free-text search and its exclusion. */
function filteredCharges(q: NewQuery, f: ChargesListFilters): Query {
  const query = q().select('c.*').from(ChargeEntity, 'c');
  if (f.freeText) {
    query.innerJoin('search_matches', 'sm', 'c.id = sm.id');
  }
  if (f.IDs) {
    query.andWhere('c.id IN (:...IDs)', { IDs: f.IDs });
  }
  if (f.ownerIds) {
    query.andWhere('c.owner_id IN (:...ownerIds)', { ownerIds: f.ownerIds });
  }
  if (f.excludedFreeText) {
    // A charge whose columns are all NULL never enters excluded_matches, so "does not mention X"
    // keeps charges with no text at all.
    query.andWhere('NOT EXISTS (SELECT 1 FROM excluded_matches em WHERE em.id = c.id)');
  }
  return query;
}

/** The predicates on the enriched rows, each only when its filter is set. */
function whereEnriched(query: Query, f: ChargesListFilters): Query {
  const where = (condition: string | Brackets, parameters?: Record<string, unknown>) =>
    query.andWhere(condition, parameters);

  if (f.businessIds) where('ec.business_array && :businessIds', { businessIds: f.businessIds });
  if (f.excludedBusinessIds) {
    where('NOT COALESCE(ec.business_array && :excludedBusinessIds, FALSE)', {
      excludedBusinessIds: f.excludedBusinessIds,
    });
  }
  if (f.fromDate != null) {
    where(
      'COALESCE(ec.documents_min_date, ec.transactions_min_event_date, ec.securities_executions_min_date) >= :fromDate::DATE',
      { fromDate: f.fromDate },
    );
  }
  if (f.fromAnyDate != null) {
    where(
      'GREATEST(ec.documents_max_date, ec.transactions_max_event_date, ec.transactions_max_debit_date, ec.ledger_max_invoice_date, ec.ledger_max_value_date, ec.securities_executions_max_date) >= :fromAnyDate::DATE',
      { fromAnyDate: f.fromAnyDate },
    );
  }
  if (f.toDate != null) {
    where(
      'COALESCE(ec.documents_max_date, ec.transactions_max_event_date, ec.securities_executions_max_date) <= :toDate::DATE',
      { toDate: f.toDate },
    );
  }
  if (f.toAnyDate != null) {
    where(
      'LEAST(ec.documents_min_date, ec.transactions_min_event_date, ec.transactions_min_debit_date, ec.ledger_min_invoice_date, ec.ledger_min_value_date, ec.securities_executions_min_date) <= :toAnyDate::DATE',
      { toAnyDate: f.toAnyDate },
    );
  }
  if (f.chargeType === 'INCOME') where('ec.transactions_event_amount > 0');
  else if (f.chargeType === 'EXPENSE') where('ec.transactions_event_amount <= 0');
  else if (f.chargeType !== 'ALL') where('FALSE');
  if (f.type) where('ec.type = :type', { type: f.type });
  if (f.withoutInvoice) where('COALESCE(ec.invoices_count, 0) = 0');
  if (f.withoutReceipt) {
    where('COALESCE(ec.receipts_count, 0) = 0 AND (ec.no_invoices_required IS FALSE)');
  }
  if (f.withoutDocuments) where('COALESCE(ec.documents_count, 0) = 0');
  if (f.withoutTransactions) where('COALESCE(ec.transactions_count, 0) = 0');
  if (f.withOpenDocuments) where('ec.open_docs_flag IS TRUE');
  if (f.withoutLedger) where('COALESCE(ec.ledger_count, 0) = 0');
  if (f.accountantStatuses) {
    where(
      'ec.accountant_status = ANY (:accountantStatuses::accounter_schema.accountant_status[])',
      {
        accountantStatuses: f.accountantStatuses,
      },
    );
  }
  if (f.tags) where('ec.tags && :tags', { tags: f.tags });
  if (f.excludedTags) {
    where('NOT COALESCE(ec.tags && :excludedTags, FALSE)', { excludedTags: f.excludedTags });
  }
  if (f.withoutTags) where('COALESCE(array_length(ec.tags, 1), 0) = 0');
  if (f.businessTripIds) {
    where('ec.business_trip_id = ANY (:businessTripIds::uuid[])', {
      businessTripIds: f.businessTripIds,
    });
  }
  if (f.accountIds) where('ec.account_array && :accountIds::uuid[]', { accountIds: f.accountIds });
  if (f.excludedAccountIds) {
    where('NOT COALESCE(ec.account_array && :excludedAccountIds::uuid[], FALSE)', {
      excludedAccountIds: f.excludedAccountIds,
    });
  }
  if (f.withMissingCounterparty) {
    where(
      new Brackets(w =>
        w
          .where('COALESCE(ec.missing_counterparty_transactions, false) = true')
          .orWhere('COALESCE(ec.missing_counterparty_documents, false) = true'),
      ),
    );
  }
  if (f.missingInfo) {
    where('mi.missing_info && :missingInfo::TEXT[]', { missingInfo: f.missingInfo });
  }
  return query;
}

/**
 * The charges list: every filtered charge enriched with its aggregates, filtered and sorted (paged
 * by `chargesListSql`). `total_count` is the number of matching charges, taken before LIMIT/OFFSET.
 */
export function chargesListQuery(q: NewQuery, f: ChargesListFilters): Query {
  const query = q();

  if (f.freeText) {
    query.addCommonTableExpression(
      textMatches(q, 'freeText', f.freeTextNumeric && 'freeTextNumeric'),
      'search_matches',
    );
    query.setParameters({ freeText: f.freeText, freeTextNumeric: f.freeTextNumeric });
  }
  if (f.excludedFreeText) {
    query.addCommonTableExpression(
      textMatches(q, 'excludedFreeText', f.excludedFreeTextNumeric && 'excludedFreeTextNumeric'),
      'excluded_matches',
    );
    query.setParameters({
      excludedFreeText: f.excludedFreeText,
      excludedFreeTextNumeric: f.excludedFreeTextNumeric,
    });
  }

  query
    .addCommonTableExpression(filteredCharges(q, f), 'filtered_charges', { materialized: true })
    .addCommonTableExpression(yearsOfRelevance(q), 'years_of_relevance')
    .addCommonTableExpression(transactionsByCharge(q), 'transactions_by_charge')
    .addCommonTableExpression(documentsByCharge(q), 'documents_by_charge')
    .addCommonTableExpression(
      businessesByCharge(q, 'filtered_charges', { withMiscExpenses: true }),
      'businesses_by_charge',
    )
    .addCommonTableExpression(tagsByCharge(q, 'filtered_charges'), 'tags_by_charge')
    .addCommonTableExpression(ledgerByCharge(q), 'ledger_by_charge')
    .addCommonTableExpression(securitiesExecutionsByCharge(q), 'securities_executions_by_charge')
    .addCommonTableExpression(enrichedCharges(q), 'enriched_charges')
    .select('ec.*')
    .addSelect('ABS(ec.event_amount)', 'abs_event_amount')
    .addSelect('COUNT(*) OVER ()', 'total_count')
    .from('enriched_charges', 'ec');

  if (f.missingInfo) {
    query
      .addCommonTableExpression(miSecurityBusinesses(q), 'mi_security_businesses')
      .addCommonTableExpression(miExecutions(q), 'mi_executions')
      .addCommonTableExpression(miOffsetting(q), 'mi_offsetting')
      .addCommonTableExpression(miDocuments(q), 'mi_documents')
      .addCommonTableExpression(miFacts(q), 'mi_facts')
      .addSelect('mi.missing_info', 'missing_info')
      .leftJoin('mi_facts', 'f', 'f.charge_id = ec.id')
      .leftJoin(mainBusinessAndType(q), 'mb', 'TRUE')
      .leftJoin(
        TABLE.businesses,
        'b',
        'NOT mb.business_not_required AND b.id = mb.main_business_id',
      )
      .leftJoin(missingInfoList(q), 'mi', 'TRUE')
      .setParameter('dividendPaymentBusinessIds', f.dividendPaymentBusinessIds);
  } else {
    query.addSelect('NULL::TEXT[]', 'missing_info');
  }

  whereEnriched(query, f);

  if (f.sort) {
    query.orderBy(SORT_KEYS[f.sort.column], f.sort.asc ? 'ASC' : 'DESC');
  }
  query.addOrderBy('ec.id');

  return query;
}

/**
 * The charges list as SQL text and values, compiled once per shape (see `compileByShape`): the
 * text depends on which filters are set, on `chargeType` and on `sort`; everything else is a
 * parameter. Paging is a parameter too, `LIMIT NULL OFFSET NULL` being every row, so pages of one
 * list share their text.
 */
export function chargesListSql(q: NewQuery, f: ChargesListFilters): [string, unknown[]] {
  return compileByShape(shapeOf(f, ['chargeType', 'sort']), () => chargesListQuery(q, f), f, {
    sql: 'LIMIT :limit OFFSET :offset',
    parameterNames: ['limit', 'offset'],
  });
}

// ---------------------------------------------------------------------------------------------
// Similar charges
// ---------------------------------------------------------------------------------------------

export type SimilarChargesFilters = {
  ownerId: string | null;
  businessId: string | null;
  businessArray: readonly string[] | null;
  withMissingTags: boolean;
  withMissingDescription: boolean;
  tagsDifferentThan: readonly string[] | null;
  descriptionDifferentThan: string | null;
};

/**
 * The owner's charges with the same main counterparty (or exactly the same counterparties),
 * optionally only those missing tags or a description, or whose tags or description differ from
 * the given ones. Newest first.
 */
export function similarChargesQuery(q: NewQuery, f: SimilarChargesFilters): Query {
  const ownerCharges = q()
    .select('c.*')
    .from(ChargeEntity, 'c')
    .where('c.owner_id = :ownerId', { ownerId: f.ownerId });

  // Only the earliest dates are read (for the order), so these are all the aggregates it takes.
  const transactionDates = aggregatePerCharge(q, 'owner_charges', [TABLE.transactions, 't'], {
    min_event_date: 'min(t.event_date)',
    min_debit_date: `min(${DEBIT_DATE})`,
  });
  const documentDates = aggregatePerCharge(q, 'owner_charges', [TABLE.documents, 'd'], {
    min_event_date: `min(d.date) FILTER (WHERE ${IS_ACCOUNTANCY_DOC})`,
    min_any_event_date: 'min(d.date)',
  });
  const ledgerDates = aggregatePerCharge(q, 'owner_charges', [TABLE.ledgerRecords, 'lr'], {
    min_value_date: 'min(lr.value_date)',
    min_invoice_date: 'min(lr.invoice_date)',
  });

  const query = q()
    .addCommonTableExpression(ownerCharges, 'owner_charges')
    .addCommonTableExpression(transactionDates, 'transactions_by_charge')
    .addCommonTableExpression(documentDates, 'documents_by_charge')
    .addCommonTableExpression(
      businessesByCharge(q, 'owner_charges', { withMiscExpenses: false }),
      'businesses_by_charge',
    )
    .addCommonTableExpression(tagsByCharge(q, 'owner_charges'), 'tags_by_charge')
    .addCommonTableExpression(ledgerDates, 'ledger_by_charge')
    .select('c.*')
    .from('owner_charges', 'c')
    .leftJoin('transactions_by_charge', 'tbc', 'tbc.charge_id = c.id')
    .leftJoin('documents_by_charge', 'dbc', 'dbc.charge_id = c.id')
    .leftJoin('businesses_by_charge', 'bbc', 'bbc.charge_id = c.id')
    .leftJoin(
      TABLE.businesses,
      'b',
      'b.id = bbc.filtered_business_array[1] AND array_length(bbc.filtered_business_array, 1) = 1',
    )
    .leftJoin('tags_by_charge', 'tgc', 'tgc.charge_id = c.id')
    .leftJoin('ledger_by_charge', 'lbc', 'lbc.charge_id = c.id')
    .where(
      new Brackets(w =>
        w
          .where('b.id IS NOT NULL AND b.id = :businessId', { businessId: f.businessId })
          .orWhere(
            'bbc.business_array IS NOT NULL AND bbc.business_array @> :businessArray AND bbc.business_array <@ :businessArray',
            { businessArray: f.businessArray },
          ),
      ),
    );

  if (f.withMissingTags) query.andWhere('tgc.tags_array IS NULL');
  if (f.withMissingDescription) query.andWhere('c.user_description IS NULL');
  if (f.tagsDifferentThan) {
    query.andWhere(
      'NOT ((tgc.tags_array @> :tagsDifferentThan) AND (tgc.tags_array <@ :tagsDifferentThan))',
      { tagsDifferentThan: f.tagsDifferentThan },
    );
  }
  if (f.descriptionDifferentThan != null) {
    query.andWhere('c.user_description IS DISTINCT FROM :descriptionDifferentThan', {
      descriptionDifferentThan: f.descriptionDifferentThan,
    });
  }

  const documentsDate = 'COALESCE(dbc.min_event_date, dbc.min_any_event_date)';
  return query.orderBy(
    `(COALESCE(${documentsDate}, tbc.min_debit_date, tbc.min_event_date, lbc.min_value_date, lbc.min_invoice_date), COALESCE(tbc.min_event_date, ${documentsDate}), c.id)`,
    'DESC',
  );
}

/** `similarChargesQuery` as SQL text and values, compiled once per shape (see `compileByShape`). */
export function similarChargesSql(q: NewQuery, f: SimilarChargesFilters): [string, unknown[]] {
  return compileByShape(shapeOf(f), () => similarChargesQuery(q, f), f);
}
