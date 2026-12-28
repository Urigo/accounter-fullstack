import { GraphQLError } from 'graphql';
import type { SecuritiesTaxCategoryKey } from '../../../../../__generated__/types.js';
import { EMPTY_UUID } from '../../../../../shared/constants.js';
import type { Currency } from '../../../../../shared/enums.js';
import { formatCurrency } from '../../../../../shared/helpers/index.js';
import type { LedgerProto, TimelessDateString } from '../../../../../shared/types/index.js';
import { securitiesTaxCategoryLabel } from '../../../../admin-context/helpers/securities-context.helper.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { ExchangeProvider } from '../../../../exchange-rates/providers/exchange.provider.js';
import { FinancialAccountsProvider } from '../../../../financial-accounts/providers/financial-accounts.provider.js';
import { TaxCategoriesProvider } from '../../../../financial-entities/providers/tax-categories.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { storeInitialGeneratedRecords } from '../../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../../helpers/misc-expenses-ledger.helper.js';
import {
  describeRevaluedCurrencies,
  getHeldForeignCurrencies,
  getMultiCurrencyRevaluation,
  isRevaluationToBook,
} from '../../../helpers/multi-currency-revaluation.helper.js';
import { ledgerProtoToRecordsConverter } from '../../../helpers/utils.helper.js';
import type { LedgerGenerator } from '../../../types.js';

export const REVALUATION_LEDGER_DESCRIPTION = 'Revaluation of account';

/**
 * The securities key a securities holding account's revaluation is booked to: the currency
 * revaluation of investments is in the books but not in taxable income
 */
export const SECURITIES_EXCHANGE_REVALUATION_KEY: SecuritiesTaxCategoryKey =
  'FOREIGN_SECURITIES_EXCHANGE_REVALUATION';

export const generateLedgerRecordsForExchangeRevaluation: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  context,
  info,
) => {
  try {
    const { injector } = context;
    if (!charge.user_description) {
      return {
        __typename: 'CommonError',
        message: `Revaluation charge must include user description with designated date`,
      };
    }

    // get revaluation date - search for "yyyy-mm-dd" in description
    const dateRegex = /\b(\d{4})-(\d{2})-(\d{2})\b/;
    const matches = charge.user_description.match(dateRegex);
    if (!matches?.length) {
      return {
        __typename: 'CommonError',
        message: `Revaluation charge description must include designated date in yyyy-mm-dd format`,
      };
    }

    const revaluationDate = matches[0] as TimelessDateString;

    const taxCategoriesProvider = injector.get(TaxCategoriesProvider);
    const [accountTaxCategories, flaggedTaxCategories, financialAccounts] = await Promise.all([
      taxCategoriesProvider.taxCategoryByFinancialAccountOwnerIdsLoader.load(charge.owner_id),
      taxCategoriesProvider.revaluedTaxCategoriesByOwnerIdLoader.load(charge.owner_id),
      injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountsByOwnerIdLoader.load(charge.owner_id),
    ]);

    const {
      defaultLocalCurrency,
      general: {
        taxCategories: { exchangeRevaluationTaxCategoryId },
      },
      foreignSecurities: { taxCategories: securitiesTaxCategories },
    } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

    // The securities holding accounts: every tax category of a foreign securities account, its
    // usual one per currency and its Long-Term Investments (non-tradable) one. Their currency
    // revaluation goes to the securities exchange revaluation tax category, left out of taxable
    // income, instead of the general exchange revaluation one
    const securitiesAccountIds = new Set(
      financialAccounts
        .filter(account => account.type === 'FOREIGN_SECURITIES')
        .map(account => account.id),
    );
    const securitiesHoldingTaxCategoryIds = new Set(
      accountTaxCategories
        .filter(({ financial_account_id }) => securitiesAccountIds.has(financial_account_id))
        .map(({ id }) => id),
    );
    const securitiesExchangeRevaluationTaxCategoryId =
      securitiesTaxCategories[SECURITIES_EXCHANGE_REVALUATION_KEY];
    const missingSecuritiesTaxCategories = new Set<SecuritiesTaxCategoryKey>();

    const foreignAccounts = accountTaxCategories.filter(
      ({ currency }) => currency !== defaultLocalCurrency,
    );

    // Tax categories flagged to be revalued at year-end, other than the accounts' own: those are
    // revalued as accounts, in the currency of their account
    const accountTaxCategoryIds = new Set(accountTaxCategories.map(({ id }) => id));
    const revaluedTaxCategories = flaggedTaxCategories.filter(
      ({ id }) => !accountTaxCategoryIds.has(id),
    );

    // Nothing held in a foreign currency and nothing flagged: there is nothing to revalue, and the
    // ledger is the charge's misc expenses alone, usually empty. Not an error: the revaluation is
    // a charge every year-end needs, and such a business would never be able to finish its own
    if (foreignAccounts.length === 0 && revaluedTaxCategories.length === 0) {
      const ledgerEntries = (await generateMiscExpensesLedger(charge, injector)).map(entry => ({
        ...entry,
        ownerId: charge.owner_id,
      }));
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
        missingSecuritiesTaxCategories: [],
      };
    }

    const cumulativeDate = revaluationDate;
    const accountsCumulativeBalanceData = await businessTransactionsSumFromLedgerRecords(
      {},
      {
        filters: {
          ownerIds: [charge.owner_id],
          businessIDs: [
            ...foreignAccounts.map(account => account.id),
            ...revaluedTaxCategories.map(taxCategory => taxCategory.id),
          ],
          toDate: cumulativeDate,
          includeRevaluation: false,
        },
      },
      context,
      info,
    );

    if (!accountsCumulativeBalanceData || 'message' in accountsCumulativeBalanceData) {
      throw new GraphQLError('Failed to get accounts transaction-based balance');
    }

    const accountsCumulativeBalance = await Promise.all(
      accountsCumulativeBalanceData.businessTransactionsSum,
    );
    const revaluedTaxCategoriesBalance = revaluedTaxCategories.map(taxCategory => ({
      taxCategory,
      sums: accountsCumulativeBalance.find(balance => balance.businessId === taxCategory.id),
    }));

    // the rates of the accounts' currencies and of every currency a revalued tax category holds
    const accountCurrencies = new Set<Currency>(
      foreignAccounts.map(({ currency }) => currency as Currency),
    );
    const currencies = new Set<Currency>(accountCurrencies);
    for (const { sums } of revaluedTaxCategoriesBalance) {
      if (sums) {
        for (const currency of getHeldForeignCurrencies(sums, defaultLocalCurrency)) {
          currencies.add(currency);
        }
      }
    }
    const exchangeRates = new Map<Currency, number>();
    await Promise.all(
      Array.from(currencies).map(async currency => {
        try {
          const rates = await injector
            .get(ExchangeProvider)
            .getExchangeRates(currency, defaultLocalCurrency, revaluationDate);
          exchangeRates.set(currency, rates);
        } catch (e) {
          // an account's currency must have a rate, as before; a currency only a revalued tax
          // category holds is reported on that category, so it does not block the others
          if (accountCurrencies.has(currency)) {
            throw e;
          }
        }
      }),
    );

    const errors: Set<string> = new Set();
    const entriesPromises: Promise<void>[] = [];
    const ledgerEntries: LedgerProto[] = [];

    const revaluationEntry = (
      entityId: string,
      revaluationDiff: number,
      description: string,
      currencyRate?: number,
    ): LedgerProto => {
      const isCreditorCounterparty = revaluationDiff < 0;
      let counterpartyId = exchangeRevaluationTaxCategoryId;
      if (securitiesHoldingTaxCategoryIds.has(entityId)) {
        if (securitiesExchangeRevaluationTaxCategoryId) {
          counterpartyId = securitiesExchangeRevaluationTaxCategoryId;
        } else {
          // kept on the general one until the key is set
          missingSecuritiesTaxCategories.add(SECURITIES_EXCHANGE_REVALUATION_KEY);
        }
      }
      return {
        id: EMPTY_UUID,
        invoiceDate: revaluationDate,
        valueDate: revaluationDate,
        currency: defaultLocalCurrency,
        isCreditorCounterparty,
        ...(isCreditorCounterparty
          ? {
              creditAccountID1: entityId,
              debitAccountID1: counterpartyId,
            }
          : {
              creditAccountID1: counterpartyId,
              debitAccountID1: entityId,
            }),
        localCurrencyCreditAmount1: Math.abs(revaluationDiff),
        localCurrencyDebitAmount1: Math.abs(revaluationDiff),
        description,
        ownerId: charge.owner_id,
        chargeId: charge.id,
        currencyRate,
      };
    };

    for (const account of foreignAccounts) {
      const rate = exchangeRates.get(formatCurrency(account.currency));
      if (!rate) {
        errors.add(
          `No exchange rate found for date ${revaluationDate}, currency "${account.currency}"`,
        );
        continue;
      }
      const cumulativeSums = accountsCumulativeBalance.find(
        balance => balance.businessId === account.id,
      );
      if (
        !cumulativeSums ||
        (cumulativeSums[account.currency].total === 0 &&
          cumulativeSums[defaultLocalCurrency].total === 0)
      ) {
        continue;
      }
      const cumulativeLocalBalance = cumulativeSums[defaultLocalCurrency].total;
      const cumulativeForeignBalance = cumulativeSums[account.currency].total;

      const revaluationDiff = cumulativeLocalBalance - cumulativeForeignBalance * rate;

      if (Math.abs(revaluationDiff) < 0.005) {
        continue;
      }

      ledgerEntries.push(
        revaluationEntry(
          account.id,
          revaluationDiff,
          `${REVALUATION_LEDGER_DESCRIPTION} "${account.name}"`,
          rate,
        ),
      );
    }

    // tax categories flagged to be revalued: their balance may be held in several currencies
    for (const { taxCategory, sums } of revaluedTaxCategoriesBalance) {
      if (!sums) {
        continue;
      }
      const { diff, currencies, missingRates } = getMultiCurrencyRevaluation(
        sums,
        defaultLocalCurrency,
        exchangeRates,
      );
      if (missingRates.length) {
        errors.add(
          `No exchange rate found for date ${revaluationDate}, currencies ${missingRates.map(currency => `"${currency}"`).join(', ')}: "${taxCategory.name}" not revalued`,
        );
        continue;
      }
      if (!isRevaluationToBook(diff)) {
        continue;
      }
      ledgerEntries.push(
        revaluationEntry(
          taxCategory.id,
          diff,
          `${REVALUATION_LEDGER_DESCRIPTION} "${taxCategory.name}" (${describeRevaluedCurrencies(currencies)})`,
          currencies.length === 1 ? currencies[0].rate : undefined,
        ),
      );
    }

    // generate ledger from misc expenses
    const expensesLedgerPromise = generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        ledgerEntries.push(entry);
      });
    });
    entriesPromises.push(expensesLedgerPromise);

    await Promise.all(entriesPromises);

    for (const key of missingSecuritiesTaxCategories) {
      errors.add(
        `Missing securities tax category "${securitiesTaxCategoryLabel(key)}" — the currency revaluation of the securities accounts is booked to the general exchange revaluation tax category until it is set`,
      );
    }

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
      errors: Array.from(errors),
      missingSecuritiesTaxCategories: Array.from(missingSecuritiesTaxCategories),
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${charge.id}"\n${e}`,
    };
  }
};
