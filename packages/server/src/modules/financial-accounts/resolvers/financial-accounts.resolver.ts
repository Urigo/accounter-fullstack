import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { formatCurrency, formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { Writeable } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { FinancialAccountsTaxCategoriesProvider } from '../providers/financial-accounts-tax-categories.provider.js';
import { FinancialAccountsProvider } from '../providers/financial-accounts.provider.js';
import { FinancialBankAccountsProvider } from '../providers/financial-bank-accounts.provider.js';
import { FinancialCreditCardAccountsProvider } from '../providers/financial-credit-card-accounts.provider.js';
import type {
  FinancialAccountsModule,
  IInsertFinancialAccountsParams,
  IInsertFinancialAccountTaxCategoriesParams,
  IUpdateFinancialAccountParams,
} from '../types.js';
import {
  commonFinancialAccountFields,
  commonFinancialEntityFields,
  commonTransactionFields,
} from './common.js';

/** The card's configured settlement account, when it is a bank account */
async function getSettlementAccount(injector: Injector, cardAccountId: string) {
  const cardAccount = await injector
    .get(FinancialCreditCardAccountsProvider)
    .getCreditCardAccountByIdLoader.load(cardAccountId);
  if (!cardAccount?.settlement_account_id) {
    return null;
  }
  const settlementAccount = await injector
    .get(FinancialAccountsProvider)
    .getFinancialAccountByAccountIDLoader.load(cardAccount.settlement_account_id);
  return settlementAccount?.type === 'BANK_ACCOUNT' ? settlementAccount : null;
}

/**
 * The bank account suggested from the card's link history, with the number of links behind it:
 * only for a card without a settlement account.
 */
async function getSettlementAccountSuggestion(injector: Injector, cardAccountId: string) {
  if (await getSettlementAccount(injector, cardAccountId)) {
    return null;
  }
  const suggestion = await injector
    .get(FinancialCreditCardAccountsProvider)
    .getSettlementAccountSuggestionByCardIdLoader.load(cardAccountId);
  if (!suggestion) {
    return null;
  }
  const account = await injector
    .get(FinancialAccountsProvider)
    .getFinancialAccountByAccountIDLoader.load(suggestion.bankAccountId);
  return account?.type === 'BANK_ACCOUNT' ? { account, linksCount: suggestion.linksCount } : null;
}

/**
 * A card's settlement account must be a bank account of the card's own tenant. Throws a
 * user-facing error otherwise.
 */
async function validateSettlementAccount(
  injector: Injector,
  params: {
    accountType: string | null | undefined;
    cardOwnerId: string;
    settlementAccountId: string;
  },
) {
  if (params.accountType !== 'CREDIT_CARD') {
    throw new GraphQLError('Only credit card accounts can have a settlement account');
  }
  const [settlementAccount] = await injector
    .get(FinancialCreditCardAccountsProvider)
    .getFinancialAccountsOwnership([params.settlementAccountId]);
  if (!settlementAccount || settlementAccount.owner_id !== params.cardOwnerId) {
    throw new GraphQLError(`Settlement account ID="${params.settlementAccountId}" not found`);
  }
  if (settlementAccount.type !== 'BANK_ACCOUNT') {
    throw new GraphQLError('The settlement account must be a bank account');
  }
}

/**
 * The sources `getLatestAccountBalances` labels its branches with. The query
 * returns the label as text, so it is checked here rather than cast: a branch
 * added to the query without its enum value fails loudly.
 */
const BALANCE_SOURCES = [
  'POALIM_ILS',
  'POALIM_FOREIGN',
  'BANK_DISCOUNT',
  'OTSAR_HAHAYAL_ILS',
  'OTSAR_HAHAYAL_FOREIGN',
] as const satisfies readonly FinancialAccountsModule.FinancialAccountBalanceSource[];

function balanceSource(source: string): (typeof BALANCE_SOURCES)[number] {
  const known = BALANCE_SOURCES.find(candidate => candidate === source);
  if (!known) {
    throw new GraphQLError(`Unknown financial account balance source: ${source}`);
  }
  return known;
}

export const financialAccountsResolvers: FinancialAccountsModule.Resolvers = {
  Query: {
    allFinancialAccounts: async (_, __, { injector }) => {
      return injector.get(FinancialAccountsProvider).getAllFinancialAccounts();
    },
    financialAccountsByOwner: async (_, { ownerId }, { injector }) => {
      return injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountsByOwnerIdLoader.load(ownerId);
    },
    financialAccount: async (_, { id }, { injector }) => {
      return injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountByAccountIDLoader.load(id)
        .then(account => {
          if (!account) {
            throw new GraphQLError('Financial account not found');
          }
          return account;
        });
    },
    financialAccountBalances: async (_, { accountIds, ownerIds, asOfDate }, { injector }) => {
      return injector
        .get(FinancialAccountsProvider)
        .getLatestAccountBalances({ accountIds, ownerIds, asOfDate });
    },
  },
  FinancialAccountBalance: {
    id: row => `${row.account_id}:${row.currency}`,
    account: async (row, _, { injector }) => {
      const account = await injector
        .get(FinancialAccountsProvider)
        .getFinancialAccountByAccountIDLoader.load(row.account_id);
      if (!account) {
        throw new GraphQLError(`Financial account ${row.account_id} not found`);
      }
      return account;
    },
    currency: row => formatCurrency(row.currency),
    balance: row => formatFinancialAmount(row.balance, row.currency),
    source: row => balanceSource(row.source),
    asOfDate: row => row.event_date,
    valueDate: row => row.debit_date,
    transactionId: row => row.transaction_id,
    ownerId: row => row.owner_id,
  },
  Mutation: {
    deleteFinancialAccount: async (_, { id }, { injector }) => {
      return injector
        .get(FinancialAccountsProvider)
        .deleteFinancialAccount({ financialAccountId: id })
        .then(() => true);
    },
    createFinancialAccount: async (_, { input }, { injector }) => {
      if (input.settlementAccountId) {
        await validateSettlementAccount(injector, {
          accountType: input.type,
          cardOwnerId: input.ownerId,
          settlementAccountId: input.settlementAccountId,
        });
      }

      // A bank account is read together with its bank details, so one saved without them
      // cannot be listed, edited or deleted afterwards. Refuse it before anything is stored.
      if (
        input.type === 'BANK_ACCOUNT' &&
        (input.bankAccountDetails?.bankNumber == null ||
          input.bankAccountDetails?.branchNumber == null)
      ) {
        throw new GraphQLError('A bank account needs a bank number and a branch number', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }

      try {
        const bankAccount: IInsertFinancialAccountsParams['bankAccounts'][number] = {
          accountNumber: input.number,
          name: input.name,
          privateBusiness: input.privateOrBusiness,
          ownerId: input.ownerId,
          type: input.type,
        };
        const details = input.bankAccountDetails;
        // One transaction: an account whose bank details or tax categories failed to save would
        // otherwise stay behind half-made (a bank account without details cannot even be listed).
        return await injector.get(TenantAwareDBClient).transaction(async client => {
          const [account] = await injector
            .get(FinancialAccountsProvider)
            .insertFinancialAccounts({ bankAccounts: [bankAccount] }, client);

          if (details && Object.values(details).some(v => v != null)) {
            await injector.get(FinancialBankAccountsProvider).insertBankAccounts(
              {
                bankAccounts: [
                  {
                    id: account.id,
                    ownerId: input.ownerId,
                    bankNumber: details.bankNumber,
                    branchNumber: details.branchNumber,
                    iban: details.iban,
                    swiftCode: details.swiftCode,
                    extendedBankNumber: details.extendedBankNumber,
                    partyPreferredIndication: details.partyPreferredIndication,
                    partyAccountInvolvementCode: details.partyAccountInvolvementCode,
                    accountDealDate: details.accountDealDate,
                    accountUpdateDate: details.accountUpdateDate,
                    metegDoarNet: details.metegDoarNet,
                    kodHarshaatPeilut: details.kodHarshaatPeilut,
                    accountClosingReasonCode: details.accountClosingReasonCode,
                    accountAgreementOpeningDate: details.accountAgreementOpeningDate,
                    serviceAuthorizationDesc: details.serviceAuthorizationDesc,
                    branchTypeCode: details.branchTypeCode,
                    mymailEntitlementSwitch: details.mymailEntitlementSwitch,
                    productLabel: details.productLabel,
                  },
                ],
              },
              client,
            );
          }

          if (input.settlementAccountId) {
            await injector.get(FinancialCreditCardAccountsProvider).setSettlementAccount(
              {
                cardAccountId: account.id,
                ownerId: account.owner_id,
                settlementAccountId: input.settlementAccountId,
              },
              client,
            );
          }

          if (input.currencies && input.currencies.length > 0) {
            await injector
              .get(FinancialAccountsTaxCategoriesProvider)
              .insertFinancialAccountTaxCategories(
                {
                  financialAccountsTaxCategories: input.currencies.map(c => ({
                    ownerId: input.ownerId,
                    financialAccountId: account.id,
                    currency: c.currency,
                    taxCategoryId: c.taxCategoryId,
                    nonTradableTaxCategoryId: c.nonTradableTaxCategoryId ?? null,
                  })),
                },
                client,
              );
          }

          return account;
        });
      } catch (error) {
        const message = 'Failed to create financial account';
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
    updateFinancialAccount: async (_, { id, fields }, { injector }) => {
      // undefined leaves the settlement account as is, null clears it
      if (fields.settlementAccountId !== undefined) {
        const [current] = await injector
          .get(FinancialCreditCardAccountsProvider)
          .getFinancialAccountsOwnership([id]);
        if (!current) {
          throw new GraphQLError(`Financial account ID="${id}" not found`);
        }
        const accountType = fields.type ?? current.type;
        if (fields.settlementAccountId) {
          await validateSettlementAccount(injector, {
            accountType,
            cardOwnerId: current.owner_id,
            settlementAccountId: fields.settlementAccountId,
          });
        } else if (accountType !== 'CREDIT_CARD') {
          throw new GraphQLError('Only credit card accounts can have a settlement account');
        }
      }
      try {
        const updatedAccount: IUpdateFinancialAccountParams = {
          financialAccountId: id,
          accountNumber: fields.number,
          ownerId: fields.ownerId,
          privateBusiness: fields.privateOrBusiness,
          type: fields.type,
        };
        const account = await injector
          .get(FinancialAccountsProvider)
          .updateFinancialAccount(updatedAccount);
        // The owned bank-account rows carry the account's number and owner, which this can change.
        injector.get(FinancialBankAccountsProvider).invalidateById(id);

        if (
          fields.bankAccountDetails &&
          Object.values(fields.bankAccountDetails).some(v => v != null)
        ) {
          await injector.get(FinancialBankAccountsProvider).updateBankAccount({
            bankAccountId: id,
            accountAgreementOpeningDate: fields.bankAccountDetails.accountAgreementOpeningDate,
            accountClosingReasonCode: fields.bankAccountDetails.accountClosingReasonCode,
            accountDealDate: fields.bankAccountDetails.accountDealDate,
            accountUpdateDate: fields.bankAccountDetails.accountUpdateDate,
            bankNumber: fields.bankAccountDetails.bankNumber,
            branchNumber: fields.bankAccountDetails.branchNumber,
            branchTypeCode: fields.bankAccountDetails.branchTypeCode,
            extendedBankNumber: fields.bankAccountDetails.extendedBankNumber,
            iban: fields.bankAccountDetails.iban,
            swiftCode: fields.bankAccountDetails.swiftCode,
            kodHarshaatPeilut: fields.bankAccountDetails.kodHarshaatPeilut,
            metegDoarNet: fields.bankAccountDetails.metegDoarNet,
            mymailEntitlementSwitch: fields.bankAccountDetails.mymailEntitlementSwitch,
            partyAccountInvolvementCode: fields.bankAccountDetails.partyAccountInvolvementCode,
            partyPreferredIndication: fields.bankAccountDetails.partyPreferredIndication,
            productLabel: fields.bankAccountDetails.productLabel,
            serviceAuthorizationDesc: fields.bankAccountDetails.serviceAuthorizationDesc,
          });
        }

        if (fields.settlementAccountId !== undefined) {
          await injector.get(FinancialCreditCardAccountsProvider).setSettlementAccount({
            cardAccountId: account.id,
            ownerId: account.owner_id,
            settlementAccountId: fields.settlementAccountId,
          });
        }

        if (fields.currencies && fields.currencies.length > 0) {
          const currentTaxCategories = await injector
            .get(FinancialAccountsTaxCategoriesProvider)
            .getFinancialAccountTaxCategoriesByFinancialAccountIdLoader.load(account.id);

          if (currentTaxCategories.length > 0) {
            const updateTaxCategories: Promise<unknown>[] = [];

            // check for tax categories to delete - those that exist currently but are not included in the input
            const taxCategoriesToDelete = currentTaxCategories.filter(
              ctc =>
                !fields.currencies!.some(
                  inputTaxCategory => inputTaxCategory.currency === ctc.currency,
                ),
            );
            if (taxCategoriesToDelete.length > 0) {
              updateTaxCategories.push(
                injector
                  .get(FinancialAccountsTaxCategoriesProvider)
                  .deleteFinancialAccountTaxCategories({
                    financialAccountId: account.id,
                    currencies: taxCategoriesToDelete.map(tc => tc.currency),
                  }),
              );
            }

            const taxCategoriesToInsert: Writeable<
              IInsertFinancialAccountTaxCategoriesParams['financialAccountsTaxCategories']
            > = [];
            fields.currencies.map(inputTaxCategory => {
              const currentTaxCategory = currentTaxCategories.find(
                ctc => ctc.currency === inputTaxCategory.currency,
              );
              if (currentTaxCategory) {
                if (currentTaxCategory.tax_category_id !== inputTaxCategory.taxCategoryId) {
                  // tax category changed for this currency, update it
                }
                updateTaxCategories.push(
                  injector
                    .get(FinancialAccountsTaxCategoriesProvider)
                    .updateFinancialAccountTaxCategory({
                      financialAccountId: account.id,
                      currency: inputTaxCategory.currency,
                      taxCategoryId: inputTaxCategory.taxCategoryId,
                      nonTradableTaxCategoryId:
                        inputTaxCategory.nonTradableTaxCategoryId === undefined
                          ? currentTaxCategory.non_tradable_tax_category_id
                          : inputTaxCategory.nonTradableTaxCategoryId,
                    }),
                );
              } else {
                // new tax category for this account, insert it
                taxCategoriesToInsert.push({
                  ownerId: account.owner_id,
                  financialAccountId: account.id,
                  currency: inputTaxCategory.currency,
                  taxCategoryId: inputTaxCategory.taxCategoryId,
                  nonTradableTaxCategoryId: inputTaxCategory.nonTradableTaxCategoryId ?? null,
                });
              }
            });
            if (taxCategoriesToInsert.length > 0) {
              updateTaxCategories.push(
                injector
                  .get(FinancialAccountsTaxCategoriesProvider)
                  .insertFinancialAccountTaxCategories({
                    financialAccountsTaxCategories: taxCategoriesToInsert,
                  }),
              );
            }

            await Promise.all(updateTaxCategories);
          } else {
            // none existing,insert all
            await injector
              .get(FinancialAccountsTaxCategoriesProvider)
              .insertFinancialAccountTaxCategories({
                financialAccountsTaxCategories: fields.currencies.map(c => ({
                  ownerId: account.owner_id,
                  financialAccountId: account.id,
                  currency: c.currency,
                  taxCategoryId: c.taxCategoryId,
                  nonTradableTaxCategoryId: c.nonTradableTaxCategoryId ?? null,
                })),
              });
          }
        }

        return account;
      } catch (error) {
        const message = 'Failed to update financial account';
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
  },
  CardFinancialAccount: {
    __isTypeOf: DbAccount => DbAccount.type === 'CREDIT_CARD',
    ...commonFinancialAccountFields,
    fourDigits: DbAccount => DbAccount.account_number,
    name: DbAccount => DbAccount.account_name ?? DbAccount.account_number,
    settlementAccount: async (DbAccount, _, { injector }) =>
      getSettlementAccount(injector, DbAccount.id),
    suggestedSettlementAccount: async (DbAccount, _, { injector }) => {
      const suggestion = await getSettlementAccountSuggestion(injector, DbAccount.id);
      return suggestion?.account ?? null;
    },
    suggestedSettlementAccountLinksCount: async (DbAccount, _, { injector }) => {
      const suggestion = await getSettlementAccountSuggestion(injector, DbAccount.id);
      return suggestion?.linksCount ?? null;
    },
  },
  CryptoWalletFinancialAccount: {
    __isTypeOf: DbAccount => DbAccount.type === 'CRYPTO_WALLET',
    ...commonFinancialAccountFields,
    name: DbAccount =>
      DbAccount.account_name ??
      (DbAccount.account_number.length >= 20
        ? DbAccount.account_number.slice(-8)
        : DbAccount.account_number),
  },
  ForeignSecuritiesFinancialAccount: {
    __isTypeOf: DbAccount => DbAccount.type === 'FOREIGN_SECURITIES',
    ...commonFinancialAccountFields,
    name: DbAccount => DbAccount.account_name ?? DbAccount.account_number,
  },
  BankDepositFinancialAccount: {
    __isTypeOf: DbAccount => DbAccount.type === 'BANK_DEPOSIT_ACCOUNT',
    ...commonFinancialAccountFields,
    name: DbAccount => DbAccount.account_name ?? DbAccount.account_number,
  },
  ConversionTransaction: {
    ...commonTransactionFields,
  },
  CommonTransaction: {
    ...commonTransactionFields,
  },
  LtdFinancialEntity: {
    ...commonFinancialEntityFields,
  },
  PersonalFinancialEntity: {
    ...commonFinancialEntityFields,
  },
};
