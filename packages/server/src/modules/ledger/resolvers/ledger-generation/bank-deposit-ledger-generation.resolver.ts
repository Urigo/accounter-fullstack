import type { Currency } from '../../../../shared/enums.js';
import type { LedgerProto, StrictLedgerProto } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { identifyInterestTransactionIds } from '../../../bank-deposits/helpers/bank-deposit-interest.helper.js';
import { BankDepositChargesProvider } from '../../../bank-deposits/providers/bank-deposit-charges.provider.js';
import {
  DepositTimelineProvider,
  type DepositTimelineResult,
} from '../../../bank-deposits/providers/deposit-timeline.provider.js';
import { getChargeBusinesses } from '../../../charges/helpers/common.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { ledgerEntryFromMainTransaction } from '../../helpers/common-charge-ledger.helper.js';
import { storeInitialGeneratedRecords } from '../../helpers/ledgrer-storage.helper.js';
import { generateMiscExpensesLedger } from '../../helpers/misc-expenses-ledger.helper.js';
import {
  getFinancialAccountTaxCategoryId,
  getLedgerBalanceInfo,
  LedgerError,
  ledgerProtoToRecordsConverter,
  updateLedgerBalanceByEntry,
  validateTransactionBasicVariables,
} from '../../helpers/utils.helper.js';
import type { LedgerGenerator } from '../../types.js';

export const generateLedgerRecordsForBankDeposit: LedgerGenerator = async (
  charge,
  { insertLedgerRecordsIfNotExists },
  { injector },
) => {
  const chargeId = charge.id;
  const {
    defaultLocalCurrency,
    general: {
      taxCategories: { exchangeRateTaxCategoryId },
    },
    bankDeposits: {
      bankDepositBusinessId,
      bankDepositInterestIncomeTaxCategoryId,
      bankDepositWithholdingTaxCategoryId,
    },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  const errors: Set<string> = new Set();

  try {
    // validate ledger records are balanced
    const ledgerBalance = new Map<
      string,
      {
        amount: number;
        entityId: string;
        foreignAmounts?: Partial<Record<Currency, { local: number; foreign: number }>>;
      }
    >();

    const transactionsPromise = injector
      .get(TransactionsProvider)
      .transactionsByChargeIDLoader.load(chargeId);

    const [transactions, { mainBusinessId }] = await Promise.all([
      transactionsPromise,
      getChargeBusinesses(chargeId, injector),
    ]);

    const entriesPromises: Array<Promise<void>> = [];
    // the entries of the principal movements, by transaction id
    const principalLedgerEntries = new Map<string, StrictLedgerProto>();
    const interestLedgerEntries: StrictLedgerProto[] = [];
    const feeFinancialAccountLedgerEntries: LedgerProto[] = [];
    // tax categories the visible interest lines were booked to, with their (local) amounts
    const interestTaxCategories: Array<{
      transactionId: string;
      taxCategoryId: string;
      amount: number;
    }> = [];

    // generate ledger from transactions: the money moved into or out of the deposit (same rule as
    // the deposit timeline), and the interest paid out with it
    const interestTransactionIds = identifyInterestTransactionIds(transactions, {
      getId: t => t.id,
      getChargeId: () => chargeId,
      getAmount: t => Number(t.amount),
      getDescription: t => t.source_description,
    });
    const interestTransactions = transactions.filter(t => interestTransactionIds.has(t.id));
    // largest first: an event's own entries go by its largest movement
    const principalTransactions = transactions
      .filter(t => !interestTransactionIds.has(t.id))
      .sort((a, b) => Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)));
    const isWithdrawal = principalTransactions.some(t => Number(t.amount) > 0);

    const principalTransactionsPromises = principalTransactions.map(transaction =>
      ledgerEntryFromMainTransaction(
        transaction,
        injector,
        chargeId,
        charge.owner_id,
        mainBusinessId ?? undefined,
      )
        .then(ledgerEntry => {
          principalLedgerEntries.set(transaction.id, ledgerEntry);
          updateLedgerBalanceByEntry(ledgerEntry, ledgerBalance, defaultLocalCurrency);
        })
        .catch(e => {
          if (e instanceof LedgerError) {
            errors.add(e.message);
          } else {
            throw e;
          }
        }),
    );

    // create a ledger record for interest transactions
    const interestTransactionsPromises = interestTransactions.map(async transaction => {
      // for each transaction, create a ledger record
      const { currency, valueDate, exchangeRateDate, transactionBusinessId } =
        validateTransactionBasicVariables(transaction);

      const businessTaxCategory = await injector
        .get(TaxCategoriesProvider)
        .taxCategoryByBusinessIDsLoader.load(transactionBusinessId);
      if (!businessTaxCategory) {
        errors.add(`Business ID="${transactionBusinessId}" is missing tax category`);
        return;
      }

      let amount = Number(transaction.amount);
      let foreignAmount: number | undefined = undefined;

      if (currency !== defaultLocalCurrency) {
        // get exchange rate for currency
        const exchangeRate = await injector
          .get(ExchangeProvider)
          .getExchangeRates(currency, defaultLocalCurrency, exchangeRateDate);

        foreignAmount = amount;
        // calculate amounts in ILS:
        amount = exchangeRate * amount;
      }

      const accountTaxCategoryId = await getFinancialAccountTaxCategoryId(injector, transaction);

      const isCreditorCounterparty = amount > 0;

      const ledgerEntry: StrictLedgerProto = {
        id: transaction.id,
        invoiceDate: transaction.event_date,
        valueDate,
        currency,
        creditAccountID1: isCreditorCounterparty ? businessTaxCategory.id : accountTaxCategoryId,
        creditAmount1: foreignAmount ? Math.abs(foreignAmount) : undefined,
        localCurrencyCreditAmount1: Math.abs(amount),
        debitAccountID1: isCreditorCounterparty ? accountTaxCategoryId : businessTaxCategory.id,
        debitAmount1: foreignAmount ? Math.abs(foreignAmount) : undefined,
        localCurrencyDebitAmount1: Math.abs(amount),
        description: transaction.source_description ?? undefined,
        reference: transaction.origin_key,
        isCreditorCounterparty,
        ownerId: charge.owner_id,
        currencyRate: transaction.currency_rate ? Number(transaction.currency_rate) : undefined,
        chargeId,
      };

      interestLedgerEntries.push(ledgerEntry);
      interestTaxCategories.push({
        transactionId: transaction.id,
        taxCategoryId: businessTaxCategory.id,
        amount,
      });
      updateLedgerBalanceByEntry(ledgerEntry, ledgerBalance, defaultLocalCurrency);
    });

    // generate ledger from misc expenses
    const expensesLedgerPromise = generateMiscExpensesLedger(charge, injector).then(entries => {
      entries.map(entry => {
        entry.ownerId = charge.owner_id;
        feeFinancialAccountLedgerEntries.push(entry);
        updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
      });
    });

    entriesPromises.push(
      ...principalTransactionsPromises,
      ...interestTransactionsPromises,
      expensesLedgerPromise,
    );

    await Promise.all(entriesPromises);

    const miscLedgerEntries: StrictLedgerProto[] = [];
    // the deposit side of a principal entry: the deposit business the bank movement is booked against
    const depositAccountOf = (transaction: (typeof transactions)[number]) =>
      transaction.business_id ?? bankDepositBusinessId ?? mainBusinessId ?? undefined;

    const depositEntriesPromise = async () => {
      if (principalLedgerEntries.size === 0) {
        throw new LedgerError('Main ledger entry not found');
      }

      const deposit = await injector
        .get(BankDepositChargesProvider)
        .getBankDepositByChargeIdLoader.load(chargeId);
      if (!deposit) {
        if (isWithdrawal) {
          throw new LedgerError('Withdrawal charge is not assigned to a bank deposit');
        }
        return;
      }

      let timeline: DepositTimelineResult;
      try {
        timeline = await injector
          .get(DepositTimelineProvider)
          .depositTimelineLoader.load(deposit.id);
      } catch (e) {
        throw new LedgerError(
          `Failed to build bank deposit timeline: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      const steps = timeline.steps.filter(s => s.chargeId === chargeId);
      if (steps.length === 0) {
        throw new LedgerError('Charge not found in its bank deposit timeline');
      }
      for (const step of steps) {
        addStepEntries(step, timeline.currency as Currency);
      }
    };

    /** The entries of one deposit event that no bank transaction shows */
    const addStepEntries = (
      step: DepositTimelineResult['steps'][number],
      depositCurrency: Currency,
    ) => {
      const mainTransaction = principalTransactions.find(t => step.transactionIds.includes(t.id));
      const mainLedgerEntry = mainTransaction && principalLedgerEntries.get(mainTransaction.id);
      if (!mainLedgerEntry) {
        throw new LedgerError('Main ledger entry not found');
      }
      const depositAccountId = depositAccountOf(mainTransaction);
      if (!depositAccountId) {
        throw new LedgerError('Bank deposit business is not set');
      }
      for (const warning of step.warnings) {
        errors.add(warning);
      }

      const common = {
        invoiceDate: mainLedgerEntry.valueDate,
        valueDate: mainLedgerEntry.valueDate,
        ownerId: charge.owner_id,
        chargeId,
        reference: mainTransaction.origin_key,
      };
      const isForeign = depositCurrency !== defaultLocalCurrency;

      const push = (entry: StrictLedgerProto) => {
        miscLedgerEntries.push(entry);
        updateLedgerBalanceByEntry(entry, ledgerBalance, defaultLocalCurrency);
      };

      // 1. FX revaluation of the whole carried principal to this event's rate
      if (Math.abs(step.revaluation) >= 0.005) {
        const isUp = step.revaluation > 0;
        const amount = Math.abs(step.revaluation);
        push({
          ...common,
          id: mainTransaction.id + '|revaluation',
          debitAccountID1: isUp ? depositAccountId : exchangeRateTaxCategoryId,
          creditAccountID1: isUp ? exchangeRateTaxCategoryId : depositAccountId,
          localCurrencyDebitAmount1: amount,
          localCurrencyCreditAmount1: amount,
          description: 'Bank deposit revaluation',
          isCreditorCounterparty: !isUp,
          currency: defaultLocalCurrency,
        });
      }

      // 2. interest the bank realized on the whole deposit and re-deposited
      if (Math.abs(step.capitalizedInterest) >= 0.005) {
        if (!bankDepositInterestIncomeTaxCategoryId) {
          throw new LedgerError(
            'Bank deposit interest income tax category is not set (needed for capitalized interest)',
          );
        }
        const isIncome = step.capitalizedInterest > 0;
        const local = Math.abs(step.capitalizedInterestLocal);
        const foreign = isForeign ? Math.abs(step.capitalizedInterest) : undefined;
        push({
          ...common,
          id: mainTransaction.id + '|interest',
          debitAccountID1: isIncome ? depositAccountId : bankDepositInterestIncomeTaxCategoryId,
          creditAccountID1: isIncome ? bankDepositInterestIncomeTaxCategoryId : depositAccountId,
          debitAmount1: foreign,
          creditAmount1: foreign,
          localCurrencyDebitAmount1: local,
          localCurrencyCreditAmount1: local,
          description:
            step.source === 'INFERRED'
              ? 'Bank deposit capitalized interest (inferred)'
              : 'Bank deposit capitalized interest',
          isCreditorCounterparty: !isIncome,
          currency: isForeign ? depositCurrency : defaultLocalCurrency,
          currencyRate: isForeign ? step.rate : undefined,
        });
      }

      // 3. tax withheld by the bank: inside the deposit, and on the paid-out interest.
      // The paid-out gross-up credits the same account as this event's visible interest line
      // (the largest one when there are several), so gross interest stays in one income account.
      const stepInterest = interestTaxCategories.filter(i =>
        step.transactionIds.includes(i.transactionId),
      );
      const visibleInterestTaxCategoryId =
        stepInterest.length > 0
          ? stepInterest.reduce((a, b) => (Math.abs(b.amount) > Math.abs(a.amount) ? b : a))
              .taxCategoryId
          : null;
      const taxEntries: Array<{ amount: number; suffix: string; counterAccount: string | null }> = [
        { amount: step.taxCapitalized, suffix: '|tax', counterAccount: depositAccountId },
        {
          amount: step.taxPaidOut,
          suffix: '|tax-paid-out',
          counterAccount: visibleInterestTaxCategoryId ?? bankDepositInterestIncomeTaxCategoryId,
        },
      ];
      for (const { amount: tax, suffix, counterAccount } of taxEntries) {
        if (Math.abs(tax) < 0.005) continue;
        if (!bankDepositWithholdingTaxCategoryId) {
          throw new LedgerError('Bank deposit withholding tax category is not set');
        }
        if (!counterAccount) {
          throw new LedgerError('Bank deposit interest income tax category is not set');
        }
        const isCharged = tax > 0;
        const amount = Math.abs(tax);
        push({
          ...common,
          id: mainTransaction.id + suffix,
          debitAccountID1: isCharged ? bankDepositWithholdingTaxCategoryId : counterAccount,
          creditAccountID1: isCharged ? counterAccount : bankDepositWithholdingTaxCategoryId,
          localCurrencyDebitAmount1: amount,
          localCurrencyCreditAmount1: amount,
          description: 'Bank deposit interest tax withheld',
          isCreditorCounterparty: isCharged,
          currency: defaultLocalCurrency,
        });
      }
    };

    await depositEntriesPromise().catch(e => {
      if (e instanceof LedgerError) {
        errors.add(e.message);
      } else {
        throw e;
      }
    });

    const records = [
      ...principalTransactions.flatMap(t => principalLedgerEntries.get(t.id) ?? []),
      ...interestLedgerEntries,
      ...feeFinancialAccountLedgerEntries,
      ...miscLedgerEntries,
    ];
    if (insertLedgerRecordsIfNotExists) {
      await storeInitialGeneratedRecords(charge.id, records, injector);
    }

    // the deposit business is a carried balance-sheet account: it balances across the deposit's
    // charges, not within one
    const allowedUnbalancedBusinesses = new Set<string>();
    for (const transaction of principalTransactions) {
      const depositAccountId = depositAccountOf(transaction);
      if (depositAccountId) {
        allowedUnbalancedBusinesses.add(depositAccountId);
      }
    }
    const ledgerBalanceInfo = await getLedgerBalanceInfo(
      injector,
      ledgerBalance,
      errors,
      allowedUnbalancedBusinesses,
    );
    return {
      records: ledgerProtoToRecordsConverter(records),
      charge,
      balance: ledgerBalanceInfo,
      errors: Array.from(errors),
    };
  } catch (e) {
    return {
      __typename: 'CommonError',
      message: `Failed to generate ledger records for charge ID="${chargeId}"\n${e}`,
    };
  }
};
