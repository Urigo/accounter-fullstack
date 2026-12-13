import type { Client, PoolClient } from 'pg';
import { makeUUID } from '../src/__tests__/factories/index.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
  ensureTaxCategoryForEntity,
} from '../src/__tests__/helpers/seed-helpers.js';

/**
 * Seed minimal admin context required for Phase 1
 *
 * Creates:
 * - Admin business entity (self-owned)
 * - Authority businesses (VAT, Tax, Social Security)
 * - General tax categories (DEFAULT, Exchange Rates, etc.)
 * - Cross-year tax categories (Expenses to Pay, etc.)
 * - businesses_admin row, holding the business start date and the admin context (ILS defaults)
 *
 * @param client - PostgreSQL client (should be in a transaction for rollback safety)
 * @param options.name - Name of the admin business. Its id is derived from it with
 *   `makeUUID('business', name)`, as `bootstrapNewClient` does. Default: `Admin Business`.
 * @param options.registrationDate - The business start date (YYYY-MM-DD), set when the admin
 *   business has none. Default: `2020-01-01`.
 * @returns Promise resolving to admin entity ID
 */
export async function seedAdminCore(
  client: PoolClient | Client,
  {
    name: adminName = 'Admin Business',
    registrationDate = '2020-01-01',
  }: { name?: string; registrationDate?: string } = {},
): Promise<{ adminEntityId: string }> {
  console.log('🌱 Starting admin context seed...');

  // 0. Ensure required reference data exists for FKs inside this transaction
  // Countries: 'ISR' is the default for businesses.country and the admin context's locality
  try {
    await client.query(
      `INSERT INTO accounter_schema.countries (code, name)
       VALUES ($1, $2)
       ON CONFLICT (code) DO NOTHING`,
      ['ISR', 'Israel'],
    );
  } catch (e) {
    console.warn(
      '⚠️  Failed to ensure countries reference data (ISR). Subsequent inserts may fail:',
      e,
    );
  }

  // 1. Create admin business entity
  console.log('Creating admin business entity...');

  // First check if admin entity already exists (by name and type, ignoring owner_id for admin)
  const adminId = makeUUID('business', adminName);
  const { id } = await ensureFinancialEntity(client, {
    id: adminId,
    name: adminName,
    type: 'business',
  });
  const adminEntityId = id;
  console.log(`✅ Admin entity: ${adminEntityId}`);

  // Create corresponding business record
  await ensureBusinessForEntity(client, adminEntityId, { ownerId: adminEntityId });
  console.log('✅ Admin business record created');

  // Update owner_id to self
  await client.query(`UPDATE accounter_schema.financial_entities SET owner_id = $1 WHERE id = $1`, [
    adminEntityId,
  ]);
  console.log('✅ Admin entity owner_id set to self');

  // Register as an admin business, as `bootstrapNewClient` does (business_users and api_keys
  // reference it). It holds the business start date, `AdminContext.dateEstablished`. A date
  // already set is kept.
  await client.query(
    `INSERT INTO accounter_schema.businesses_admin (id, owner_id, registration_date)
     VALUES ($1, $1, $2::date)
     ON CONFLICT (id) DO UPDATE
     SET registration_date = COALESCE(
       accounter_schema.businesses_admin.registration_date,
       EXCLUDED.registration_date
     )`,
    [adminEntityId, registrationDate],
  );
  console.log('✅ Admin business record (businesses_admin) ensured');

  // 2. Create authority businesses
  const authorities = {
    businesses: ['VAT', 'Tax', 'Social Security'],
    taxCategories: ['Input Vat', 'Output Vat', 'Property Output Vat', 'Tax Expenses'],
  };

  console.log('Creating authority businesses...');
  const authorityBusinessIds: Record<string, string> = {};
  for (const name of authorities.businesses) {
    const { id } = await ensureFinancialEntity(client, {
      name,
      type: 'business',
      ownerId: adminEntityId,
    });
    authorityBusinessIds[name] = id;
    await ensureBusinessForEntity(client, id, {
      isDocumentsOptional: true,
      ownerId: adminEntityId,
    });
  }
  console.log(`✅ Created ${authorities.businesses.length} authority businesses`);

  // 3. Create authority tax categories
  console.log('Creating authority tax categories...');
  const authorityTaxCategoryIds: Record<string, string> = {};
  for (const name of authorities.taxCategories) {
    const { id } = await ensureFinancialEntity(client, {
      name,
      type: 'tax_category',
      ownerId: adminEntityId,
    });
    authorityTaxCategoryIds[name] = id;
    await ensureTaxCategoryForEntity(client, id, { ownerId: adminEntityId });
  }
  console.log(`✅ Created ${authorities.taxCategories.length} authority tax categories`);

  // 4. Create general tax categories
  const generalTaxCategories = [
    'DEFAULT (missing)',
    'Exchange Rates',
    'Income Exchange Rates',
    'Exchange Revaluation',
    'Fee',
    'General Fee',
    'Fine',
    'Untaxable Gifts',
    'Balance Cancellation',
    'Development Foreign',
    'Development Local',
    'Salary Excess Expenses',
  ];

  console.log('Creating general tax categories...');
  const generalTaxCategoryIds: Record<string, string> = {};
  for (const name of generalTaxCategories) {
    const { id } = await ensureFinancialEntity(client, {
      name,
      type: 'tax_category',
      ownerId: adminEntityId,
    });
    generalTaxCategoryIds[name] = id;
    await ensureTaxCategoryForEntity(client, id, { ownerId: adminEntityId });
  }
  console.log(`✅ Created ${generalTaxCategories.length} general tax categories`);

  // 5. Create cross-year tax categories
  const crossYearTaxCategories = [
    'Expenses to Pay',
    'Expenses in Advance',
    'Income to Collect',
    'Income in Advance',
  ];

  console.log('Creating cross-year tax categories...');
  const crossYearTaxCategoryIds: Record<string, string> = {};
  for (const name of crossYearTaxCategories) {
    const { id } = await ensureFinancialEntity(client, {
      name,
      type: 'tax_category',
      ownerId: adminEntityId,
    });
    crossYearTaxCategoryIds[name] = id;
    await ensureTaxCategoryForEntity(client, id, { ownerId: adminEntityId });
  }
  console.log(`✅ Created ${crossYearTaxCategories.length} cross-year tax categories`);

  // 6. Admin context, on the admin business row
  const context = {
    default_local_currency: 'ILS',
    default_fiat_currency_for_crypto_conversions: 'USD',
    locality: 'ISR',
    default_tax_category_id: generalTaxCategoryIds['DEFAULT (missing)'],
    vat_business_id: authorityBusinessIds['VAT'],
    input_vat_tax_category_id: authorityTaxCategoryIds['Input Vat'],
    output_vat_tax_category_id: authorityTaxCategoryIds['Output Vat'],
    property_output_vat_tax_category_id: authorityTaxCategoryIds['Property Output Vat'],
    tax_business_id: authorityBusinessIds['Tax'],
    tax_expenses_tax_category_id: authorityTaxCategoryIds['Tax Expenses'],
    social_security_business_id: authorityBusinessIds['Social Security'],
    exchange_rate_tax_category_id: generalTaxCategoryIds['Exchange Rates'],
    income_exchange_rate_tax_category_id: generalTaxCategoryIds['Income Exchange Rates'],
    exchange_rate_revaluation_tax_category_id: generalTaxCategoryIds['Exchange Revaluation'],
    fee_tax_category_id: generalTaxCategoryIds['Fee'],
    general_fee_tax_category_id: generalTaxCategoryIds['General Fee'],
    fine_tax_category_id: generalTaxCategoryIds['Fine'],
    untaxable_gifts_tax_category_id: generalTaxCategoryIds['Untaxable Gifts'],
    balance_cancellation_tax_category_id: generalTaxCategoryIds['Balance Cancellation'],
    development_foreign_tax_category_id: generalTaxCategoryIds['Development Foreign'],
    development_local_tax_category_id: generalTaxCategoryIds['Development Local'],
    expenses_to_pay_tax_category_id: crossYearTaxCategoryIds['Expenses to Pay'],
    expenses_in_advance_tax_category_id: crossYearTaxCategoryIds['Expenses in Advance'],
    income_to_collect_tax_category_id: crossYearTaxCategoryIds['Income to Collect'],
    income_in_advance_tax_category_id: crossYearTaxCategoryIds['Income in Advance'],
    salary_excess_expenses_tax_category_id: generalTaxCategoryIds['Salary Excess Expenses'],
    initial_accounter_year: 2020,
  };

  // Only where the admin business has no admin context yet: an existing one is left as it is.
  const assignments = Object.keys(context)
    .map((column, i) => `${column} = $${i + 2}`)
    .join(', ');
  const createdContext = await client.query(
    `UPDATE accounter_schema.businesses_admin SET ${assignments} WHERE id = $1 AND default_tax_category_id IS NULL`,
    [adminEntityId, ...Object.values(context)],
  );
  if (createdContext.rowCount) {
    console.log('✅ Admin context created');
  } else {
    console.log('ℹ️  Admin context already exists, skipping');
  }

  console.log('🎉 Admin context seed complete!');
  return { adminEntityId };
}
