import { EntitySchema } from 'typeorm';

/*
 * The other tables the charges queries read, registered with TypeORM by name and primary key only.
 *
 * TypeORM cannot join a table it has no entity for: `leftJoin('accounter_schema.businesses', ...)`
 * reads the dotted name as a relation path (`alias.relation`) and fails. Registering each table is
 * the supported way around that. The queries select and compare these tables' columns in SQL
 * expressions, so no other column needs declaring; the primary key is there because TypeORM
 * refuses an entity without one.
 *
 * Queries name a table by its entity name (`TABLE.businesses` is `'businesses'`), which TypeORM
 * resolves to `"accounter_schema"."businesses"`. Passing the `EntitySchema` itself works at run
 * time, but the join methods are typed to accept only a class or a string.
 */
function table(
  name: string,
  primaryKey: Record<string, 'uuid' | 'date' | 'text'> = { id: 'uuid' },
) {
  return new EntitySchema({
    name,
    schema: 'accounter_schema',
    tableName: name,
    columns: Object.fromEntries(
      Object.entries(primaryKey).map(([column, type]) => [column, { type, primary: true }]),
    ),
  });
}

const SCHEMAS = {
  businesses: table('businesses'),
  businessTaxCategoryMatch: table('business_tax_category_match', {
    business_id: 'uuid',
    owner_id: 'uuid',
  }),
  businessTripCharges: table('business_trip_charges', { charge_id: 'uuid' }),
  businessesSecurities: table('businesses_securities'),
  chargeSpread: table('charge_spread', { charge_id: 'uuid', year_of_relevance: 'date' }),
  chargeTags: table('charge_tags', { charge_id: 'uuid', tag_id: 'uuid' }),
  chargesSecuritiesExecutions: table('charges_securities_executions', { execution_id: 'uuid' }),
  documents: table('documents'),
  documentsIssued: table('documents_issued'),
  // No primary key in the database; one row per date.
  exchangeRates: table('exchange_rates', { exchange_date: 'date' }),
  financialEntities: table('financial_entities'),
  ledgerRecords: table('ledger_records'),
  miscExpenses: table('misc_expenses'),
  poalimSecuritiesTransactions: table('poalim_securities_transactions'),
  securityIdentifiers: table('security_identifiers'),
  transactions: table('transactions'),
  userContext: table('user_context', { owner_id: 'uuid' }),
};

/** What the data source registers. */
export const TABLE_SCHEMAS = Object.values(SCHEMAS);

export const TABLE = Object.fromEntries(
  Object.entries(SCHEMAS).map(([key, schema]) => [key, schema.options.name]),
) as { readonly [K in keyof typeof SCHEMAS]: string };

export type Table = string;
