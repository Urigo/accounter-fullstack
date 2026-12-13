import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { getChargeTaxCategoryId } from '../../../charges/helpers/common.helper.js';
import { isChargeLocked } from '../../helpers/ledger-lock.js';
import type { LedgerGenerator } from '../../types.js';
import { generateLedgerRecordsForBalance } from './financial-ledger-generation/balance-ledger-generation.resolver.js';
import { generateLedgerRecordsForBankDepositsRevaluation } from './financial-ledger-generation/bank-deposits-revaluation-ledger-generation.resolver.js';
import { generateLedgerRecordsForDepreciationExpenses } from './financial-ledger-generation/depreciation-expenses-ledger-generation.resolver.js';
import { generateLedgerRecordsForRecoveryReserveExpenses } from './financial-ledger-generation/recovery-reserve-ledger-generation.resolver.js';
import { generateLedgerRecordsForExchangeRevaluation } from './financial-ledger-generation/revaluation-ledger-generation.resolver.js';
import { generateLedgerRecordsForSecuritiesFairValue } from './financial-ledger-generation/securities-fair-value-ledger-generation.resolver.js';
import { generateLedgerRecordsForTaxExpenses } from './financial-ledger-generation/tax-expenses-ledger-generation.resolver.js';
import { generateLedgerRecordsForVacationReserveExpenses } from './financial-ledger-generation/vacation-reserve-ledger-generation.resolver.js';

export const REVALUATION_LEDGER_DESCRIPTION = 'Revaluation of account';

export const generateLedgerRecordsForFinancialCharge: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  context,
  info,
) => {
  const { injector } = context;

  const {
    defaultTaxCategoryId,
    ledgerLock,
    authorities: { taxExpensesTaxCategoryId },
    bankDeposits: { bankDepositInterestIncomeTaxCategoryId },
    depreciation: { accumulatedDepreciationTaxCategoryId },
    foreignSecurities: { taxCategories: securitiesTaxCategories },
    general: {
      taxCategories: { exchangeRevaluationTaxCategoryId },
    },
    salaries: { recoveryReserveTaxCategoryId, vacationReserveTaxCategoryId },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  if (await isChargeLocked(charge, injector, ledgerLock)) {
    return {
      __typename: 'CommonError',
      message: `Charge ID="${charge.id}" is locked for ledger generation`,
    };
  }

  try {
    const taxCategoryId = await getChargeTaxCategoryId(charge.id, injector);
    if (!taxCategoryId) {
      return {
        __typename: 'CommonError',
        message: `Financial charge must include tax category`,
      };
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
