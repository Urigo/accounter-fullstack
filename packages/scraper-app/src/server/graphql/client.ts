import { GraphQLClient } from 'graphql-request';
import type {
  HapoalimForeignTransactionsBusiness,
  HapoalimForeignTransactionsPersonal,
  HapoalimForeignTransferBeneficiaries,
  HapoalimILSTransactions,
  IsracardCardsTransactionsList,
} from '@accounter/modern-poalim-scraper';
import type {
  ApplyOtsarHahayalCreditCardRestatementsMutation,
  OtsarHahayalCreditCardRestatementInput,
  ScraperAccountInput,
  ScraperAccountSource,
  ScraperAccountsSetUpQuery,
  UploadOtsarHahayalCreditCardTransactionsMutation,
  UploadPoalimIlsTransactionsMutation,
} from '../gql/index.js';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
import type { CurrencyRatesPayload } from '../payload-schemas/currency-rates.schema.js';
import type { DiscountPayload } from '../payload-schemas/discount.schema.js';
import type { MaxPayload } from '../payload-schemas/max.schema.js';
import type { PoalimDepositsTaxEventsPayload } from '../payload-schemas/poalim-deposits-tax-events.schema.js';
import type { PoalimSecuritiesInfoPayload } from '../payload-schemas/poalim-securities-info.schema.js';
import type { PoalimSecuritiesTransactionsPayload } from '../payload-schemas/poalim-securities-transactions.schema.js';
import type { LeumiCreditCardData, LeumiForeignData, LeumiIlsData } from '../scrapers/leumi.js';
import type {
  ForeignAccountData,
  OtsarHahayalCreditCardData,
  OtsarHahayalIlsData,
} from '../scrapers/otsar-hahayal.js';
import type { PayoneerData } from '../scrapers/payoneer.js';
import type { DecoratedSwiftTransactions, DecoratedTransferOrders } from '../scrapers/poalim.js';
import {
  amexVars,
  APPLY_OTSAR_CREDITCARD_RESTATEMENTS,
  calVars,
  currencyRatesVars,
  discountVars,
  isracardVars,
  leumiCreditCardVars,
  leumiForeignVars,
  leumiIlsVars,
  maxVars,
  otsarCreditCardVars,
  otsarForeignVars,
  otsarIlsVars,
  payoneerVars,
  poalimDepositTaxEventsVars,
  poalimForeignVars,
  poalimIlsVars,
  poalimSecuritiesInfoVars,
  poalimSecuritiesTransactionsVars,
  poalimSwiftVars,
  poalimTransferBeneficiariesVars,
  poalimTransferOrdersVars,
  SCRAPER_ACCOUNTS_SET_UP,
  UPLOAD_AMEX,
  UPLOAD_CAL,
  UPLOAD_CURRENCY_RATES,
  UPLOAD_DISCOUNT,
  UPLOAD_ISRACARD,
  UPLOAD_LEUMI_CREDITCARD,
  UPLOAD_LEUMI_FOREIGN,
  UPLOAD_LEUMI_ILS,
  UPLOAD_MAX,
  UPLOAD_OTSAR_CREDITCARD,
  UPLOAD_OTSAR_FOREIGN,
  UPLOAD_OTSAR_ILS,
  UPLOAD_PAYONEER,
  UPLOAD_POALIM_DEPOSIT_TAX_EVENTS,
  UPLOAD_POALIM_FOREIGN,
  UPLOAD_POALIM_ILS,
  UPLOAD_POALIM_SECURITIES,
  UPLOAD_POALIM_SECURITIES_TRANSACTIONS,
  UPLOAD_POALIM_SWIFT,
  UPLOAD_POALIM_TRANSFER_BENEFICIARIES,
  UPLOAD_POALIM_TRANSFER_ORDERS,
} from './mutations.js';
import { toUploadError } from './upload-error.js';

type GqlResponse<K extends string> = Record<K, ScraperUploadResult>;

function extractResult<K extends string>(data: GqlResponse<K>, key: K): ScraperUploadResult {
  const result = data[key];
  if (!result) throw new Error(`GraphQL response missing field: ${key}`);
  return result;
}

type ScraperUploadResult = UploadPoalimIlsTransactionsMutation['uploadPoalimIlsTransactions'];
type InsertedTransactionSummary = ScraperUploadResult['insertedTransactions'][number];
type ChangedTransaction = ScraperUploadResult['changedTransactions'][number];

type OtsarCreditCardUploadResult =
  UploadOtsarHahayalCreditCardTransactionsMutation['uploadOtsarHahayalCreditCardTransactions'];

/**
 * A deal the bank restated: the server paired it with the stored row it replaces and holds it
 * back until the user decides. `restatement` is what `applyOtsarCreditCardRestatements` takes.
 */
export type PendingRestatement = {
  id: string;
  changedFields: ChangedTransaction['changedFields'];
  restatement: OtsarHahayalCreditCardRestatementInput;
};

export type { ScraperUploadResult, InsertedTransactionSummary, ChangedTransaction };

export function createUploadClient(serverUrl: string, apiKey: string) {
  const gql = new GraphQLClient(serverUrl, {
    headers: { 'X-API-Key': apiKey },
  });

  async function request<K extends string>(
    doc: string,
    vars: Record<string, unknown>,
    key: K,
  ): Promise<ScraperUploadResult> {
    let data: GqlResponse<K>;
    try {
      data = await gql.request<GqlResponse<K>>(doc, vars);
    } catch (error) {
      throw toUploadError(error, key, serverUrl);
    }
    return extractResult(data, key);
  }

  return {
    /**
     * Which of the given accounts an upload from `source` would be refused for, and why, asked
     * before fetching their transactions. The server checks them as that source's uploads do.
     */
    async accountsSetUp(
      source: ScraperAccountSource,
      accounts: ScraperAccountInput[],
    ): Promise<ScraperAccountsSetUpQuery['scraperAccountsSetUp']> {
      try {
        const data = await gql.request<ScraperAccountsSetUpQuery>(SCRAPER_ACCOUNTS_SET_UP, {
          source,
          accounts,
        });
        return data.scraperAccountsSetUp;
      } catch (error) {
        throw toUploadError(error, 'scraperAccountsSetUp', serverUrl);
      }
    },

    async uploadPoalimIls(payload: HapoalimILSTransactions): Promise<ScraperUploadResult> {
      return request(UPLOAD_POALIM_ILS, poalimIlsVars(payload), 'uploadPoalimIlsTransactions');
    },

    async uploadPoalimForeign(
      payload: HapoalimForeignTransactionsPersonal | HapoalimForeignTransactionsBusiness,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_FOREIGN,
        poalimForeignVars(payload, bankAccount),
        'uploadPoalimForeignTransactions',
      );
    },

    async uploadPoalimSwift(
      payload: DecoratedSwiftTransactions,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_SWIFT,
        poalimSwiftVars(payload, bankAccount),
        'uploadPoalimSwiftTransactions',
      );
    },

    async uploadPoalimTransferOrders(
      payload: DecoratedTransferOrders,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_TRANSFER_ORDERS,
        poalimTransferOrdersVars(payload, bankAccount),
        'uploadPoalimForeignTransferOrders',
      );
    },

    async uploadPoalimTransferBeneficiaries(
      payload: HapoalimForeignTransferBeneficiaries,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_TRANSFER_BENEFICIARIES,
        poalimTransferBeneficiariesVars(payload, bankAccount),
        'uploadPoalimForeignTransferBeneficiaries',
      );
    },

    async uploadPoalimSecuritiesInfo(
      payload: PoalimSecuritiesInfoPayload,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_SECURITIES,
        poalimSecuritiesInfoVars(payload, bankAccount),
        'uploadPoalimSecurities',
      );
    },

    async uploadPoalimSecuritiesTransactions(
      payload: PoalimSecuritiesTransactionsPayload,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_SECURITIES_TRANSACTIONS,
        poalimSecuritiesTransactionsVars(payload, bankAccount),
        'uploadPoalimSecuritiesTransactions',
      );
    },

    async uploadPoalimDepositTaxEvents(
      payload: PoalimDepositsTaxEventsPayload,
      bankAccount: { bankNumber: number; branchNumber: number; accountNumber: number },
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_POALIM_DEPOSIT_TAX_EVENTS,
        poalimDepositTaxEventsVars(payload, bankAccount),
        'uploadPoalimDepositTaxEvents',
      );
    },

    async uploadIsracard(payloads: IsracardCardsTransactionsList[]): Promise<ScraperUploadResult> {
      return request(UPLOAD_ISRACARD, isracardVars(payloads), 'uploadIsracardTransactions');
    },

    async uploadAmex(payloads: IsracardCardsTransactionsList[]): Promise<ScraperUploadResult> {
      return request(UPLOAD_AMEX, amexVars(payloads), 'uploadAmexTransactions');
    },

    async uploadCal(payload: CalPayload): Promise<ScraperUploadResult> {
      return request(UPLOAD_CAL, calVars(payload), 'uploadCalTransactions');
    },

    async uploadDiscount(payload: DiscountPayload): Promise<ScraperUploadResult> {
      return request(UPLOAD_DISCOUNT, discountVars(payload), 'uploadDiscountTransactions');
    },

    async uploadMax(payload: MaxPayload): Promise<ScraperUploadResult> {
      return request(UPLOAD_MAX, maxVars(payload), 'uploadMaxTransactions');
    },

    async uploadCurrencyRates(payload: CurrencyRatesPayload): Promise<ScraperUploadResult> {
      return request(UPLOAD_CURRENCY_RATES, currencyRatesVars(payload), 'uploadCurrencyRates');
    },

    async uploadOtsarIls(ilsData: OtsarHahayalIlsData[]): Promise<ScraperUploadResult> {
      return request(UPLOAD_OTSAR_ILS, otsarIlsVars(ilsData), 'uploadOtsarHahayalIlsTransactions');
    },

    async uploadOtsarForeign(foreignData: ForeignAccountData[]): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_OTSAR_FOREIGN,
        otsarForeignVars(foreignData),
        'uploadOtsarHahayalForeignTransactions',
      );
    },

    /**
     * Restated deals are neither inserted nor applied: they come back in `pendingRestatements`,
     * each with the uploaded transaction it pairs with, for the user to approve or skip.
     */
    async uploadOtsarCreditCard(
      creditCardData: OtsarHahayalCreditCardData[],
    ): Promise<ScraperUploadResult & { pendingRestatements: PendingRestatement[] }> {
      const key = 'uploadOtsarHahayalCreditCardTransactions';
      const vars = otsarCreditCardVars(creditCardData);
      let data: UploadOtsarHahayalCreditCardTransactionsMutation;
      try {
        data = await gql.request<UploadOtsarHahayalCreditCardTransactionsMutation>(
          UPLOAD_OTSAR_CREDITCARD,
          vars,
        );
      } catch (error) {
        throw toUploadError(error, key, serverUrl);
      }
      const result: OtsarCreditCardUploadResult | undefined = data[key];
      if (!result) throw new Error(`GraphQL response missing field: ${key}`);
      const { pendingRestatements, ...rest } = result;
      return {
        ...rest,
        pendingRestatements: (pendingRestatements ?? []).map(p => {
          const transaction = vars.transactions[p.incomingIndex];
          if (!transaction)
            throw new Error(
              `${key}: restatement ${p.id} points at transaction ${p.incomingIndex}, which wasn't uploaded`,
            );
          return {
            id: p.id,
            changedFields: p.changedFields,
            restatement: { storedId: p.id, transaction },
          };
        }),
      };
    },

    async applyOtsarCreditCardRestatements(
      restatements: OtsarHahayalCreditCardRestatementInput[],
    ): Promise<ScraperUploadResult> {
      const key = 'applyOtsarHahayalCreditCardRestatements';
      let data: ApplyOtsarHahayalCreditCardRestatementsMutation;
      try {
        data = await gql.request<ApplyOtsarHahayalCreditCardRestatementsMutation>(
          APPLY_OTSAR_CREDITCARD_RESTATEMENTS,
          { restatements },
        );
      } catch (error) {
        throw toUploadError(error, key, serverUrl);
      }
      return extractResult(data, key);
    },

    async uploadLeumiIls(ilsData: LeumiIlsData[]): Promise<ScraperUploadResult> {
      return request(UPLOAD_LEUMI_ILS, leumiIlsVars(ilsData), 'uploadLeumiIlsTransactions');
    },

    async uploadLeumiForeign(foreignData: LeumiForeignData[]): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_LEUMI_FOREIGN,
        leumiForeignVars(foreignData),
        'uploadLeumiForeignTransactions',
      );
    },

    async uploadLeumiCreditCard(
      creditCardData: LeumiCreditCardData[],
    ): Promise<ScraperUploadResult> {
      return request(
        UPLOAD_LEUMI_CREDITCARD,
        leumiCreditCardVars(creditCardData),
        'uploadLeumiCreditCardTransactions',
      );
    },

    async uploadPayoneer(data: PayoneerData): Promise<ScraperUploadResult> {
      return request(UPLOAD_PAYONEER, payoneerVars(data), 'uploadPayoneerTransactions');
    },
  };
}

export type UploadClient = ReturnType<typeof createUploadClient>;
