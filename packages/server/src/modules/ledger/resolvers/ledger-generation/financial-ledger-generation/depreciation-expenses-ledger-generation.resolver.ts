import { GraphQLError } from 'graphql';
import { EMPTY_UUID } from '../../../../../shared/constants.js';
import {
  currentTenantYear,
  endOfTimelessYear,
  startOfTimelessYear,
} from '../../../../../shared/helpers/index.js';
import type { LedgerProto } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import {
  resolveAccumulatedDepreciationAccountId,
  splitAccumulatedDepreciationCredits,
} from '../../../../depreciation/helpers/depreciation-category-accounts.helper.js';
import { DepreciationCategoryAccountsProvider } from '../../../../depreciation/providers/depreciation-category-accounts.provider.js';
import { DepreciationDisposalsProvider } from '../../../../depreciation/providers/depreciation-disposals.provider.js';
import { calculateDepreciationAmount } from '../../../../reports/helpers/depreciation-report.helper.js';
import { generateDepreciationDisposalsLedger } from '../../../helpers/depreciation-disposal-ledger.helper.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import { yearEndRecordDescription } from '../../../helpers/year-end-estimate.helper.js';
import type { LedgerGenerator } from '../../../types.js';

export const generateLedgerRecordsForDepreciationExpenses: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  try {
    const {
      defaultLocalCurrency,
      depreciation: {
        accumulatedDepreciationTaxCategoryId,
        rndDepreciationExpensesTaxCategoryId,
        gnmDepreciationExpensesTaxCategoryId,
        marketingDepreciationExpensesTaxCategoryId,
      },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    if (!charge.user_description) {
      return {
        __typename: 'CommonError',
        message: `Depreciation expenses charge must include user description with designated year`,
      };
    }

    // get revaluation date - search for "yyyy-mm-dd" in description
    const dateRegex = /\b(\d{4})\b/;
    const matches = charge.user_description.match(dateRegex);
    if (!matches?.length) {
      return {
        __typename: 'CommonError',
        message: `Depreciation expenses charge description must include full year`,
      };
    }

    const stringYear = matches[0];
    const year = Number(stringYear);
    if (Number.isNaN(year) || year < 2000 || year > currentTenantYear()) {
      return {
        __typename: 'CommonError',
        message: `Depreciation expenses charge description must include valid year (2000 - current year)`,
      };
    }

    const {
      rndDepreciationYearlyAmount,
      gnmDepreciationYearlyAmount,
      marketingDepreciationYearlyAmount,
      totalDepreciationYearlyAmount,
      yearlyAmountsByCategory,
    } = await calculateDepreciationAmount(injector, year, charge.owner_id);
    const ledgerEntries: LedgerProto[] = [];

    function addLedgerEntry(
      amount: number,
      description: string,
      creditor?: string,
      debtor?: string,
    ) {
      if (amount === 0) {
        return;
      }

      const ledgerEntry: LedgerProto = {
        id: EMPTY_UUID,
        invoiceDate: endOfTimelessYear(year),
        valueDate: endOfTimelessYear(year),
        currency: defaultLocalCurrency,
        isCreditorCounterparty: true,
        creditAccountID1: creditor,
        debitAccountID1: debtor,
        localCurrencyCreditAmount1: Math.abs(amount),
        localCurrencyDebitAmount1: Math.abs(amount),
        description: yearEndRecordDescription(
          `${description} depreciation expenses for ${year}`,
          endOfTimelessYear(year),
        ),
        ownerId: charge.owner_id,
        chargeId: charge.id,
        currencyRate: 1,
      };

      ledgerEntries.push(ledgerEntry);
    }

    if (!accumulatedDepreciationTaxCategoryId) {
      throw new GraphQLError('Accumulated depreciation tax category is not defined');
    }
    if (!rndDepreciationExpensesTaxCategoryId) {
      throw new GraphQLError('R&D depreciation expenses tax category is not defined');
    }
    if (!gnmDepreciationExpensesTaxCategoryId) {
      throw new GraphQLError('G&M depreciation expenses tax category is not defined');
    }
    if (!marketingDepreciationExpensesTaxCategoryId) {
      throw new GraphQLError('Marketing depreciation expenses tax category is not defined');
    }

    addLedgerEntry(
      rndDepreciationYearlyAmount,
      'R&D',
      undefined,
      rndDepreciationExpensesTaxCategoryId,
    );
    addLedgerEntry(
      gnmDepreciationYearlyAmount,
      'G&M',
      undefined,
      gnmDepreciationExpensesTaxCategoryId,
    );
    addLedgerEntry(
      marketingDepreciationYearlyAmount,
      'Marketing',
      undefined,
      marketingDepreciationExpensesTaxCategoryId,
    );
    // One credit per accumulated depreciation account. A business with no account per
    // depreciation category, and any year before such an account starts, gets the one credit of
    // the whole year to the admin context's account, exactly as before the mapping existed.
    const categoryAccounts = await injector
      .get(DepreciationCategoryAccountsProvider)
      .getAccountsByOwnerIdLoader.load(charge.owner_id);
    const accumulatedCredits =
      categoryAccounts.length === 0
        ? [
            {
              accountId: accumulatedDepreciationTaxCategoryId,
              amount: totalDepreciationYearlyAmount,
            },
          ]
        : splitAccumulatedDepreciationCredits(
            yearlyAmountsByCategory.map(({ categoryId, amount }) => ({
              accountId: resolveAccumulatedDepreciationAccountId(
                categoryAccounts,
                categoryId,
                year,
                accumulatedDepreciationTaxCategoryId,
              ),
              amount,
            })),
            totalDepreciationYearlyAmount,
          );
    for (const credit of accumulatedCredits) {
      // addLedgerEntry books the absolute amount. With one account per category, a category
      // whose year nets below zero (a record entered with a negative cost) is a debit to its
      // account, or the credits would exceed the expense debits. The one-account path stays as
      // it always was.
      if (categoryAccounts.length > 0 && credit.amount < 0) {
        addLedgerEntry(credit.amount, 'Accumulated', undefined, credit.accountId);
      } else {
        addLedgerEntry(credit.amount, 'Accumulated', credit.accountId);
      }
    }

    // write-offs (and other disposals) with no charge of their own are booked here
    const yearDisposals = await injector.get(DepreciationDisposalsProvider).getDisposalsByDates({
      fromDate: startOfTimelessYear(year),
      toDate: endOfTimelessYear(year),
    });
    const disposalsLedger = await generateDepreciationDisposalsLedger(
      yearDisposals.filter(
        disposal => !disposal.charge_id && disposal.owner_id === charge.owner_id,
      ),
      charge,
      injector,
    );
    ledgerEntries.push(...disposalsLedger.entries);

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
      errors: disposalsLedger.errors,
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
