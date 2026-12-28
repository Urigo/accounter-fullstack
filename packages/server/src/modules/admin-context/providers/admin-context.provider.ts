import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { formatCurrency, resolveWriteTargetBusinessId } from '../../../shared/helpers/index.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { LedgerRecordsLockProvider } from '../../ledger/providers/ledger-records-lock.provider.js';
import {
  LedgerYearEndBalancesProvider,
  yearEndsLockedBetween,
} from '../../ledger/providers/ledger-year-end-balances.provider.js';
import { DIVIDEND_PAYMENT_BUSINESS_IDS } from '../helpers/dividend-payment-businesses.js';
import {
  mergeSecuritiesContext,
  parseStoredSecuritiesContext,
  serializeSecuritiesContext,
  type SecuritiesContextPatch,
} from '../helpers/securities-context.helper.js';
import type {
  AdminContext,
  IGetAdminContextForUpdateQuery,
  IGetAdminContextsQuery,
  IGetAdminContextsResult,
  IGetAdminContextWithSecurityBusinessesQuery,
  IGetLedgerLockForShareQuery,
  IGetLedgerLockForUpdateQuery,
  IGetSecuritiesContextForUpdateQuery,
  IGetSecurityBusinessIdsQuery,
  IUpdateAdminContextParams,
  IUpdateAdminContextQuery,
  IUpdateLedgerLockQuery,
  IUpdateSecuritiesContextQuery,
} from '../types.js';

/**
 * The admin context is stored on the admin business's `businesses_admin` row. A business has one
 * when `default_tax_category_id` is set: the settings a context requires are all set or all empty
 * (see `REQUIRED_ADMIN_CONTEXT_COLUMNS`). Every query that returns a context row returns the
 * whole row, so `normalizeContext` takes one row shape.
 */
const getAdminContexts = sql<IGetAdminContextsQuery>`
  SELECT *
  FROM accounter_schema.businesses_admin
  WHERE id IN $$ownerIds
    AND default_tax_category_id IS NOT NULL;
`;

/**
 * Deliberately raw SQL rather than going through SecurityBusinessesProvider: that provider
 * takes its owner id from this one, so injecting it back would close a DI cycle.
 */
const getSecurityBusinessIds = sql<IGetSecurityBusinessIdsQuery>`
  SELECT id, owner_id
  FROM accounter_schema.businesses_securities
  WHERE owner_id IN $$ownerIds;
`;

/**
 * The request's own context row together with the ids of its owner's security businesses, in one
 * statement: every request that reads the context pays one database round trip for it, not two.
 */
const getAdminContextWithSecurityBusinesses = sql<IGetAdminContextWithSecurityBusinessesQuery>`
  SELECT
    ba.*,
    ARRAY(
      SELECT bs.id
      FROM accounter_schema.businesses_securities bs
      WHERE bs.owner_id = ba.id
    ) AS "own_security_business_ids!"
  FROM accounter_schema.businesses_admin ba
  WHERE ba.id = $ownerId!
    AND ba.default_tax_category_id IS NOT NULL;
`;

/** A nullable numeric column as a number. */
function optionalNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The start date is the admin business's `registration_date`, the one date
 * `AdminBusiness.registrationDate` shows too.
 */

const updateAdminContext = sql<IUpdateAdminContextQuery>`
  UPDATE accounter_schema.businesses_admin
  SET
    registration_date = COALESCE(
      $dateEstablished::DATE,
      registration_date
    ),
    default_local_currency = COALESCE(
      $defaultLocalCurrency,
      default_local_currency
    ),
    default_fiat_currency_for_crypto_conversions = COALESCE(
      $defaultFiatCurrencyForCryptoConversions,
      default_fiat_currency_for_crypto_conversions
    ),
    default_tax_category_id = COALESCE(
      $defaultTaxCategoryId,
      default_tax_category_id
    ),
    vat_business_id = COALESCE(
      $vatBusinessId,
      vat_business_id
    ),
    input_vat_tax_category_id = COALESCE(
      $inputVatTaxCategoryId,
      input_vat_tax_category_id
    ),
    output_vat_tax_category_id = COALESCE(
      $outputVatTaxCategoryId,
      output_vat_tax_category_id
    ),
    property_output_vat_tax_category_id = COALESCE(
      $propertyOutputVatTaxCategoryId,
      property_output_vat_tax_category_id
    ),
    tax_business_id = COALESCE(
      $taxBusinessId,
      tax_business_id
    ),
    tax_expenses_tax_category_id = COALESCE(
      $taxExpensesTaxCategoryId,
      tax_expenses_tax_category_id
    ),
    deferred_tax_asset_tax_category_id = COALESCE(
      $deferredTaxAssetTaxCategoryId,
      deferred_tax_asset_tax_category_id
    ),
    deferred_tax_expenses_tax_category_id = COALESCE(
      $deferredTaxExpensesTaxCategoryId,
      deferred_tax_expenses_tax_category_id
    ),
    social_security_business_id = COALESCE(
      $socialSecurityBusinessId,
      social_security_business_id
    ),
    exchange_rate_tax_category_id = COALESCE(
      $exchangeRateTaxCategoryId,
      exchange_rate_tax_category_id
    ),
    income_exchange_rate_tax_category_id = COALESCE(
      $incomeExchangeRateTaxCategoryId,
      income_exchange_rate_tax_category_id
    ),
    exchange_rate_revaluation_tax_category_id = COALESCE(
      $exchangeRateRevaluationTaxCategoryId,
      exchange_rate_revaluation_tax_category_id
    ),
    fee_tax_category_id = COALESCE(
      $feeTaxCategoryId,
      fee_tax_category_id
    ),
    general_fee_tax_category_id = COALESCE(
      $generalFeeTaxCategoryId,
      general_fee_tax_category_id
    ),
    fine_tax_category_id = COALESCE(
      $fineTaxCategoryId,
      fine_tax_category_id
    ),
    untaxable_gifts_tax_category_id = COALESCE(
      $untaxableGiftsTaxCategoryId,
      untaxable_gifts_tax_category_id
    ),
    balance_cancellation_tax_category_id = COALESCE(
      $balanceCancellationTaxCategoryId,
      balance_cancellation_tax_category_id
    ),
    development_foreign_tax_category_id = COALESCE(
      $developmentForeignTaxCategoryId,
      development_foreign_tax_category_id
    ),
    development_local_tax_category_id = COALESCE(
      $developmentLocalTaxCategoryId,
      development_local_tax_category_id
    ),
    accumulated_depreciation_tax_category_id = COALESCE(
      $accumulatedDepreciationTaxCategoryId,
      accumulated_depreciation_tax_category_id
    ),
    rnd_depreciation_expenses_tax_category_id = COALESCE(
      $rndDepreciationExpensesTaxCategoryId,
      rnd_depreciation_expenses_tax_category_id
    ),
    gnm_depreciation_expenses_tax_category_id = COALESCE(
      $gnmDepreciationExpensesTaxCategoryId,
      gnm_depreciation_expenses_tax_category_id
    ),
    marketing_depreciation_expenses_tax_category_id = COALESCE(
      $marketingDepreciationExpensesTaxCategoryId,
      marketing_depreciation_expenses_tax_category_id
    ),
    depreciation_disposal_gain_tax_category_id = COALESCE(
      $depreciationDisposalGainTaxCategoryId,
      depreciation_disposal_gain_tax_category_id
    ),
    depreciation_disposal_loss_tax_category_id = COALESCE(
      $depreciationDisposalLossTaxCategoryId,
      depreciation_disposal_loss_tax_category_id
    ),
    depreciation_correction_tax_category_id = COALESCE(
      $depreciationCorrectionTaxCategoryId,
      depreciation_correction_tax_category_id
    ),
    bank_deposit_interest_income_tax_category_id = COALESCE(
      $bankDepositInterestIncomeTaxCategoryId,
      bank_deposit_interest_income_tax_category_id
    ),
    bank_deposit_withholding_tax_category_id = COALESCE(
      $bankDepositWithholdingTaxCategoryId,
      bank_deposit_withholding_tax_category_id
    ),
    business_trip_tax_category_id = COALESCE(
      $businessTripTaxCategoryId,
      business_trip_tax_category_id
    ),
    business_trip_tag_id = COALESCE(
      $businessTripTagId,
      business_trip_tag_id
    ),
    expenses_to_pay_tax_category_id = COALESCE(
      $expensesToPayTaxCategoryId,
      expenses_to_pay_tax_category_id
    ),
    expenses_in_advance_tax_category_id = COALESCE(
      $expensesInAdvanceTaxCategoryId,
      expenses_in_advance_tax_category_id
    ),
    income_to_collect_tax_category_id = COALESCE(
      $incomeToCollectTaxCategoryId,
      income_to_collect_tax_category_id
    ),
    income_in_advance_tax_category_id = COALESCE(
      $incomeInAdvanceTaxCategoryId,
      income_in_advance_tax_category_id
    ),
    zkufot_expenses_tax_category_id = COALESCE(
      $zkufotExpensesTaxCategoryId,
      zkufot_expenses_tax_category_id
    ),
    zkufot_income_tax_category_id = COALESCE(
      $zkufotIncomeTaxCategoryId,
      zkufot_income_tax_category_id
    ),
    social_security_expenses_tax_category_id = COALESCE(
      $socialSecurityExpensesTaxCategoryId,
      social_security_expenses_tax_category_id
    ),
    salary_expenses_tax_category_id = COALESCE(
      $salaryExpensesTaxCategoryId,
      salary_expenses_tax_category_id
    ),
    training_fund_expenses_tax_category_id = COALESCE(
      $trainingFundExpensesTaxCategoryId,
      training_fund_expenses_tax_category_id
    ),
    pension_fund_expenses_tax_category_id = COALESCE(
      $pensionFundExpensesTaxCategoryId,
      pension_fund_expenses_tax_category_id
    ),
    compensation_fund_expenses_tax_category_id = COALESCE(
      $compensationFundExpensesTaxCategoryId,
      compensation_fund_expenses_tax_category_id
    ),
    batched_employees_business_id = COALESCE(
      $batchedEmployeesBusinessId,
      batched_employees_business_id
    ),
    batched_funds_business_id = COALESCE(
      $batchedFundsBusinessId,
      batched_funds_business_id
    ),
    tax_deductions_business_id = COALESCE(
      $taxDeductionsBusinessId,
      tax_deductions_business_id
    ),
    recovery_reserve_expenses_tax_category_id = COALESCE(
      $recoveryReserveExpensesTaxCategoryId,
      recovery_reserve_expenses_tax_category_id
    ),
    recovery_reserve_tax_category_id = COALESCE(
      $recoveryReserveTaxCategoryId,
      recovery_reserve_tax_category_id
    ),
    vacation_reserve_expenses_tax_category_id = COALESCE(
      $vacationReserveExpensesTaxCategoryId,
      vacation_reserve_expenses_tax_category_id
    ),
    vacation_reserve_tax_category_id = COALESCE(
      $vacationReserveTaxCategoryId,
      vacation_reserve_tax_category_id
    ),
    vacation_reserve_divisor_five_day_week = COALESCE(
      $vacationReserveDivisorFiveDayWeek,
      vacation_reserve_divisor_five_day_week
    ),
    vacation_reserve_divisor_six_day_week = COALESCE(
      $vacationReserveDivisorSixDayWeek,
      vacation_reserve_divisor_six_day_week
    ),
    vacation_reserve_employer_cost_rate = COALESCE(
      $vacationReserveEmployerCostRate,
      vacation_reserve_employer_cost_rate
    ),
    vacation_reserve_include_employer_costs = COALESCE(
      $vacationReserveIncludeEmployerCosts,
      vacation_reserve_include_employer_costs
    ),
    poalim_business_id = COALESCE(
      $poalimBusinessId,
      poalim_business_id
    ),
    discount_business_id = COALESCE(
      $discountBusinessId,
      discount_business_id
    ),
    otsar_hahayal_business_id = COALESCE(
      $otsarHahayalBusinessId,
      otsar_hahayal_business_id
    ),
    isracard_business_id = COALESCE(
      $isracardBusinessId,
      isracard_business_id
    ),
    amex_business_id = COALESCE(
      $amexBusinessId,
      amex_business_id
    ),
    cal_business_id = COALESCE(
      $calBusinessId,
      cal_business_id
    ),
    otsar_hahayal_credit_card_business_id = COALESCE(
      $otsarHahayalCreditCardBusinessId,
      otsar_hahayal_credit_card_business_id
    ),
    etana_business_id = COALESCE(
      $etanaBusinessId,
      etana_business_id
    ),
    payoneer_business_id = COALESCE(
      $payoneerBusinessId,
      payoneer_business_id
    ),
    kraken_business_id = COALESCE(
      $krakenBusinessId,
      kraken_business_id
    ),
    etherscan_business_id = COALESCE(
      $etherscanBusinessId,
      etherscan_business_id
    ),
    swift_business_id = COALESCE(
      $swiftBusinessId,
      swift_business_id
    ),
    bank_deposit_business_id = COALESCE(
      $bankDepositBusinessId,
      bank_deposit_business_id
    ),
    dividend_withholding_tax_business_id = COALESCE(
      $dividendWithholdingTaxBusinessId,
      dividend_withholding_tax_business_id
    ),
    dividend_tax_category_id = COALESCE(
      $dividendTaxCategoryId,
      dividend_tax_category_id
    ),
    salary_excess_expenses_tax_category_id = COALESCE(
      $salaryExcessExpensesTaxCategoryId,
      salary_excess_expenses_tax_category_id
    ),
    donations_tax_category_id = COALESCE(
      $donationsTaxCategoryId,
      donations_tax_category_id
    ),
    retained_earnings_tax_category_id = COALESCE(
      $retainedEarningsTaxCategoryId,
      retained_earnings_tax_category_id
    ),
    ledger_lock = COALESCE(
      $ledgerLock,
      ledger_lock
    ),
    -- the foreign securities business and fees category are kept in securities_context, where
    -- updateAdminContext writes them instead
    initial_accounter_year = COALESCE(
      $initialAccounterYear,
      initial_accounter_year
    ),
    locality = COALESCE(
      $locality,
      locality
    )
  WHERE id = $ownerId
    AND default_tax_category_id IS NOT NULL
  RETURNING *;
`;

/** Locks the row, so concurrent patches of the jsonb document apply one after the other */
const getSecuritiesContextForUpdate = sql<IGetSecuritiesContextForUpdateQuery>`
  SELECT securities_context
  FROM accounter_schema.businesses_admin
  WHERE id = $ownerId!
    AND default_tax_category_id IS NOT NULL
  FOR UPDATE;
`;

/**
 * The whole stored row, locked: what a change of the settings is checked against and logged from,
 * so two changes of one business apply one after the other
 */
const getAdminContextForUpdate = sql<IGetAdminContextForUpdateQuery>`
  SELECT *
  FROM accounter_schema.businesses_admin
  WHERE id = $ownerId!
    AND default_tax_category_id IS NOT NULL
  FOR UPDATE;
`;

const getLedgerLockForUpdate = sql<IGetLedgerLockForUpdateQuery>`
  SELECT ledger_lock
  FROM accounter_schema.businesses_admin
  WHERE id = $ownerId!
    AND default_tax_category_id IS NOT NULL
  FOR UPDATE;
`;

/**
 * Read inside a ledger write's transaction. FOR SHARE lets ledger writes of one owner run side by
 * side, while a lock or reopen (FOR UPDATE on the same row) waits for them to finish, and a write
 * waits for a lock move that is under way and reads the date it left.
 */
const getLedgerLockForShare = sql<IGetLedgerLockForShareQuery>`
  SELECT ledger_lock
  FROM accounter_schema.businesses_admin
  WHERE id = $ownerId!
  FOR SHARE;
`;

const updateLedgerLock = sql<IUpdateLedgerLockQuery>`
  UPDATE accounter_schema.businesses_admin
  SET ledger_lock = $ledgerLock!
  WHERE id = $ownerId!
  RETURNING ledger_lock;
`;

/**
 * Replaces the whole jsonb document: the caller merges the change into the current value first
 * (see `updateSecuritiesContext`), so a patch never has to be expressed in SQL.
 */
const updateSecuritiesContext = sql<IUpdateSecuritiesContextQuery>`
  UPDATE accounter_schema.businesses_admin
  SET securities_context = $securitiesContext!
  WHERE id = $ownerId!
  RETURNING *;
`;

/**
 * The settings every admin context has. The CHECK `businesses_admin_admin_context_complete`
 * keeps them all set or all empty, and the queries above only return rows where they are set.
 */
const REQUIRED_ADMIN_CONTEXT_COLUMNS = [
  'default_tax_category_id',
  'vat_business_id',
  'input_vat_tax_category_id',
  'output_vat_tax_category_id',
  'tax_business_id',
  'tax_expenses_tax_category_id',
  'social_security_business_id',
  'exchange_rate_tax_category_id',
  'income_exchange_rate_tax_category_id',
  'exchange_rate_revaluation_tax_category_id',
  'fee_tax_category_id',
  'general_fee_tax_category_id',
  'fine_tax_category_id',
  'untaxable_gifts_tax_category_id',
  'balance_cancellation_tax_category_id',
  'development_foreign_tax_category_id',
  'development_local_tax_category_id',
  'expenses_to_pay_tax_category_id',
  'expenses_in_advance_tax_category_id',
  'income_to_collect_tax_category_id',
  'salary_excess_expenses_tax_category_id',
  'locality',
] as const satisfies ReadonlyArray<keyof IGetAdminContextsResult>;

type RequiredAdminContextColumn = (typeof REQUIRED_ADMIN_CONTEXT_COLUMNS)[number];

type AdminContextRow = Omit<IGetAdminContextsResult, RequiredAdminContextColumn> & {
  [K in RequiredAdminContextColumn]: NonNullable<IGetAdminContextsResult[K]>;
};

function toAdminContextRow(row: IGetAdminContextsResult): AdminContextRow {
  const missing = REQUIRED_ADMIN_CONTEXT_COLUMNS.filter(column => row[column] == null);
  if (missing.length > 0) {
    throw new GraphQLError(
      `Admin context of business ${row.id} is incomplete, missing: ${missing.join(', ')}`,
    );
  }
  return row as AdminContextRow;
}

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class AdminContextProvider {
  private authContext: AuthContext | null = null;
  private authContextInitialized = false;
  private cachedContext: AdminContext | null = null;
  private cachedContextInitializing: Promise<AdminContext | null> | null = null;

  constructor(
    private authContextProvider: AuthContextProvider,
    private db: TenantAwareDBClient,
    private auditLogsProvider: AuditLogsProvider,
    private ledgerRecordsLockProvider: LedgerRecordsLockProvider,
    private ledgerYearEndBalancesProvider: LedgerYearEndBalancesProvider,
  ) {}

  public normalizeContext(row: IGetAdminContextsResult): AdminContext {
    const rawContext = toAdminContextRow(row);
    // The foreign-securities business and fees category come from `securities_context` alone: the
    // `foreign_securities_*` columns it superseded are deprecated and no longer read.
    const securities = parseStoredSecuritiesContext(rawContext.securities_context);
    const dividendPaymentBusinessIds = [...DIVIDEND_PAYMENT_BUSINESS_IDS];
    const bankAccountIds = [
      rawContext.poalim_business_id,
      rawContext.discount_business_id,
      rawContext.otsar_hahayal_business_id,
    ].filter(Boolean) as string[];
    const creditCardIds = [
      rawContext.isracard_business_id,
      rawContext.amex_business_id,
      rawContext.cal_business_id,
      rawContext.otsar_hahayal_credit_card_business_id,
    ].filter(Boolean) as string[];
    const salaryBatchedBusinessIds = [
      rawContext.batched_employees_business_id,
      rawContext.batched_funds_business_id,
    ].filter(Boolean) as string[];
    const vatReportExcludedBusinessNames = [
      rawContext.vat_business_id,
      rawContext.tax_business_id,
      rawContext.social_security_business_id,
    ];
    return {
      defaultLocalCurrency: formatCurrency(rawContext.default_local_currency),
      defaultCryptoConversionFiatCurrency: formatCurrency(
        rawContext.default_fiat_currency_for_crypto_conversions,
      ),
      ownerId: rawContext.id,
      defaultTaxCategoryId: rawContext.default_tax_category_id,
      locality: rawContext.locality,
      ledgerLock: rawContext.ledger_lock ?? undefined,
      dateEstablished: rawContext.registration_date ?? undefined,
      initialAccounterYear: rawContext.initial_accounter_year ?? undefined,

      authorities: {
        vatBusinessId: rawContext.vat_business_id,
        inputVatTaxCategoryId: rawContext.input_vat_tax_category_id,
        outputVatTaxCategoryId: rawContext.output_vat_tax_category_id,
        propertyOutputVatTaxCategoryId: rawContext.property_output_vat_tax_category_id,
        taxBusinessId: rawContext.tax_business_id,
        taxExpensesTaxCategoryId: rawContext.tax_expenses_tax_category_id,
        deferredTaxAssetTaxCategoryId: rawContext.deferred_tax_asset_tax_category_id,
        deferredTaxExpensesTaxCategoryId: rawContext.deferred_tax_expenses_tax_category_id,
        socialSecurityBusinessId: rawContext.social_security_business_id,
        vatReportExcludedBusinessNames,
      },
      depreciation: {
        accumulatedDepreciationTaxCategoryId: rawContext.accumulated_depreciation_tax_category_id,
        rndDepreciationExpensesTaxCategoryId: rawContext.rnd_depreciation_expenses_tax_category_id,
        gnmDepreciationExpensesTaxCategoryId: rawContext.gnm_depreciation_expenses_tax_category_id,
        marketingDepreciationExpensesTaxCategoryId:
          rawContext.marketing_depreciation_expenses_tax_category_id,
        disposalGainTaxCategoryId: rawContext.depreciation_disposal_gain_tax_category_id,
        disposalLossTaxCategoryId: rawContext.depreciation_disposal_loss_tax_category_id,
        correctionTaxCategoryId: rawContext.depreciation_correction_tax_category_id,
      },
      bankDeposits: {
        bankDepositBusinessId: rawContext.bank_deposit_business_id,
        bankDepositInterestIncomeTaxCategoryId:
          rawContext.bank_deposit_interest_income_tax_category_id,
        bankDepositWithholdingTaxCategoryId: rawContext.bank_deposit_withholding_tax_category_id,
      },
      foreignSecurities: {
        foreignSecuritiesBusinessId: securities.foreignSecuritiesBusinessId,
        foreignSecuritiesFeesCategoryId: securities.taxCategories.FOREIGN_SECURITIES_FEES ?? null,
        sortCode: securities.sortCode,
        taxCategories: securities.taxCategories,
      },
      dividends: {
        dividendWithholdingTaxBusinessId: rawContext.dividend_withholding_tax_business_id,
        dividendTaxCategoryId: rawContext.dividend_tax_category_id,
        dividendPaymentBusinessIds,
        dividendBusinessIds: [
          ...(rawContext.dividend_withholding_tax_business_id
            ? [rawContext.dividend_withholding_tax_business_id]
            : []),
          ...dividendPaymentBusinessIds,
        ],
      },
      businessTrips: {
        businessTripTaxCategoryId: rawContext.business_trip_tax_category_id,
        businessTripTagId: rawContext.business_trip_tag_id,
      },
      financialAccounts: {
        poalimBusinessId: rawContext.poalim_business_id,
        discountBusinessId: rawContext.discount_business_id,
        otsarHahayalBusinessId: rawContext.otsar_hahayal_business_id,
        swiftBusinessId: rawContext.swift_business_id,
        isracardBusinessId: rawContext.isracard_business_id,
        amexBusinessId: rawContext.amex_business_id,
        calBusinessId: rawContext.cal_business_id,
        otsarHahayalCreditCardBusinessId: rawContext.otsar_hahayal_credit_card_business_id,
        etanaBusinessId: rawContext.etana_business_id,
        payoneerBusinessId: rawContext.payoneer_business_id,
        krakenBusinessId: rawContext.kraken_business_id,
        etherScanBusinessId: rawContext.etherscan_business_id,
        foreignSecuritiesBusinessId: securities.foreignSecuritiesBusinessId,
        bankAccountIds,
        creditCardIds,
        internalWalletsIds: [
          ...bankAccountIds,
          ...creditCardIds,
          rawContext.etana_business_id,
          rawContext.payoneer_business_id,
          rawContext.kraken_business_id,
          rawContext.etherscan_business_id,
          securities.foreignSecuritiesBusinessId,
        ].filter(Boolean) as string[],
      },
      salaries: {
        zkufotExpensesTaxCategoryId: rawContext.zkufot_expenses_tax_category_id,
        zkufotIncomeTaxCategoryId: rawContext.zkufot_income_tax_category_id,
        socialSecurityExpensesTaxCategoryId: rawContext.social_security_expenses_tax_category_id,
        salaryExpensesTaxCategoryId: rawContext.salary_expenses_tax_category_id,
        trainingFundExpensesTaxCategoryId: rawContext.training_fund_expenses_tax_category_id,
        compensationFundExpensesTaxCategoryId:
          rawContext.compensation_fund_expenses_tax_category_id,
        pensionExpensesTaxCategoryId: rawContext.pension_fund_expenses_tax_category_id,
        batchedEmployeesBusinessId: rawContext.batched_employees_business_id,
        batchedFundsBusinessId: rawContext.batched_funds_business_id,
        salaryBatchedBusinessIds,
        taxDeductionsBusinessId: rawContext.tax_deductions_business_id,
        recoveryReserveExpensesTaxCategoryId: rawContext.recovery_reserve_expenses_tax_category_id,
        recoveryReserveTaxCategoryId: rawContext.recovery_reserve_tax_category_id,
        vacationReserveExpensesTaxCategoryId: rawContext.vacation_reserve_expenses_tax_category_id,
        vacationReserveTaxCategoryId: rawContext.vacation_reserve_tax_category_id,
        vacationReserveDivisorFiveDayWeek: optionalNumber(
          rawContext.vacation_reserve_divisor_five_day_week,
        ),
        vacationReserveDivisorSixDayWeek: optionalNumber(
          rawContext.vacation_reserve_divisor_six_day_week,
        ),
        vacationReserveEmployerCostRate: optionalNumber(
          rawContext.vacation_reserve_employer_cost_rate,
        ),
        vacationReserveIncludeEmployerCosts: rawContext.vacation_reserve_include_employer_costs,
      },
      crossYear: {
        expensesToPayTaxCategoryId: rawContext.expenses_to_pay_tax_category_id,
        expensesInAdvanceTaxCategoryId: rawContext.expenses_in_advance_tax_category_id,
        incomeToCollectTaxCategoryId: rawContext.income_to_collect_tax_category_id,
        incomeInAdvanceTaxCategoryId:
          rawContext.income_in_advance_tax_category_id ?? rawContext.default_tax_category_id,
      },
      general: {
        taxCategories: {
          exchangeRateTaxCategoryId: rawContext.exchange_rate_tax_category_id,
          incomeExchangeRateTaxCategoryId: rawContext.income_exchange_rate_tax_category_id,
          exchangeRevaluationTaxCategoryId: rawContext.exchange_rate_revaluation_tax_category_id,
          feeTaxCategoryId: rawContext.fee_tax_category_id,
          generalFeeTaxCategoryId: rawContext.general_fee_tax_category_id,
          fineTaxCategoryId: rawContext.fine_tax_category_id,
          untaxableGiftsTaxCategoryId: rawContext.untaxable_gifts_tax_category_id,
          balanceCancellationTaxCategoryId: rawContext.balance_cancellation_tax_category_id,
          developmentForeignTaxCategoryId: rawContext.development_foreign_tax_category_id,
          developmentLocalTaxCategoryId: rawContext.development_local_tax_category_id,
          salaryExcessExpensesTaxCategoryId: rawContext.salary_excess_expenses_tax_category_id,
          donationsTaxCategoryId: rawContext.donations_tax_category_id ?? null,
          retainedEarningsTaxCategoryId: rawContext.retained_earnings_tax_category_id ?? null,
        },
      },
    };
  }

  /**
   * Every per-security business is an internal wallet too.
   *
   * A securities trade's counterparty is the security it traded rather than the general
   * foreign-securities business, and `internalWalletsIds` is what decides that a securities
   * movement is internal — it drives the ledger's counterparty override, fee classification,
   * and the balance report's internal-transfer filter. Leaving the securities out would change
   * all three the moment a transaction points at one.
   *
   * `normalizeContext` stays synchronous and pure; the enrichment happens on the async paths
   * that read from the DB anyway.
   */
  private async securityBusinessIdsByOwner(ownerIds: string[]): Promise<Map<string, string[]>> {
    const securityBusinesses = await getSecurityBusinessIds.run({ ownerIds }, this.db);

    const byOwner = new Map<string, string[]>();
    for (const securityBusiness of securityBusinesses) {
      const ids = byOwner.get(securityBusiness.owner_id);
      if (ids) {
        ids.push(securityBusiness.id);
      } else {
        byOwner.set(securityBusiness.owner_id, [securityBusiness.id]);
      }
    }
    return byOwner;
  }

  private withSecurityBusinesses(context: AdminContext, securityBusinessIds: string[]) {
    if (securityBusinessIds.length === 0) {
      return context;
    }

    return {
      ...context,
      financialAccounts: {
        ...context.financialAccounts,
        // De-duped: the general foreign-securities business is already in the list, and
        // nothing rules out a future source putting a security there too.
        internalWalletsIds: [
          ...new Set([...context.financialAccounts.internalWalletsIds, ...securityBusinessIds]),
        ],
      },
    };
  }

  private async withOwnSecurityBusinesses(
    context: AdminContext,
    ownerId: string,
  ): Promise<AdminContext> {
    const byOwner = await this.securityBusinessIdsByOwner([ownerId]);
    return this.withSecurityBusinesses(context, byOwner.get(ownerId) ?? []);
  }

  public async getAdminContext(): Promise<AdminContext | null> {
    if (this.cachedContext) {
      return this.cachedContext;
    }

    const ownerId = await this.resolveOwnerIdForRequest();

    const [row] = await getAdminContextWithSecurityBusinesses.run({ ownerId }, this.db);
    const context = row
      ? this.withSecurityBusinesses(
          this.normalizeContext(row),
          (row.own_security_business_ids ?? []).filter((id): id is string => !!id),
        )
      : null;
    this.cachedContext = context;
    return context;
  }

  public async getVerifiedAdminContext() {
    if (this.cachedContext) {
      return this.cachedContext;
    }

    this.cachedContextInitializing ??= this.getAdminContext();

    const context = await this.cachedContextInitializing;
    if (!context) {
      throw new GraphQLError('Admin context not found for the authenticated user.', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return context;
  }

  public async updateAdminContext({
    foreignSecuritiesBusinessId,
    foreignSecuritiesFeesCategoryId,
    ...params
  }: IUpdateAdminContextParams & {
    /** @deprecated stored in `securities_context`; use `updateSecuritiesContext` */
    foreignSecuritiesBusinessId?: string | null;
    /** @deprecated stored in `securities_context`; use `updateSecuritiesContext` */
    foreignSecuritiesFeesCategoryId?: string | null;
  }): Promise<AdminContext | null> {
    const ownerId = await this.resolveOwnerIdForRequest();

    // The deprecated foreign-securities inputs are stored in `securities_context`, not in the
    // `foreign_securities_*` columns they used to write.
    if (foreignSecuritiesBusinessId || foreignSecuritiesFeesCategoryId) {
      await this.updateSecuritiesContext({
        ...(foreignSecuritiesBusinessId ? { foreignSecuritiesBusinessId } : {}),
        ...(foreignSecuritiesFeesCategoryId
          ? {
              taxCategories: [
                { key: 'FOREIGN_SECURITIES_FEES', taxCategoryId: foreignSecuritiesFeesCategoryId },
              ],
            }
          : {}),
      });
    }

    this.cachedContext = null;

    const updatedContexts = await updateAdminContext.run({ ...params, ownerId }, this.db);
    if (updatedContexts.length >= 1) {
      const normalizedContext = await this.withOwnSecurityBusinesses(
        this.normalizeContext(updatedContexts[0]),
        ownerId,
      );
      this.cachedContext = normalizedContext;
      return normalizedContext;
    }
    return null;
  }

  /**
   * Moves the ledger lock date and writes its audit entry (who, from, to, reason) in one
   * transaction. The current lock is re-read with `FOR UPDATE`, so concurrent lock/unlock calls
   * are checked against the stored value rather than the request cache.
   * - `LOCK` moves the lock forward only; locking to the current date is a no-op.
   * - `LOCK` also flags the owner's records dated on or before `date` as locked, and freezes the
   *   balances of each 31 December it moves past (`LedgerYearEndBalancesProvider`): the figures
   *   step 3 of the next annual audit checks the opening balances against.
   * - `LOCK` with `expectedFrom` is refused when the stored date is another one: the caller checked
   *   the charges against that date before opening this transaction (`checkLedgerLockReadiness`).
   * - `UNLOCK` moves the date back to an earlier date and requires a reason. Flagged records stay
   *   locked: reopening allows new entries (adjustments), not changes to reported records.
   * Returns whether the lock moved.
   */
  public async moveLedgerLock({
    action,
    date,
    reason,
    userId,
    expectedFrom,
    override,
  }: {
    action: 'LOCK' | 'UNLOCK';
    date: TimelessDateString;
    reason?: string | null;
    userId?: string | null;
    /**
     * The lock date the caller's checks were made against. When given and the stored date differs
     * (another request moved the lock meanwhile), the move is refused.
     */
    expectedFrom?: TimelessDateString | null;
    /** A lock made although charges were not ready for it: kept in the audit entry as it is. */
    override?: {
      reason: string;
      blockersCount: number;
      blockers: { chargeId: string; reason: string }[];
    };
  }): Promise<boolean> {
    const trimmedReason = reason?.trim();
    if (action === 'UNLOCK' && !trimmedReason) {
      throw new GraphQLError('A reason is required to reopen the ledger');
    }

    const ownerId = await this.resolveOwnerIdForRequest();

    const moved = await this.db.transaction(async client => {
      const [current] = await getLedgerLockForUpdate.run({ ownerId }, client);
      if (!current) {
        throw new GraphQLError('Admin context not found for the authenticated user.', {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      const from = current.ledger_lock ?? null;
      if (expectedFrom !== undefined && from !== expectedFrom) {
        throw new GraphQLError(
          'The ledger lock date changed while the charges were being checked. Nothing was locked: try again.',
        );
      }

      if (action === 'LOCK') {
        if (from && date < from) {
          throw new GraphQLError(
            `Ledger is already locked until ${from}. Use unlockLedger to reopen it.`,
          );
        }
        if (from === date) {
          return false;
        }
      } else {
        if (!from) {
          throw new GraphQLError('Ledger is not locked');
        }
        if (date >= from) {
          throw new GraphQLError(
            `Reopen date must be before the current lock date (${from}). Use lockLedgerRecords to move the lock forward.`,
          );
        }
      }

      await updateLedgerLock.run({ ownerId, ledgerLock: date }, client);
      if (action === 'LOCK') {
        // per-record lock: reported records stay locked even if the date is moved back later
        await this.ledgerRecordsLockProvider.lockRecordsUpTo({ ownerId, date }, client);
        // the year ends the lock now covers: their balances are what next year opens with
        for (const year of yearEndsLockedBetween(from, date)) {
          await this.ledgerYearEndBalancesProvider.freezeYearEnd(
            { ownerId, year, ledgerLock: date },
            client,
          );
        }
      }
      await this.auditLogsProvider.log(
        {
          ownerId,
          userId: userId ?? undefined,
          action: action === 'LOCK' ? 'LEDGER_LOCKED' : 'LEDGER_UNLOCKED',
          entity: 'LedgerLock',
          entityId: ownerId,
          details: {
            from,
            to: date,
            ...(trimmedReason ? { reason: trimmedReason } : {}),
            ...(override ? { override } : {}),
          },
        },
        client,
      );
      return true;
    });

    if (moved) {
      this.cachedContext = null;
      this.cachedContextInitializing = null;
      this.adminContextByOwnerIdLoader.clear(ownerId);
    }
    return moved;
  }

  /**
   * The owner's ledger lock date, read inside the caller's transaction with the admin-context row
   * locked until that transaction ends. `moveLedgerLock` takes the same row lock, so the lock
   * cannot move between a check made on this date and a write that follows it on `client`.
   *
   * A scope that needs both this lock and `getLedgerLockForWrite` (any ledger write) takes this one
   * first: two transactions that each hold the share lock and then ask for this one deadlock.
   */
  public async getLedgerLockForUpdate(
    client: Parameters<typeof getLedgerLockForUpdate.run>[1],
  ): Promise<TimelessDateString | null> {
    const ownerId = await this.resolveOwnerIdForRequest();
    const [current] = await getLedgerLockForUpdate.run({ ownerId }, client);
    if (!current) {
      throw new GraphQLError('Admin context not found for the authenticated user.', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return current.ledger_lock ?? null;
  }

  /**
   * The stored admin-context row of the request's owner, read inside the caller's transaction with
   * the row locked until that transaction ends: the settings as they are stored, not as the
   * request cached them. It is the row `getLedgerLockForUpdate` locks, so the same ordering rule
   * holds: take it before any ledger write lock.
   */
  public async getStoredRowForUpdate(
    client: Parameters<typeof getAdminContextForUpdate.run>[1],
  ): Promise<IGetAdminContextsResult> {
    const ownerId = await this.resolveOwnerIdForRequest();
    const [row] = await getAdminContextForUpdate.run({ ownerId }, client);
    if (!row) {
      throw new GraphQLError('Admin context not found for the authenticated user.', {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    return row;
  }

  /**
   * The stored ledger lock date of an owner (the request's own by default), for a write to the
   * ledger: read inside the caller's transaction, not from the request's cache, with the
   * admin-context row share-locked until that transaction ends. `moveLedgerLock` locks the same row
   * for update, so the two take turns: either the write commits first and the lock then marks what
   * it wrote, or the lock commits first and the write reads the new date and refuses.
   *
   * Call it first in the transaction, before any charge or ledger row is locked: `moveLedgerLock`,
   * the merges and the classification guards all lock this row first, and a writer that took it
   * last could deadlock with them. Ledger writes of one owner do not wait for each other.
   *
   * Undefined when the owner has no admin-context row the request can see.
   */
  public async getLedgerLockForWrite(
    client: Parameters<typeof getLedgerLockForShare.run>[1],
    ownerId?: string | null,
  ): Promise<TimelessDateString | null | undefined> {
    const [current] = await getLedgerLockForShare.run(
      { ownerId: ownerId || (await this.resolveOwnerIdForRequest()) },
      client,
    );
    return current ? (current.ledger_lock ?? null) : undefined;
  }

  /**
   * Applies a change to the tenant's securities context. Read, merged and written back whole, from
   * the stored row rather than the request cache, and with the row locked for the duration: two
   * requests patching different keys at once must not overwrite each other.
   */
  public async updateSecuritiesContext(patch: SecuritiesContextPatch): Promise<AdminContext> {
    const ownerId = await this.resolveOwnerIdForRequest();

    this.cachedContext = null;
    this.cachedContextInitializing = null;
    this.adminContextByOwnerIdLoader.clear(ownerId);

    const updated = await this.db.transaction(async client => {
      const [current] = await getSecuritiesContextForUpdate.run({ ownerId }, client);
      if (!current) {
        throw new GraphQLError('Admin context not found for the authenticated user.', {
          extensions: { code: 'FORBIDDEN' },
        });
      }

      const securitiesContext = mergeSecuritiesContext(
        parseStoredSecuritiesContext(current.securities_context),
        patch,
      );

      const [row] = await updateSecuritiesContext.run(
        { ownerId, securitiesContext: serializeSecuritiesContext(securitiesContext) },
        client,
      );
      return row;
    });
    if (!updated) {
      throw new GraphQLError('Error updating securities context');
    }

    const normalizedContext = await this.withOwnSecurityBusinesses(
      this.normalizeContext(updated),
      ownerId,
    );
    this.cachedContext = normalizedContext;
    return normalizedContext;
  }

  private async batchAdminContextsByOwnerIds(ownerIds: readonly string[]) {
    const uniqueOwnerIds = Array.from(new Set(ownerIds));
    // Both reads are batched over the whole key set: a per-owner enrichment here would be an
    // N+1 behind a DataLoader, on a path resolvers hit with many owners at once.
    const [contexts, securityBusinessIdsByOwner] = await Promise.all([
      getAdminContexts.run({ ownerIds: uniqueOwnerIds }, this.db),
      this.securityBusinessIdsByOwner(uniqueOwnerIds),
    ]);
    const contextsByOwnerId = new Map(contexts.map(c => [c.id, c]));
    return ownerIds.map(id => {
      const context = contextsByOwnerId.get(id);
      return context
        ? this.withSecurityBusinesses(
            this.normalizeContext(context),
            securityBusinessIdsByOwner.get(id) ?? [],
          )
        : null;
    });
  }

  public adminContextByOwnerIdLoader = new DataLoader((ownerIds: readonly string[]) =>
    this.batchAdminContextsByOwnerIds(ownerIds),
  );

  public clearCache() {
    this.cachedContext = null;
  }

  /**
   * Resolve the owner business for this request.
   * - Single-business read scope selects that business.
   * - Multi-business scope prefers the primary tenant business only when it is
   *   part of the scope; otherwise the first scoped business is used.
   * - No scope falls back to the primary tenant business.
   */
  private async resolveOwnerIdForRequest(): Promise<string> {
    await this.ensureAuthContext();

    if (!this.authContext) {
      throw new GraphQLError(
        'Auth context not available. AdminContextProvider requires active authentication.',
        { extensions: { code: 'UNAUTHENTICATED' } },
      );
    }

    const ownerId = resolveWriteTargetBusinessId(
      this.authContext.tenant.businessId,
      this.authContext.activeReadScope,
    );

    if (!ownerId) {
      throw new Error('AdminContextProvider: ownerId not found in context (currentUser)');
    }

    return ownerId;
  }

  /**
   * Lazy initialization of auth context on first use.
   * This ensures the async provider is called only when needed.
   */
  private async ensureAuthContext(): Promise<void> {
    if (this.authContextInitialized) {
      return;
    }

    this.authContext = await this.authContextProvider.getAuthContext();
    this.authContextInitialized = true;
  }
}
