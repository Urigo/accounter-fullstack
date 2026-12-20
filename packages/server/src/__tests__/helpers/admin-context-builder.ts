import type { Client, Pool, PoolClient } from 'pg';
import { qualifyTable } from './test-db-config.js';
import type { AdminContext } from '../../modules/admin-context/types.js';

/**
 * Builds AdminContext from the admin context columns of the admin business's `businesses_admin` row.
 * 
 * This helper eliminates ~100 lines of duplication across integration tests
 * by querying the database for the full admin context configuration.
 * 
 * @param client - Database client connection
 * @param businessName - Name of the admin business entity (default: 'Admin Business')
 * @returns Complete AdminContext object with all required fields populated from DB
 * 
 * @example
 * ```typescript
 * const client = await pool.connect();
 * try {
 *   const adminContext = await buildAdminContextFromDb(client);
 *   // Use adminContext in test...
 * } finally {
 *   client.release();
 * }
 * ```
 */
export async function buildAdminContextFromDb(
  client: PoolClient,
  businessName: string = 'Admin Business'
): Promise<AdminContext> {
  const contextResult = await client.query(
    `SELECT ba.*
     FROM ${qualifyTable('businesses_admin')} ba
     JOIN ${qualifyTable('financial_entities')} fe ON fe.id = ba.id
     WHERE fe.name = $1 AND fe.type = $2
       AND ba.default_tax_category_id IS NOT NULL
     LIMIT 1`,
    [businessName, 'business']
  );

  if (contextResult.rows.length === 0) {
    throw new Error(
      `Admin context not found for business "${businessName}". ` +
      `Ensure seedAdminCore() has been called before tests.`
    );
  }

  const dbContext = contextResult.rows[0];
  const adminBusinessId = dbContext.id as string;

  return {
    defaultLocalCurrency: dbContext.default_local_currency,
    defaultCryptoConversionFiatCurrency: dbContext.default_fiat_currency_for_crypto_conversions,
    ownerId: adminBusinessId,
    defaultTaxCategoryId: dbContext.default_tax_category_id,
    locality: dbContext.locality || 'Israel',
    // `date` columns come back as `yyyy-mm-dd` strings (see `pgTypeParsers`)
    ledgerLock: dbContext.ledger_lock ?? undefined,
    dateEstablished: dbContext.registration_date ?? undefined,
    initialAccounterYear: dbContext.initial_accounter_year ?? undefined,
    authorities: {
      vatBusinessId: dbContext.vat_business_id,
      inputVatTaxCategoryId: dbContext.input_vat_tax_category_id,
      outputVatTaxCategoryId: dbContext.output_vat_tax_category_id,
      propertyOutputVatTaxCategoryId: dbContext.property_output_vat_tax_category_id,
      taxBusinessId: dbContext.tax_business_id,
      taxExpensesTaxCategoryId: dbContext.tax_expenses_tax_category_id,
      taxPayableAccountIds: dbContext.tax_payable_account_ids?.length
        ? dbContext.tax_payable_account_ids
        : [dbContext.tax_business_id],
      deferredTaxAssetTaxCategoryId: dbContext.deferred_tax_asset_tax_category_id ?? null,
      deferredTaxExpensesTaxCategoryId: dbContext.deferred_tax_expenses_tax_category_id ?? null,
      socialSecurityBusinessId: dbContext.social_security_business_id,
      vatReportExcludedBusinessNames: [],
    },
    general: {
      taxCategories: {
        exchangeRateTaxCategoryId: dbContext.exchange_rate_tax_category_id,
        incomeExchangeRateTaxCategoryId: dbContext.income_exchange_rate_tax_category_id,
        exchangeRevaluationTaxCategoryId: dbContext.exchange_rate_revaluation_tax_category_id,
        feeTaxCategoryId: dbContext.fee_tax_category_id,
        generalFeeTaxCategoryId: dbContext.general_fee_tax_category_id,
        fineTaxCategoryId: dbContext.fine_tax_category_id,
        untaxableGiftsTaxCategoryId: dbContext.untaxable_gifts_tax_category_id,
        balanceCancellationTaxCategoryId: dbContext.balance_cancellation_tax_category_id,
        developmentForeignTaxCategoryId: dbContext.development_foreign_tax_category_id,
        developmentLocalTaxCategoryId: dbContext.development_local_tax_category_id,
        salaryExcessExpensesTaxCategoryId: dbContext.salary_excess_expenses_tax_category_id,
        donationsTaxCategoryId: dbContext.donations_tax_category_id ?? null,
        retainedEarningsTaxCategoryId: dbContext.retained_earnings_tax_category_id ?? null,
      },
    },
    crossYear: {
      expensesToPayTaxCategoryId: dbContext.expenses_to_pay_tax_category_id,
      expensesInAdvanceTaxCategoryId: dbContext.expenses_in_advance_tax_category_id,
      incomeToCollectTaxCategoryId: dbContext.income_to_collect_tax_category_id,
      incomeInAdvanceTaxCategoryId: dbContext.income_in_advance_tax_category_id,
    },
    financialAccounts: {
      poalimBusinessId: null,
      discountBusinessId: null,
      otsarHahayalBusinessId: null,
      swiftBusinessId: null,
      isracardBusinessId: null,
      amexBusinessId: null,
      calBusinessId: null,
      otsarHahayalCreditCardBusinessId: null,
      etanaBusinessId: null,
      payoneerBusinessId: null,
      krakenBusinessId: null,
      etherScanBusinessId: null,
      foreignSecuritiesBusinessId: null,
      bankAccountIds: [],
      creditCardIds: [],
      internalWalletsIds: [],
    },
    bankDeposits: { 
      bankDepositBusinessId: null, 
      bankDepositInterestIncomeTaxCategoryId: null,
      bankDepositWithholdingTaxCategoryId: null,
    },
    foreignSecurities: { 
      foreignSecuritiesBusinessId: null, 
      foreignSecuritiesFeesCategoryId: null,
      sortCode: null,
      taxCategories: {},
    },
    salaries: {
      zkufotExpensesTaxCategoryId: null,
      zkufotIncomeTaxCategoryId: null,
      socialSecurityExpensesTaxCategoryId: null,
      salaryExpensesTaxCategoryId: null,
      trainingFundExpensesTaxCategoryId: null,
      compensationFundExpensesTaxCategoryId: null,
      pensionExpensesTaxCategoryId: null,
      batchedEmployeesBusinessId: null,
      batchedFundsBusinessId: null,
      salaryBatchedBusinessIds: [],
      taxDeductionsBusinessId: null,
      recoveryReserveExpensesTaxCategoryId: null,
      recoveryReserveTaxCategoryId: null,
      vacationReserveExpensesTaxCategoryId: null,
      vacationReserveTaxCategoryId: null,
      vacationReserveDivisorFiveDayWeek: null,
      vacationReserveDivisorSixDayWeek: null,
      vacationReserveEmployerCostRate: null,
      vacationReserveIncludeEmployerCosts: false,
    },
    businessTrips: { 
      businessTripTaxCategoryId: null, 
      businessTripTagId: null 
    },
    dividends: {
      dividendWithholdingTaxBusinessId: null,
      dividendTaxCategoryId: null,
      dividendPaymentBusinessIds: [],
      dividendBusinessIds: [],
    },
    depreciation: {
      accumulatedDepreciationTaxCategoryId: null,
      rndDepreciationExpensesTaxCategoryId: null,
      gnmDepreciationExpensesTaxCategoryId: null,
      marketingDepreciationExpensesTaxCategoryId: null,
      disposalGainTaxCategoryId: null,
      disposalLossTaxCategoryId: null,
      correctionTaxCategoryId: null,
    },
  };
}

/**
 * `businesses_admin` columns that describe the admin business itself, not its admin context:
 * `copyAdminContext` leaves them as they are. Every other column is a context setting.
 */
const ADMIN_BUSINESS_OWN_COLUMNS = new Set([
  'id',
  'owner_id',
  'registration_date',
  'tax_nikuim_pinkas_number',
  'company_tax_id',
  'advance_tax_rates',
  'tax_advances_ids',
  'social_security_employer_ids',
  'withholding_tax_annual_ids',
  'tax_assessing_office',
  'tax_representative_name',
  'tax_representative_license',
]);

/**
 * Gives a business a copy of another business's admin context, with `overrides` (column name to
 * value) applied: the way a test gives a fresh owner the complete settings of the seeded admin
 * without changing the shared row other suites read. Creates the target's `businesses_admin` row
 * when it has none; its own details (start date, tax file numbers) are kept.
 *
 * The client has to see both rows: a superuser, or one whose tenant scope covers both.
 */
export async function copyAdminContext(
  client: Pool | PoolClient | Client,
  fromBusinessId: string,
  toBusinessId: string,
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const table = qualifyTable('businesses_admin');
  const [schema, tableName] = table.split('.');
  const { rows } = await client.query<{ column_name: string }>(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = $2
     ORDER BY ordinal_position`,
    [schema, tableName],
  );
  const columns = rows
    .map(row => row.column_name)
    .filter(column => !ADMIN_BUSINESS_OWN_COLUMNS.has(column))
    .map(column => `"${column}"`)
    .join(', ');

  await client.query(
    `INSERT INTO ${table} (id, owner_id) VALUES ($1, $1) ON CONFLICT (id) DO NOTHING`,
    [toBusinessId],
  );
  const result = await client.query(
    `UPDATE ${table} target
     SET (${columns}) = (
       SELECT ${columns}
       FROM jsonb_populate_record(NULL::${table}, to_jsonb(source) || $3::jsonb)
     )
     FROM ${table} source
     WHERE source.id = $1
       AND source.default_tax_category_id IS NOT NULL
       AND target.id = $2`,
    [fromBusinessId, toBusinessId, JSON.stringify(overrides)],
  );
  if (result.rowCount !== 1) {
    throw new Error(`No admin context to copy from ${fromBusinessId}; seed the admin first`);
  }
}
