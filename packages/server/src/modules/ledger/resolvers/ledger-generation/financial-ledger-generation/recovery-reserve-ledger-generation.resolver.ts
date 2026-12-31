import { EMPTY_UUID } from '../../../../../shared/constants.js';
import { currentTenantYear, endOfTimelessYear } from '../../../../../shared/helpers/index.js';
import type { LedgerProto } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { calculateRecoveryReserveAmount } from '../../../helpers/recovery-reserve.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import { yearEndRecordDescription } from '../../../helpers/year-end-estimate.helper.js';
import type { LedgerGenerator } from '../../../types.js';

export const generateLedgerRecordsForRecoveryReserveExpenses: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  try {
    const {
      defaultLocalCurrency,
      salaries: { recoveryReserveExpensesTaxCategoryId, recoveryReserveTaxCategoryId },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    if (!charge.user_description) {
      return {
        __typename: 'CommonError',
        message: `Recovery reserve charge must include user description with designated year`,
      };
    }
    if (!recoveryReserveExpensesTaxCategoryId) {
      return {
        __typename: 'CommonError',
        message: `Recovery reserve expenses tax category is not set`,
      };
    }
    if (!recoveryReserveTaxCategoryId) {
      return {
        __typename: 'CommonError',
        message: `Recovery reserve tax category is not set`,
      };
    }

    // look for revaluation year in the description
    const dateRegex = /\b(\d{4})\b/;
    const matches = charge.user_description.match(dateRegex);
    if (!matches?.length) {
      return {
        __typename: 'CommonError',
        message: `Recovery reserve charge description must include full year`,
      };
    }

    const stringYear = matches[0];
    const year = Number(stringYear);
    if (Number.isNaN(year) || year < 2000 || year > currentTenantYear()) {
      return {
        __typename: 'CommonError',
        message: `Recovery reserve charge description must include valid year (2000 - current year)`,
      };
    }

    const { recoveryReserveAmount } = await calculateRecoveryReserveAmount(injector, year);

    const ledgerEntries: LedgerProto[] = [];

    // No reserve to book (no employees, or the reserve already stands at its amount) means no
    // entry: a record of zero is not one the ledger stores
    if (Math.abs(recoveryReserveAmount) >= 0.005) {
      const isCreditorCounterparty = recoveryReserveAmount < 0;
      ledgerEntries.push({
        id: EMPTY_UUID,
        invoiceDate: endOfTimelessYear(year),
        valueDate: endOfTimelessYear(year),
        currency: defaultLocalCurrency,
        isCreditorCounterparty,
        creditAccountID1: isCreditorCounterparty
          ? recoveryReserveExpensesTaxCategoryId
          : recoveryReserveTaxCategoryId,
        debitAccountID1: isCreditorCounterparty
          ? recoveryReserveTaxCategoryId
          : recoveryReserveExpensesTaxCategoryId,
        localCurrencyCreditAmount1: Math.abs(recoveryReserveAmount),
        localCurrencyDebitAmount1: Math.abs(recoveryReserveAmount),
        description: yearEndRecordDescription(
          `Recovery reserve for ${year}`,
          endOfTimelessYear(year),
        ),
        ownerId: charge.owner_id,
        chargeId: charge.id,
        currencyRate: 1,
      });
    }

    // generate ledger from misc expenses
    await generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        ledgerEntries.push(entry);
      });
    });

    if (insertLedgerRecordsIfNotExists) {
      await storeInitialGeneratedRecords(charge.id, ledgerEntries, injector);
    }

    return {
      records: ledgerProtoToRecordsConverter(ledgerEntries),
      charge,
      balance: {
        isBalanced: true,
        unbalancedEntities: [],
        balanceSum: 0,
        financialEntities: [],
      },
      errors: [],
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
