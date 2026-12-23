import { GraphQLError } from 'graphql';
import { Currency } from '../../../shared/enums.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import { BankDepositChargesProvider } from '../providers/bank-deposit-charges.provider.js';
import { BankDepositsProvider } from '../providers/bank-deposits.provider.js';
import { DepositTimelineProvider } from '../providers/deposit-timeline.provider.js';
import type { BankDepositsModule } from '../types.js';

export const bankDepositChargesResolvers: BankDepositsModule.Resolvers = {
  Query: {
    depositByCharge: async (_, { chargeId }, { injector }) => {
      try {
        return await injector
          .get(BankDepositChargesProvider)
          .getBankDepositByChargeIdLoader.load(chargeId);
      } catch (e) {
        throw errorSimplifier('Error fetching deposit by charge', e);
      }
    },
    relevantDepositsForCharge: async (_, { chargeId }, { injector }) => {
      try {
        const transactions = await injector
          .get(TransactionsProvider)
          .transactionsByChargeIDLoader.load(chargeId);

        if (transactions.length === 0) {
          return { id: chargeId, deposits: [], error: null, suggestedOpenDate: null };
        }

        const currencies = new Set(transactions.map(t => t.currency).filter(Boolean));
        const accountIds = new Set(transactions.map(t => t.account_id).filter(Boolean));

        if (currencies.size > 1) {
          return {
            id: chargeId,
            deposits: [],
            error: `Charge has transactions in multiple currencies (${[...currencies].join(', ')})`,
            suggestedOpenDate: null,
          };
        }
        if (accountIds.size > 1) {
          return {
            id: chargeId,
            deposits: [],
            error: 'Charge has transactions from multiple accounts',
            suggestedOpenDate: null,
          };
        }

        const chargeCurrency = currencies.size === 1 ? ([...currencies][0] as Currency) : null;
        const chargeAccountId = accountIds.size === 1 ? [...accountIds][0] : null;

        const [allOpen, earliestUnassignedDate] = await Promise.all([
          injector.get(BankDepositsProvider).getAllOpenBankDeposits(),
          chargeAccountId && chargeCurrency
            ? injector
                .get(BankDepositChargesProvider)
                .getEarliestUnassignedDepositDate(chargeAccountId, chargeCurrency)
            : null,
        ]);

        // A deposit is often opened before this charge (e.g. this is a later top-up or the
        // withdrawal), so take the earliest unassigned deposit money on the account if earlier
        let suggestedOpenDate: TimelessDateString | null = earliestUnassignedDate;
        for (const t of transactions) {
          const transactionDate = t.debit_date ?? t.event_date;
          if (transactionDate && (!suggestedOpenDate || transactionDate < suggestedOpenDate)) {
            suggestedOpenDate = transactionDate;
          }
        }

        const relevant = allOpen.filter(deposit => {
          const currencyMatch =
            deposit.currency == null ||
            chargeCurrency == null ||
            deposit.currency === chargeCurrency;
          const accountMatch =
            deposit.account_id == null ||
            chargeAccountId == null ||
            deposit.account_id === chargeAccountId;
          return currencyMatch && accountMatch;
        });

        return { id: chargeId, deposits: relevant, error: null, suggestedOpenDate };
      } catch (e) {
        throw errorSimplifier('Error fetching relevant deposits for charge', e);
      }
    },
  },
  BankDepositCharge: {
    deposit: async (charge, _, { injector }) => {
      try {
        return await injector
          .get(BankDepositChargesProvider)
          .getBankDepositByChargeIdLoader.load(charge.id);
      } catch (e) {
        throw errorSimplifier('Error fetching deposit of charge', e);
      }
    },
  },
  Mutation: {
    assignChargeToDeposit: async (_, { chargeId, depositId }, { injector }) => {
      try {
        await injector.get(BankDepositChargesProvider).assignChargeToDeposit(chargeId, depositId);

        return injector
          .get(BankDepositChargesProvider)
          .getBankDepositByChargeIdLoader.load(chargeId)
          .then(deposit => {
            if (!deposit) {
              throw new GraphQLError('Deposit not found for charge after assignment');
            }
            return deposit;
          });
      } catch (e) {
        throw errorSimplifier('Error assigning transaction to deposit', e);
      }
    },
    createDepositFromCharge: async (_, { chargeId, name }, { injector }) => {
      try {
        const transactions = await injector
          .get(TransactionsProvider)
          .transactionsByChargeIDLoader.load(chargeId);

        if (transactions.length === 0) {
          throw new GraphQLError(
            'Deposit creation from charge requires charges that have at least one transaction',
          );
        }

        const currencies = new Set<Currency>();
        const accountIds = new Set<string>();
        let openDate: TimelessDateString | null = null;
        transactions.map(t => {
          currencies.add(t.currency as Currency);
          if (t.account_id) {
            accountIds.add(t.account_id);
          }

          // Derive open_date from the earliest debit_date, falling back to event_date
          const transactionDate = t.debit_date ?? t.event_date;
          if (transactionDate && (!openDate || transactionDate < openDate)) {
            openDate = transactionDate;
          }
        });

        // Validate single currency and single account across all transactions
        if (currencies.size > 1) {
          throw new GraphQLError(
            `Cannot create deposit: charge has transactions in multiple currencies (${[...currencies].join(', ')})`,
          );
        }
        if (accountIds.size > 1) {
          throw new GraphQLError(
            `Cannot create deposit: charge has transactions from multiple accounts`,
          );
        }

        const currency = [...currencies][0];
        const accountId = [...accountIds][0] ?? null;

        const deposit = await injector.get(BankDepositsProvider).insertBankDeposit({
          name,
          currency,
          accountId,
          openDate,
          closeDate: null,
        });

        if (!deposit) {
          throw new GraphQLError('Failed to create bank deposit');
        }

        await injector
          .get(BankDepositChargesProvider)
          .upsertBankDepositCharge({ chargeId, depositId: deposit.id, accountId });
        injector.get(BankDepositChargesProvider).getBankDepositByChargeIdLoader.clear(chargeId);

        return deposit;
      } catch (e) {
        throw errorSimplifier('Error creating deposit from charge', e);
      }
    },
  },
  BankDeposit: {
    timeline: async (deposit, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      let timeline;
      try {
        const loaded = await injector
          .get(DepositTimelineProvider)
          .depositTimelineLoader.load(deposit.id);
        // the loader may still resolve to an Error rather than reject
        if (loaded instanceof Error) throw loaded;
        timeline = loaded;
      } catch (e) {
        // degrade like `metadata`: the transactions are still worth showing without the timeline
        console.error(`Error building timeline for deposit ${deposit.name}:`, e);
        return null;
      }
      const { currency } = timeline;
      return {
        id: deposit.id,
        warnings: timeline.warnings,
        steps: timeline.steps.map(step => ({
          id: `${deposit.id}:${step.chargeId}:${step.date}`,
          chargeId: step.chargeId,
          transactionIds: step.transactionIds,
          date: step.date,
          rate: step.rate,
          principalFlow: formatFinancialAmount(step.principalFlow, currency),
          visibleInterest: formatFinancialAmount(step.visibleInterest, currency),
          revaluation: formatFinancialAmount(step.revaluation, defaultLocalCurrency),
          capitalizedInterest: formatFinancialAmount(step.capitalizedInterest, currency),
          capitalizedInterestLocal: formatFinancialAmount(
            step.capitalizedInterestLocal,
            defaultLocalCurrency,
          ),
          taxCapitalized: formatFinancialAmount(step.taxCapitalized, defaultLocalCurrency),
          taxPaidOut: formatFinancialAmount(step.taxPaidOut, defaultLocalCurrency),
          principalAfter: formatFinancialAmount(step.pAfter, currency),
          localBalanceAfter: formatFinancialAmount(step.lAfter, defaultLocalCurrency),
          source: step.source,
          warnings: step.warnings,
        })),
        yearEnds: timeline.yearEnds.map(yearEnd => ({
          id: `${deposit.id}:year-end:${yearEnd.date}`,
          date: yearEnd.date,
          revaluation: formatFinancialAmount(yearEnd.revaluation, defaultLocalCurrency),
        })),
        unmatchedTaxEvents: timeline.unmatchedTaxEvents.map(row => ({
          id: row.id,
          date: row.date,
          actionTypeDescription: row.actionTypeDescription,
          taxableAmount: formatFinancialAmount(row.taxEventAmount, defaultLocalCurrency),
        })),
      };
    },
    metadata: async (deposit, _, { injector }) => {
      try {
        const [metadata, timeline] = await Promise.all([
          injector.get(BankDepositChargesProvider).getBankDepositMetadataLoader.load(deposit.id),
          injector
            .get(DepositTimelineProvider)
            .depositTimelineLoader.load(deposit.id)
            .catch((e: unknown) => {
              // the timeline is an enrichment: fall back to the plain metadata when it fails
              console.error(`Failed to build timeline for bank deposit ${deposit.id}`, e);
              return null;
            }),
        ]);
        if (!timeline) {
          return metadata;
        }
        // Balance and interest include the interest the bank capitalized into the deposit
        // (bank-account point of view: negative = still held in the deposit)
        return {
          ...metadata,
          currentBalance: -timeline.finalPrincipal,
          totalInterest: timeline.totalInterest,
        };
      } catch (e) {
        throw errorSimplifier(`Error fetching metadata for deposit ${deposit.name}`, e);
      }
    },
  },
  BankDepositMetadata: {
    id: metadata => metadata.id,
    currentBalance: metadata => formatFinancialAmount(metadata.currentBalance),
    totalInterest: metadata => formatFinancialAmount(metadata.totalInterest),
    totalDeposit: metadata => formatFinancialAmount(metadata.totalDeposit),
    // the last movement can close the deposit only once nothing is left in it
    potentialCloseDate: metadata =>
      Math.abs(metadata.currentBalance) < 0.005 ? metadata.potentialCloseDate : null,
    transactions: metadata => metadata.transactionIds,
  },
};
