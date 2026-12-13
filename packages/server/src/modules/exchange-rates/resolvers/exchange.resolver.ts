import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import { Currency } from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import {
  getChargeDocumentsMeta,
  getChargeLedgerMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  defineConversionBaseAndQuote,
  getFiatExchangeRate,
  orientReportedRate,
} from '../helpers/exchange.helper.js';
import { ExchangeRatesSyncProvider } from '../providers/exchange-rates-sync.provider.js';
import { ExchangeProvider } from '../providers/exchange.provider.js';
import { FiatExchangeProvider } from '../providers/fiat-exchange.provider.js';
import type { ExchangeRatesModule } from '../types.js';
import { commonTransactionFields } from './common.js';

const { log } = getLogger(import.meta.url);

/**
 * The base and quote transactions of a conversion charge, or null when its transactions don't
 * make a valid conversion (too few, several on one side, mismatched dates...). The rate fields
 * are nullable and only shown as extra info, so a malformed charge must not fail the query: the
 * charge's ledger validation already reports the problem among the charge's errors.
 */
async function getConversionBaseAndQuote(chargeId: string, injector: Injector) {
  const transactions = await injector
    .get(TransactionsProvider)
    .transactionsByChargeIDLoader.load(chargeId);
  try {
    return defineConversionBaseAndQuote(transactions ?? []);
  } catch {
    return null;
  }
}

export const exchangeResolvers: ExchangeRatesModule.Resolvers = {
  Query: {
    exchangeRates: async (_, { date }) => {
      if (!date) {
        throw new GraphQLError('Date is required');
      }
      return date as TimelessDateString;
    },
    missingExchangeRates: async (_, { fromDate, toDate }, { injector }) => {
      if (fromDate > toDate) {
        throw new GraphQLError('fromDate must not be after toDate');
      }
      return injector
        .get(FiatExchangeProvider)
        .getMissingRates(fromDate as TimelessDateString, toDate as TimelessDateString);
    },
  },
  Mutation: {
    syncExchangeRates: async (_, { full }, { injector }) => {
      // Exchange rates are global reference data, so tenant roles must not trigger writes
      await injector.get(SuperAdminProvider).requireSuperAdmin();
      try {
        const result = await injector.get(ExchangeRatesSyncProvider).sync({ full: !!full });
        return {
          ...result,
          revisions: result.revisions.map(revision => ({
            ...revision,
            previousRate: Number(revision.previousRate),
            rate: Number(revision.rate),
          })),
          // deprecated fields of the earlier per-column sync
          updated: 0,
          conflicts: [],
        };
      } catch (error) {
        console.error('Error syncing exchange rates', error);
        // super-admin only, so the underlying cause (e.g. BOI unreachable from this host) is safe to surface
        throw new GraphQLError(`Error syncing exchange rates: ${(error as Error).message}`);
      }
    },
  },
  ExchangeRates: {
    usd: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Usd),
    gbp: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Gbp),
    eur: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Eur),
    cad: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Cad),
    jpy: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Jpy),
    aud: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Aud),
    sek: async (timelessDate, _, { injector }) =>
      getFiatExchangeRate(injector, timelessDate, Currency.Sek),
    ils: () => {
      return 1;
    },
    grt: async (timelessDate, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const exchangeRates = await injector
        .get(ExchangeProvider)
        .getExchangeRates(Currency.Grt, defaultLocalCurrency, timelessDate);
      if (!exchangeRates) {
        return null;
      }
      return typeof exchangeRates === 'string' ? parseFloat(exchangeRates) : exchangeRates;
    },
    eth: async (timelessDate, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const exchangeRates = await injector
        .get(ExchangeProvider)
        .getExchangeRates(Currency.Eth, defaultLocalCurrency, timelessDate);
      if (!exchangeRates) {
        return null;
      }
      return typeof exchangeRates === 'string' ? parseFloat(exchangeRates) : exchangeRates;
    },
    usdc: async (timelessDate, _, { injector }) => {
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      const exchangeRates = await injector
        .get(ExchangeProvider)
        .getExchangeRates(Currency.Usdc, defaultLocalCurrency, timelessDate);
      if (!exchangeRates) {
        return null;
      }
      return typeof exchangeRates === 'string' ? parseFloat(exchangeRates) : exchangeRates;
    },
    date: timelessDate => timelessDate,
  },
  FinancialCharge: {
    exchangeRates: async (DbCharge, _, { injector }) => {
      const [{ transactionsMinDebitDate }, { ledgerMinInvoiceDate }, { documentsMinDate }] =
        await Promise.all([
          getChargeTransactionsMeta(DbCharge, injector),
          getChargeLedgerMeta(DbCharge, injector),
          getChargeDocumentsMeta(DbCharge, injector),
        ]);

      const ratesDate = transactionsMinDebitDate || documentsMinDate || ledgerMinInvoiceDate;

      if (!ratesDate) {
        return null;
      }

      return ratesDate;
    },
  },
  ConversionCharge: {
    officialRate: async (dbCharge, _, { injector }) => {
      const conversion = await getConversionBaseAndQuote(dbCharge.id, injector);
      if (!conversion) {
        return null;
      }
      const { baseTransaction, quoteTransaction } = conversion;

      const baseCurrency = formatCurrency(baseTransaction.currency);
      const quoteCurrency = formatCurrency(quoteTransaction.currency);
      const date =
        baseTransaction.debit_timestamp ||
        quoteTransaction.debit_timestamp ||
        baseTransaction.debit_date_override ||
        baseTransaction.debit_date;

      const rate = await injector
        .get(ExchangeProvider)
        .getExchangeRates(baseCurrency, quoteCurrency, date);

      return {
        from: baseCurrency,
        to: quoteCurrency,
        rate,
      };
    },
    eventRate: async (dbCharge, _, { injector }) => {
      const conversion = await getConversionBaseAndQuote(dbCharge.id, injector);
      if (!conversion) {
        return null;
      }
      const { baseTransaction, quoteTransaction } = conversion;

      const baseCurrency = formatCurrency(baseTransaction.currency);
      const quoteCurrency = formatCurrency(quoteTransaction.currency);

      let rate: number | undefined = undefined;
      for (const transaction of [baseTransaction, quoteTransaction]) {
        if (transaction.currency_rate && transaction.currency_rate !== '0') {
          const transactionRate = Number(transaction.currency_rate);
          if (rate && rate !== transactionRate) {
            throw new GraphQLError(`Multiple rates found for charge ID="${dbCharge.id}"`);
          }
          rate = transactionRate;
        }
      }

      if (!rate) {
        log('info', 'conversion-rate-missing', { chargeId: dbCharge.id });
        return null;
      }

      return {
        from: baseCurrency,
        to: quoteCurrency,
        // the bank reports the pair's rate the same way for both directions; officialRate is
        // from the currency sold to the currency bought, and this has to compare with it
        rate: orientReportedRate(
          rate,
          Number(baseTransaction.amount),
          Number(quoteTransaction.amount),
        ),
      };
    },
  },
  CommonTransaction: {
    ...commonTransactionFields,
  },
  ConversionTransaction: {
    ...commonTransactionFields,
  },
};
