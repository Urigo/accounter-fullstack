import type { SecuritiesTaxCategoryKey } from '../../__generated__/types.js';
import { Currency } from '../../shared/enums.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type { SecuritiesTaxCategoryIds } from './helpers/securities-context.helper.js';

export type * from './__generated__/types.js';
export type * from './__generated__/admin-context.types.js';

export type AdminContext = {
  defaultLocalCurrency: Currency;
  defaultCryptoConversionFiatCurrency: Currency;
  ownerId: string;
  defaultTaxCategoryId: string;
  locality: string;
  ledgerLock?: TimelessDateString;
  dateEstablished?: TimelessDateString;
  initialAccounterYear?: number;
  authorities: {
    vatBusinessId: string;
    inputVatTaxCategoryId: string;
    outputVatTaxCategoryId: string;
    propertyOutputVatTaxCategoryId: string | null;
    taxBusinessId: string;
    taxExpensesTaxCategoryId: string;
    /**
     * The businesses and tax categories that together make up the corporate tax payable, when set.
     * Null: every account on the tax authority's sort code (see `resolveTaxPayableAccounts`).
     */
    taxPayableAccountIds: string[] | null;
    /** deferred taxes receivable: the balance sheet side of the deferred tax asset of a tax loss */
    deferredTaxAssetTaxCategoryId: string | null;
    /** deferred tax expenses: the profit and loss side, on the sort code of the tax expenses */
    deferredTaxExpensesTaxCategoryId: string | null;
    socialSecurityBusinessId: string;
    vatReportExcludedBusinessNames: string[];
  };
  general: {
    taxCategories: {
      exchangeRateTaxCategoryId: string;
      incomeExchangeRateTaxCategoryId: string;
      exchangeRevaluationTaxCategoryId: string;
      feeTaxCategoryId: string;
      generalFeeTaxCategoryId: string;
      fineTaxCategoryId: string;
      untaxableGiftsTaxCategoryId: string;
      balanceCancellationTaxCategoryId: string;
      developmentForeignTaxCategoryId: string;
      developmentLocalTaxCategoryId: string;
      salaryExcessExpensesTaxCategoryId: string;
      /** Donations (SHAAM 6111 tax-adjustment line 183); not deductible as an expense */
      donationsTaxCategoryId: string | null;
      /**
       * Retained earnings (יתרת עודפים), a balance sheet account in equity: reports that open profit
       * and loss accounts at zero put the result of the earlier years on it
       */
      retainedEarningsTaxCategoryId: string | null;
    };
  };
  crossYear: {
    expensesToPayTaxCategoryId: string;
    expensesInAdvanceTaxCategoryId: string;
    incomeToCollectTaxCategoryId: string;
    incomeInAdvanceTaxCategoryId: string;
  };
  financialAccounts: {
    poalimBusinessId: string | null;
    discountBusinessId: string | null;
    otsarHahayalBusinessId: string | null;
    swiftBusinessId: string | null;
    isracardBusinessId: string | null;
    amexBusinessId: string | null;
    calBusinessId: string | null;
    otsarHahayalCreditCardBusinessId: string | null;
    etanaBusinessId: string | null;
    payoneerBusinessId: string | null;
    krakenBusinessId: string | null;
    etherScanBusinessId: string | null;
    foreignSecuritiesBusinessId: string | null;
    bankAccountIds: string[];
    creditCardIds: string[];
    internalWalletsIds: string[];
  };
  bankDeposits: {
    bankDepositBusinessId: string | null;
    bankDepositInterestIncomeTaxCategoryId: string | null;
    /** Withholding tax receivable (ניכוי במקור) for tax the bank withholds on deposit interest */
    bankDepositWithholdingTaxCategoryId: string | null;
  };

  foreignSecurities: {
    /** From `securities_context` (the `foreign_securities_business_id` column is deprecated) */
    foreignSecuritiesBusinessId: string | null;
    /**
     * `taxCategories.FOREIGN_SECURITIES_FEES` of `securities_context` (the
     * `foreign_securities_fees_category_id` column is deprecated)
     */
    foreignSecuritiesFeesCategoryId: string | null;
    /** From `securities_context`: the sort code new securities tax categories are created under */
    sortCode: number | null;
    /** From `securities_context`: the tax categories securities income, tax and gains go to */
    taxCategories: SecuritiesTaxCategoryIds;
  };
  salaries: {
    zkufotExpensesTaxCategoryId: string | null;
    zkufotIncomeTaxCategoryId: string | null;
    socialSecurityExpensesTaxCategoryId: string | null;
    salaryExpensesTaxCategoryId: string | null;
    trainingFundExpensesTaxCategoryId: string | null;
    compensationFundExpensesTaxCategoryId: string | null;
    pensionExpensesTaxCategoryId: string | null;
    batchedEmployeesBusinessId: string | null;
    batchedFundsBusinessId: string | null;
    salaryBatchedBusinessIds: string[];
    taxDeductionsBusinessId: string | null;
    recoveryReserveExpensesTaxCategoryId: string | null;
    recoveryReserveTaxCategoryId: string | null;
    vacationReserveExpensesTaxCategoryId: string | null;
    vacationReserveTaxCategoryId: string | null;
    /** Working days in a month for the reserve's daily wage, 5-day week; null: 21.67. */
    vacationReserveDivisorFiveDayWeek: number | null;
    /** Working days in a month for the reserve's daily wage, 6-day week; null: 25. */
    vacationReserveDivisorSixDayWeek: number | null;
    /** Flat employer cost rate on the reserve, in percent; null or 0: derived per employee. */
    vacationReserveEmployerCostRate: number | null;
    /** Add employer costs to the reserve; false: vacation pay only. */
    vacationReserveIncludeEmployerCosts: boolean;
  };
  businessTrips: {
    businessTripTaxCategoryId: string | null;
    businessTripTagId: string | null;
  };
  dividends: {
    dividendWithholdingTaxBusinessId: string | null;
    dividendTaxCategoryId: string | null;
    dividendPaymentBusinessIds: string[];
    dividendBusinessIds: string[];
  };
  depreciation: {
    accumulatedDepreciationTaxCategoryId: string | null;
    rndDepreciationExpensesTaxCategoryId: string | null;
    gnmDepreciationExpensesTaxCategoryId: string | null;
    marketingDepreciationExpensesTaxCategoryId: string | null;
    /** Gain on disposal of fixed assets (map to sort code 991 / IRS code 5210) */
    disposalGainTaxCategoryId: string | null;
    /** Loss on disposal of fixed assets (IRS code 5310) */
    disposalLossTaxCategoryId: string | null;
    /**
     * Depreciation correction: ordinary income from cost refunds (the recapture, or the excess of a
     * refund over book value). Sort and IRS codes to be confirmed with the accountant.
     */
    correctionTaxCategoryId: string | null;
  };
};

/** `SecuritiesContext` GraphQL parent: the tenant's securities ledger configuration */
export type SecuritiesContextProto = {
  ownerId: string;
  foreignSecuritiesBusinessId: string | null;
  sortCode: number | null;
  taxCategories: SecuritiesTaxCategoryIds;
};

/** `SecuritiesTaxCategoryAssignment` GraphQL parent */
export type SecuritiesTaxCategoryAssignmentProto = {
  ownerId: string;
  key: SecuritiesTaxCategoryKey;
  taxCategoryId: string | null;
};
