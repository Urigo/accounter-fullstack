import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { withScraperUploadErrors } from '../helpers/upload-error.helper.js';
import { ScraperAccountSetupProvider } from '../providers/account-setup.provider.js';
import { BankValueDateRestatementsProvider } from '../providers/bank-value-date-restatements.provider.js';
import { IsracardAmexScraperIngestionProvider } from '../providers/isracard-amex-scraper-ingestion.provider.js';
import { LeumiScraperIngestionProvider } from '../providers/leumi-scraper-ingestion.provider.js';
import { OtsarHahayalScraperIngestionProvider } from '../providers/otsar-hahayal-scraper-ingestion.provider.js';
import { PayoneerScraperIngestionProvider } from '../providers/payoneer-scraper-ingestion.provider.js';
import { PoalimScraperIngestionProvider } from '../providers/poalim-scraper-ingestion.provider.js';
import { PoalimSecurityPricesProvider } from '../providers/poalim-security-prices.provider.js';
import { PoalimSwiftStatusProvider } from '../providers/poalim-swift-status.provider.js';
import { PoalimSwiftTransferProvider } from '../providers/poalim-swift-transfer.provider.js';
import { ScrapedRowChargesProvider } from '../providers/scraped-row-charges.provider.js';
import { ScraperIngestionProvider } from '../providers/scraper-ingestion.provider.js';
import type { ScraperIngestionModule } from '../types.js';

export const scraperIngestionResolvers: ScraperIngestionModule.Resolvers = {
  Query: {
    scraperAccountsSetUp: (_, { source, accounts }, { injector }) =>
      injector.get(ScraperAccountSetupProvider).accountsSetUp(source, accounts),

    poalimSecurityPriceTargets: (_, __, { injector }) =>
      injector.get(PoalimSecurityPricesProvider).getPoalimSecurityPriceTargets(),
  },
  Mutation: {
    dismissBankValueDateRestatement: (_, { id }, { injector }) =>
      injector.get(BankValueDateRestatementsProvider).dismiss(id),
    uploadPoalimIlsTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadPoalimIlsTransactions', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimIlsTransactions(transactions),
      ),

    uploadPoalimForeignTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadPoalimForeignTransactions', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimForeignTransactions(transactions),
      ),

    uploadPoalimSwiftTransactions: (_, { swifts }, { injector }) =>
      withScraperUploadErrors('uploadPoalimSwiftTransactions', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimSwiftTransactions(swifts),
      ),

    uploadPoalimForeignTransferBeneficiaries: (_, { beneficiaries }, { injector }) =>
      withScraperUploadErrors('uploadPoalimForeignTransferBeneficiaries', () =>
        injector
          .get(PoalimScraperIngestionProvider)
          .uploadPoalimForeignTransferBeneficiaries(beneficiaries),
      ),
    uploadPoalimForeignTransferOrders: (_, { orders }, { injector }) =>
      withScraperUploadErrors('uploadPoalimForeignTransferOrders', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimForeignTransferOrders(orders),
      ),

    uploadPoalimSecurities: (_, { securities }, { injector }) =>
      withScraperUploadErrors('uploadPoalimSecurities', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimSecurities(securities),
      ),

    uploadPoalimSecuritiesTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadPoalimSecuritiesTransactions', async () => {
        const result = await injector
          .get(PoalimScraperIngestionProvider)
          .uploadPoalimSecuritiesTransactions(transactions);
        // The upload stores the bank's new value dates. Those that reach a built or locked ledger
        // are kept for the charge to show. The rows are stored either way, so a failure here is
        // logged rather than failing an upload that already happened.
        try {
          await injector.get(BankValueDateRestatementsProvider).record(result.changedTransactions);
        } catch (error) {
          // oxlint-disable-next-line no-console
          console.error('Could not record bank value-date restatements', error);
        }
        return result;
      }),

    uploadPoalimSecurityPrices: (_, { prices }, { injector }) =>
      withScraperUploadErrors('uploadPoalimSecurityPrices', () =>
        injector.get(PoalimSecurityPricesProvider).uploadPoalimSecurityPrices(prices),
      ),

    applyPoalimSecurityPriceRestatements: (_, { restatements }, { injector }) =>
      withScraperUploadErrors('applyPoalimSecurityPriceRestatements', () =>
        injector
          .get(PoalimSecurityPricesProvider)
          .applyPoalimSecurityPriceRestatements(restatements),
      ),

    uploadPoalimDepositTaxEvents: (_, { events }, { injector }) =>
      withScraperUploadErrors('uploadPoalimDepositTaxEvents', () =>
        injector.get(PoalimScraperIngestionProvider).uploadPoalimDepositTaxEvents(events),
      ),

    uploadIsracardTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadIsracardTransactions', () =>
        injector.get(IsracardAmexScraperIngestionProvider).uploadIsracardTransactions(transactions),
      ),

    uploadAmexTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadAmexTransactions', () =>
        injector.get(IsracardAmexScraperIngestionProvider).uploadAmexTransactions(transactions),
      ),

    uploadCalTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadCalTransactions', () =>
        injector.get(ScraperIngestionProvider).uploadCalTransactions(transactions),
      ),

    uploadDiscountTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadDiscountTransactions', () =>
        injector.get(ScraperIngestionProvider).uploadDiscountTransactions(transactions),
      ),

    uploadMaxTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadMaxTransactions', () =>
        injector.get(ScraperIngestionProvider).uploadMaxTransactions(transactions),
      ),

    uploadCurrencyRates: (_, { rates }, { injector }) =>
      withScraperUploadErrors('uploadCurrencyRates', () =>
        injector.get(ScraperIngestionProvider).uploadCurrencyRates(rates),
      ),

    uploadOtsarHahayalIlsTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadOtsarHahayalIlsTransactions', () =>
        injector
          .get(OtsarHahayalScraperIngestionProvider)
          .uploadOtsarHahayalIlsTransactions(transactions),
      ),

    uploadOtsarHahayalForeignTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadOtsarHahayalForeignTransactions', () =>
        injector
          .get(OtsarHahayalScraperIngestionProvider)
          .uploadOtsarHahayalForeignTransactions(transactions),
      ),

    uploadOtsarHahayalCreditCardTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadOtsarHahayalCreditCardTransactions', () =>
        injector
          .get(OtsarHahayalScraperIngestionProvider)
          .uploadOtsarHahayalCreditCardTransactions(transactions),
      ),

    applyOtsarHahayalCreditCardRestatements: (_, { restatements }, { injector }) =>
      withScraperUploadErrors('applyOtsarHahayalCreditCardRestatements', () =>
        // One transaction for the source updates and the approval reset: if any step fails, nothing
        // is committed, so a retry still finds the restatements and re-flags their charges.
        injector.get(TenantAwareDBClient).transaction(async client => {
          const { restatedChargeIds, ...result } = await injector
            .get(OtsarHahayalScraperIngestionProvider)
            .applyOtsarHahayalCreditCardRestatements(restatements, client);
          // A restatement rewrites an existing transaction (date, description): re-flag its charge.
          await degradeChargesAccountantApproval(injector, restatedChargeIds);
          return result;
        }),
      ),

    uploadLeumiIlsTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadLeumiIlsTransactions', () =>
        injector.get(LeumiScraperIngestionProvider).uploadLeumiIlsTransactions(transactions),
      ),

    uploadLeumiForeignTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadLeumiForeignTransactions', () =>
        injector.get(LeumiScraperIngestionProvider).uploadLeumiForeignTransactions(transactions),
      ),

    uploadLeumiCreditCardTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadLeumiCreditCardTransactions', () =>
        injector.get(LeumiScraperIngestionProvider).uploadLeumiCreditCardTransactions(transactions),
      ),

    uploadPayoneerTransactions: (_, { transactions }, { injector }) =>
      withScraperUploadErrors('uploadPayoneerTransactions', () =>
        injector.get(PayoneerScraperIngestionProvider).uploadPayoneerTransactions(transactions),
      ),
  },
  InsertedTransactionSummary: {
    chargeId: (row, _, { injector }) =>
      injector.get(ScrapedRowChargesProvider).getChargeIdByScrapedRowIdLoader.load(row.id),
  },
  ChangedTransaction: {
    chargeId: (row, _, { injector }) =>
      injector.get(ScrapedRowChargesProvider).getChargeIdByScrapedRowIdLoader.load(row.id),
    valueDateRestatement: (row, _, { injector }) =>
      injector.get(BankValueDateRestatementsProvider).assess(row),
  },
  CommonTransaction: {
    swiftStatus: (transactionId, _, { injector }) =>
      injector.get(PoalimSwiftStatusProvider).getByTransactionIdLoader.load(transactionId),
    swiftTransfer: (transactionId, _, { injector }) =>
      injector.get(PoalimSwiftTransferProvider).getByTransactionIdLoader.load(transactionId),
  },
  ConversionTransaction: {
    swiftStatus: (transactionId, _, { injector }) =>
      injector.get(PoalimSwiftStatusProvider).getByTransactionIdLoader.load(transactionId),
    swiftTransfer: (transactionId, _, { injector }) =>
      injector.get(PoalimSwiftTransferProvider).getByTransactionIdLoader.load(transactionId),
  },
  ChargeMetadata: {
    bankValueDateRestatements: async (charge, _, { injector }) => {
      const rows = await injector
        .get(BankValueDateRestatementsProvider)
        .getOpenByChargeIdLoader.load(charge.id);
      return rows.map(row => ({
        id: row.id,
        sourceRowId: row.source_row_id,
        oldValueDate: row.old_value_date,
        newValueDate: row.new_value_date,
        ledgerBuilt: row.ledger_built,
        inLockedPeriod: row.in_locked_period,
        detectedAt: row.detected_at,
      }));
    },
  },
};
