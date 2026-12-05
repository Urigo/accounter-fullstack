import type { Compilable, Selectable } from 'kysely';
import { defineEntity, MikroORM, p, type InferDBFromKysely } from '@mikro-orm/postgresql';

/**
 * The tables the charges queries read, as MikroORM entities. They are the only schema source: the
 * Kysely database type below, and through it every row type of `charges.provider.ts`, is inferred
 * from them, with no introspection or codegen step. Each lists the columns the queries use, except
 * `charges`, which lists every column because callers get its rows whole (`SELECT *`).
 *
 * Property names are the column names, so rows come back from `pg` already in the snake_case shape
 * callers read, without MikroORM's own mapping.
 */

export const ACCOUNTANT_STATUSES = ['UNAPPROVED', 'APPROVED', 'PENDING'] as const;
export const CHARGE_TYPES = [
  'CONVERSION',
  'PAYROLL',
  'FINANCIAL',
  'BANK_DEPOSIT',
  'BUSINESS_TRIP',
  'COMMON',
  'CREDITCARD_BANK',
  'DIVIDEND',
  'FOREIGN_SECURITIES',
  'INTERNAL',
  'VAT',
] as const;
export const CURRENCIES = [
  'ILS',
  'USD',
  'EUR',
  'GBP',
  'USDC',
  'GRT',
  'ETH',
  'JPY',
  'AUD',
  'SEK',
  'CAD',
] as const;
export const DOCUMENT_TYPES = [
  'INVOICE',
  'RECEIPT',
  'INVOICE_RECEIPT',
  'PROFORMA',
  'UNPROCESSED',
  'CREDIT_INVOICE',
  'OTHER',
] as const;

export type accountant_status = (typeof ACCOUNTANT_STATUSES)[number];
export type charge_type = (typeof CHARGE_TYPES)[number];
export type currency = (typeof CURRENCIES)[number];
export type document_type = (typeof DOCUMENT_TYPES)[number];

const SCHEMA = 'accounter_schema';
const uuidPk = () => p.uuid().primary().defaultRaw('gen_random_uuid()');

const Charge = defineEntity({
  name: 'Charge',
  tableName: 'charges',
  schema: SCHEMA,
  properties: {
    id: uuidPk(),
    owner_id: p.uuid(),
    is_property: p.boolean().default(false),
    user_description: p.text().nullable(),
    created_at: p.datetime().defaultRaw('now()'),
    updated_at: p.datetime().defaultRaw('now()'),
    tax_category_id: p.uuid().nullable(),
    invoice_payment_currency_diff: p.boolean().nullable(),
    type: p.enum(CHARGE_TYPES).nullable(),
    optional_vat: p.boolean().default(false),
    accountant_status: p.enum(ACCOUNTANT_STATUSES).default('UNAPPROVED'),
    documents_optional_flag: p.boolean().default(false),
  },
});

const Transaction = defineEntity({
  name: 'Transaction',
  tableName: 'transactions',
  schema: SCHEMA,
  properties: {
    id: uuidPk(),
    charge_id: p.uuid(),
    account_id: p.uuid(),
    business_id: p.uuid().nullable(),
    amount: p.decimal(),
    currency: p.enum(CURRENCIES),
    event_date: p.date(),
    debit_date: p.date().nullable(),
    debit_date_override: p.date().nullable(),
    debit_timestamp: p.datetime().nullable(),
    is_fee: p.boolean(),
    source_description: p.text().nullable(),
    source_reference: p.text(),
  },
});

const Document = defineEntity({
  name: 'Document',
  tableName: 'documents',
  schema: SCHEMA,
  properties: {
    id: uuidPk(),
    charge_id: p.uuid().nullable(),
    type: p.enum(DOCUMENT_TYPES),
    date: p.date().nullable(),
    serial_number: p.text().nullable(),
    total_amount: p.double().nullable(),
    vat_amount: p.double().nullable(),
    currency_code: p.enum(CURRENCIES).nullable(),
    creditor_id: p.uuid().nullable(),
    debtor_id: p.uuid().nullable(),
    allocation_number: p.string().nullable(),
    description: p.text().nullable(),
    remarks: p.text().nullable(),
  },
});

const DocumentIssued = defineEntity({
  name: 'DocumentIssued',
  tableName: 'documents_issued',
  schema: SCHEMA,
  properties: { id: p.uuid().primary(), status: p.string() },
});

const FinancialEntity = defineEntity({
  name: 'FinancialEntity',
  tableName: 'financial_entities',
  schema: SCHEMA,
  properties: { id: p.uuid().primary(), name: p.text() },
});

const Business = defineEntity({
  name: 'Business',
  tableName: 'businesses',
  schema: SCHEMA,
  properties: {
    id: p.uuid().primary(),
    country: p.string(),
    no_invoices_required: p.boolean(),
    can_settle_with_receipt: p.boolean(),
    exempt_dealer: p.boolean(),
    optional_vat: p.boolean(),
  },
});

const ChargeSpread = defineEntity({
  name: 'ChargeSpread',
  tableName: 'charge_spread',
  schema: SCHEMA,
  properties: { charge_id: p.uuid().primary(), year_of_relevance: p.date().primary() },
});

const ChargeTag = defineEntity({
  name: 'ChargeTag',
  tableName: 'charge_tags',
  schema: SCHEMA,
  properties: { charge_id: p.uuid().primary(), tag_id: p.uuid().primary() },
});

const LedgerRecord = defineEntity({
  name: 'LedgerRecord',
  tableName: 'ledger_records',
  schema: SCHEMA,
  properties: {
    id: p.uuid().primary(),
    charge_id: p.uuid(),
    credit_entity1: p.uuid().nullable(),
    credit_entity2: p.uuid().nullable(),
    debit_entity1: p.uuid().nullable(),
    debit_entity2: p.uuid().nullable(),
    value_date: p.date(),
    invoice_date: p.date(),
  },
});

const MiscExpense = defineEntity({
  name: 'MiscExpense',
  tableName: 'misc_expenses',
  schema: SCHEMA,
  properties: {
    id: p.uuid().primary(),
    charge_id: p.uuid(),
    creditor_id: p.uuid(),
    debtor_id: p.uuid(),
  },
});

const ChargeSecuritiesExecution = defineEntity({
  name: 'ChargeSecuritiesExecution',
  tableName: 'charges_securities_executions',
  schema: SCHEMA,
  properties: { execution_id: p.uuid().primary(), charge_id: p.uuid().nullable() },
});

const PoalimSecuritiesTransaction = defineEntity({
  name: 'PoalimSecuritiesTransaction',
  tableName: 'poalim_securities_transactions',
  schema: SCHEMA,
  properties: {
    id: p.uuid().primary(),
    owner_id: p.uuid(),
    security: p.text(),
    isin: p.text().nullable(),
    trade_date: p.date(),
    value_date: p.date().nullable(),
  },
});

const BusinessTripCharge = defineEntity({
  name: 'BusinessTripCharge',
  tableName: 'business_trip_charges',
  schema: SCHEMA,
  properties: { charge_id: p.uuid().primary(), business_trip_id: p.uuid().nullable() },
});

const BusinessTaxCategoryMatch = defineEntity({
  name: 'BusinessTaxCategoryMatch',
  tableName: 'business_tax_category_match',
  schema: SCHEMA,
  properties: {
    business_id: p.uuid().primary(),
    owner_id: p.uuid().primary(),
    tax_category_id: p.uuid(),
  },
});

const Depreciation = defineEntity({
  name: 'Depreciation',
  tableName: 'depreciation',
  schema: SCHEMA,
  properties: { id: p.uuid().primary(), charge_id: p.uuid() },
});

const BusinessSecurity = defineEntity({
  name: 'BusinessSecurity',
  tableName: 'businesses_securities',
  schema: SCHEMA,
  properties: { id: p.uuid().primary() },
});

const SecurityIdentifier = defineEntity({
  name: 'SecurityIdentifier',
  tableName: 'security_identifiers',
  schema: SCHEMA,
  properties: {
    id: p.uuid().primary(),
    owner_id: p.uuid(),
    business_id: p.uuid(),
    identifier_type: p.string(),
    identifier_value: p.text(),
  },
});

const UserContext = defineEntity({
  name: 'UserContext',
  tableName: 'user_context',
  schema: SCHEMA,
  properties: {
    owner_id: p.uuid().primary(),
    default_local_currency: p.enum(CURRENCIES),
    bank_deposit_business_id: p.uuid().nullable(),
    securities_context: p.json<Record<string, unknown>>(),
    dividend_withholding_tax_business_id: p.uuid().nullable(),
    vat_business_id: p.uuid(),
    isracard_business_id: p.uuid().nullable(),
    amex_business_id: p.uuid().nullable(),
    cal_business_id: p.uuid().nullable(),
    otsar_hahayal_credit_card_business_id: p.uuid().nullable(),
    general_fee_tax_category_id: p.uuid(),
    locality: p.string(),
  },
});

const ExchangeRate = defineEntity({
  name: 'ExchangeRate',
  tableName: 'exchange_rates',
  schema: SCHEMA,
  properties: {
    exchange_date: p.date().primary(),
    usd: p.decimal().nullable(),
    eur: p.decimal().nullable(),
    gbp: p.decimal().nullable(),
    cad: p.decimal().nullable(),
    jpy: p.decimal().nullable(),
    aud: p.decimal().nullable(),
    sek: p.decimal().nullable(),
  },
});

/**
 * Builds SQL only. MikroORM's own execution path (`em.execute`, `qb.execute`, Kysely's `execute`)
 * would open its own pool, outside the request's row-level-security session, so it is pointed at a
 * host that cannot resolve: anything that tries to run through it fails instead of bypassing RLS.
 * Queries are compiled here and sent through `TenantAwareDBClient` (see `runQuery`).
 */
const orm = new MikroORM({
  entities: [
    Charge,
    Transaction,
    Document,
    DocumentIssued,
    FinancialEntity,
    Business,
    ChargeSpread,
    ChargeTag,
    LedgerRecord,
    MiscExpense,
    ChargeSecuritiesExecution,
    PoalimSecuritiesTransaction,
    BusinessTripCharge,
    BusinessTaxCategoryMatch,
    Depreciation,
    BusinessSecurity,
    SecurityIdentifier,
    UserContext,
    ExchangeRate,
  ],
  dbName: 'compile-only',
  host: 'mikro-orm-compiles-only.invalid',
});

/** Kysely, typed from the entities above, every table qualified with `accounter_schema`. */
export const chargesDb = orm.em.getKysely().withSchema(SCHEMA);

export type ChargesDB = InferDBFromKysely<typeof chargesDb>;

/** A whole `accounter_schema.charges` row, as `SELECT *` returns it. */
export type ChargeRow = Selectable<ChargesDB['charges']>;

/** Anything with `pg`'s `query(text, values)`: `TenantAwareDBClient`, or a transaction's client. */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Compiles a Kysely query and runs it on the request's connection. */
export async function runQuery<Row>(db: Queryable, query: Compilable<Row>): Promise<Row[]> {
  const { sql, parameters } = query.compile();
  const { rows } = await db.query(sql, [...parameters]);
  return rows as Row[];
}
