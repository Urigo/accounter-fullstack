import type { GraphQLResolveInfo } from 'graphql';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../../admin-context/types.js';
import { getChargeTaxCategoryId } from '../../../charges/helpers/common.helper.js';
import {
  FINANCIAL_CHARGE_KINDS,
  financialChargePeriodOfDescription,
  financialChargeTaxCategories,
} from '../../../charges/helpers/financial-charge-lookup.helper.js';
import type { IGetChargesByIdsResult } from '../../../charges/types.js';
import { ledgerErrorTextForUser } from '../../helpers/ledger-error-text.helper.js';
import { isLedgerDateLocked } from '../../helpers/ledger-lock-date.helper.js';
import { assertYearEndInputs } from '../../helpers/year-end-inputs.helper.js';
import type { LedgerGenerator } from '../../types.js';
import { generateLedgerRecordsForBalance } from './financial-ledger-generation/balance-ledger-generation.resolver.js';
import { generateLedgerRecordsForBankDepositsRevaluation } from './financial-ledger-generation/bank-deposits-revaluation-ledger-generation.resolver.js';
import { generateLedgerRecordsForDepreciationExpenses } from './financial-ledger-generation/depreciation-expenses-ledger-generation.resolver.js';
import { generateLedgerRecordsForRecoveryReserveExpenses } from './financial-ledger-generation/recovery-reserve-ledger-generation.resolver.js';
import { generateLedgerRecordsForExchangeRevaluation } from './financial-ledger-generation/revaluation-ledger-generation.resolver.js';
import { generateLedgerRecordsForSecuritiesFairValue } from './financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js';
import { generateLedgerRecordsForTaxExpenses } from './financial-ledger-generation/tax-expenses-ledger-generation.resolver.js';
import { generateLedgerRecordsForVacationReserveExpenses } from './financial-ledger-generation/vacation-reserve-ledger-generation.resolver.js';

/**
 * Why a year-end entry's ledger is not to be stored: an input it needs is missing. Null when none
 * is, and for a charge that is no year-end entry or names no period (its generator says so).
 *
 * Null too for a period the ledger lock covers: its records stay as they were reported, what a
 * generation changes is posted after the lock, and the data may no longer be enterable.
 */
async function yearEndInputsRefusal(
  charge: IGetChargesByIdsResult,
  taxCategoryId: string,
  adminContext: AdminContext,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<string | null> {
  const taxCategories = financialChargeTaxCategories(adminContext);
  const kind = FINANCIAL_CHARGE_KINDS.find(value => taxCategories[value] === taxCategoryId);
  const period = kind && financialChargePeriodOfDescription(kind, charge.user_description);
  if (!kind || !period || isLedgerDateLocked(adminContext.ledgerLock, period)) {
    return null;
  }
  try {
    await assertYearEndInputs({ ownerId: charge.owner_id, kind, period }, context, info);
    return null;
  } catch (error) {
    return ledgerErrorTextForUser(error, { chargeId: charge.id });
  }
}

export const REVALUATION_LEDGER_DESCRIPTION = 'Revaluation of account';

export const generateLedgerRecordsForFinancialCharge: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists, storedByCaller, yearEndInputsChecked },
  context,
  info,
) => {
  const { injector } = context;

  const adminContext = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const {
    defaultTaxCategoryId,
    authorities: { taxExpensesTaxCategoryId },
    bankDeposits: { bankDepositInterestIncomeTaxCategoryId },
    depreciation: { accumulatedDepreciationTaxCategoryId },
    foreignSecurities: { taxCategories: securitiesTaxCategories },
    general: {
      taxCategories: { exchangeRevaluationTaxCategoryId },
    },
    salaries: { recoveryReserveTaxCategoryId, vacationReserveTaxCategoryId },
  } = adminContext;

  try {
    const taxCategoryId = await getChargeTaxCategoryId(charge.id, injector);
    if (!taxCategoryId) {
      return {
        __typename: 'CommonError',
        message: `Financial charge must include tax category`,
      };
    }

    // A ledger that is going to be stored needs its inputs; one that is only compared with the
    // stored records does not, so an entry booked before keeps its status
    if ((insertLedgerRecordsIfNotExists || storedByCaller) && !yearEndInputsChecked) {
      const refusal = await yearEndInputsRefusal(
        charge,
        taxCategoryId,
        adminContext,
        context,
        info,
      );
      if (refusal) {
        return { __typename: 'CommonError', message: refusal };
      }
    }

    // a securities tax category, which may be unset: compared apart from the switch's constants
    const securitiesFairValueAdjustmentId =
      securitiesTaxCategories.FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT;
    if (securitiesFairValueAdjustmentId && taxCategoryId === securitiesFairValueAdjustmentId) {
      return generateLedgerRecordsForSecuritiesFairValue(
        charge,
        { insertLedgerRecordsIfNotExists },
        context,
        info,
      );
    }

    switch (taxCategoryId) {
      case exchangeRevaluationTaxCategoryId:
        return generateLedgerRecordsForExchangeRevaluation(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case taxExpensesTaxCategoryId:
        return generateLedgerRecordsForTaxExpenses(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case accumulatedDepreciationTaxCategoryId:
        return generateLedgerRecordsForDepreciationExpenses(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case recoveryReserveTaxCategoryId:
        return generateLedgerRecordsForRecoveryReserveExpenses(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case vacationReserveTaxCategoryId:
        return generateLedgerRecordsForVacationReserveExpenses(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case bankDepositInterestIncomeTaxCategoryId:
        return generateLedgerRecordsForBankDepositsRevaluation(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      case defaultTaxCategoryId:
        return generateLedgerRecordsForBalance(
          charge,
          { insertLedgerRecordsIfNotExists },
          context,
          info,
        );
      default:
        return {
          __typename: 'CommonError',
          message: `Unsupported tax category for financial charge`,
        };
    }
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
