/**
 * Drizzle table definitions for the queries built with Drizzle (so far: the charges provider).
 *
 * Pulled with `drizzle-kit pull` (see `drizzle.config.ts`, casing preserved so the keys are the
 * snake_case column names pg returns), then trimmed: `charges` is complete because its rows are
 * returned whole, the other tables list only the columns the queries read. Indexes, foreign keys
 * and RLS policies are left out; the migrations package owns the DDL. `date` columns carry
 * `TimelessDateString`, the type pgtyped is configured to give them.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { TimelessDateString } from '../types/index.js';

export const accounterSchema = pgSchema('accounter_schema');

const day = () => date().$type<TimelessDateString>();

export const chargeTypeEnum = accounterSchema.enum('charge_type', [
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
]);
export const documentTypeEnum = accounterSchema.enum('document_type', [
  'INVOICE',
  'RECEIPT',
  'INVOICE_RECEIPT',
  'PROFORMA',
  'UNPROCESSED',
  'CREDIT_INVOICE',
  'OTHER',
]);
export const accountantStatusEnum = accounterSchema.enum('accountant_status', [
  'UNAPPROVED',
  'APPROVED',
  'PENDING',
]);
export const documentStatusEnum = accounterSchema.enum('document_status', [
  'OPEN',
  'CLOSED',
  'MANUALLY_CLOSED',
  'CANCELLED',
  'CANCELLED_BY_OTHER_DOC',
]);
export const currencyEnum = accounterSchema.enum('currency', [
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
]);
export const securityIdentifierTypeEnum = accounterSchema.enum('security_identifier_type', [
  'POALIM_SECURITY_KEY',
  'ISIN',
]);

export const charges = accounterSchema.table('charges', {
  id: uuid()
    .default(sql`uuidv7()`)
    .notNull(),
  owner_id: uuid().notNull(),
  is_property: boolean().default(false).notNull(),
  user_description: text(),
  created_at: timestamp()
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  updated_at: timestamp()
    .default(sql`CURRENT_TIMESTAMP`)
    .notNull(),
  tax_category_id: uuid(),
  invoice_payment_currency_diff: boolean(),
  type: chargeTypeEnum(),
  optional_vat: boolean().default(false).notNull(),
  accountant_status: accountantStatusEnum().default('UNAPPROVED').notNull(),
  documents_optional_flag: boolean().default(false).notNull(),
});

export const transactions = accounterSchema.table('transactions', {
  id: uuid().notNull(),
  account_id: uuid().notNull(),
  charge_id: uuid().notNull(),
  source_description: text(),
  source_reference: text().notNull(),
  currency: currencyEnum().notNull(),
  event_date: day().notNull(),
  debit_date: day(),
  debit_date_override: day(),
  debit_timestamp: timestamp(),
  amount: numeric().notNull(),
  business_id: uuid(),
  is_fee: boolean().notNull(),
});

export const documents = accounterSchema.table('documents', {
  id: uuid().notNull(),
  charge_id: uuid(),
  type: documentTypeEnum().notNull(),
  date: day(),
  serial_number: text(),
  description: text(),
  remarks: text(),
  total_amount: doublePrecision(),
  vat_amount: doublePrecision(),
  currency_code: currencyEnum(),
  debtor_id: uuid(),
  creditor_id: uuid(),
  allocation_number: varchar({ length: 9 }),
});

export const documentsIssued = accounterSchema.table('documents_issued', {
  id: uuid().notNull(),
  status: documentStatusEnum().notNull(),
});

export const financialEntities = accounterSchema.table('financial_entities', {
  id: uuid().notNull(),
  name: text().notNull(),
});

export const businesses = accounterSchema.table('businesses', {
  id: uuid().notNull(),
  country: varchar({ length: 3 }).notNull(),
  no_invoices_required: boolean().notNull(),
  can_settle_with_receipt: boolean().notNull(),
  exempt_dealer: boolean().notNull(),
  optional_vat: boolean().notNull(),
});

export const businessTaxCategoryMatch = accounterSchema.table('business_tax_category_match', {
  business_id: uuid().notNull(),
  owner_id: uuid().notNull(),
  tax_category_id: uuid().notNull(),
});

export const businessTripCharges = accounterSchema.table('business_trip_charges', {
  business_trip_id: uuid(),
  charge_id: uuid().notNull(),
});

export const chargeSpread = accounterSchema.table('charge_spread', {
  charge_id: uuid().notNull(),
  year_of_relevance: day().notNull(),
});

export const chargeTags = accounterSchema.table('charge_tags', {
  charge_id: uuid().notNull(),
  tag_id: uuid().notNull(),
});

export const ledgerRecords = accounterSchema.table('ledger_records', {
  id: uuid().notNull(),
  charge_id: uuid().notNull(),
  debit_entity1: uuid(),
  credit_entity1: uuid(),
  debit_entity2: uuid(),
  credit_entity2: uuid(),
  invoice_date: day().notNull(),
  value_date: day().notNull(),
});

export const miscExpenses = accounterSchema.table('misc_expenses', {
  charge_id: uuid().notNull(),
  creditor_id: uuid().notNull(),
  debtor_id: uuid().notNull(),
});

export const chargesSecuritiesExecutions = accounterSchema.table('charges_securities_executions', {
  execution_id: uuid().notNull(),
  charge_id: uuid(),
});

export const poalimSecuritiesTransactions = accounterSchema.table(
  'poalim_securities_transactions',
  {
    id: uuid().notNull(),
    owner_id: uuid().notNull(),
    security: text().notNull(),
    isin: text(),
    trade_date: day().notNull(),
    value_date: day(),
  },
);

export const businessesSecurities = accounterSchema.table('businesses_securities', {
  id: uuid().notNull(),
});

export const securityIdentifiers = accounterSchema.table('security_identifiers', {
  owner_id: uuid().notNull(),
  business_id: uuid().notNull(),
  identifier_type: securityIdentifierTypeEnum().notNull(),
  identifier_value: text().notNull(),
});

export const userContext = accounterSchema.table('user_context', {
  owner_id: uuid().notNull(),
  default_local_currency: currencyEnum().notNull(),
  vat_business_id: uuid().notNull(),
  general_fee_tax_category_id: uuid().notNull(),
  isracard_business_id: uuid(),
  amex_business_id: uuid(),
  cal_business_id: uuid(),
  otsar_hahayal_credit_card_business_id: uuid(),
  bank_deposit_business_id: uuid(),
  dividend_withholding_tax_business_id: uuid(),
  locality: varchar({ length: 3 }).notNull(),
  securities_context: jsonb().notNull(),
});

export const exchangeRates = accounterSchema.table('exchange_rates', {
  exchange_date: day(),
  usd: numeric(),
  eur: numeric(),
  gbp: numeric(),
  cad: numeric(),
  jpy: numeric(),
  aud: numeric(),
  sek: numeric(),
});
