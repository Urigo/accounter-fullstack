import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    allFinancialAccounts: [FinancialAccount!]! @requiresAuth
    financialAccountsByOwner(ownerId: UUID!): [FinancialAccount!]! @requiresAuth
    financialAccount(id: UUID!): FinancialAccount! @requiresAuth
    " The latest balance each bank account reported, per currency. Only rows a bank positively reported a balance on count; see FinancialAccountBalanceSource "
    financialAccountBalances(
      accountIds: [UUID!]
      " only balances of accounts owned by any of these (admin) businesses "
      ownerIds: [UUID!]
      asOfDate: TimelessDate
    ): [FinancialAccountBalance!]! @requiresAuth
  }

  " Which bank feed a balance was read from, and so which rule decided that the row carries one "
  enum FinancialAccountBalanceSource {
    " Poalim ILS: the running balance on every movement "
    POALIM_ILS
    " Poalim foreign currency: the running balance on every movement "
    POALIM_FOREIGN
    " Discount: the balance after each operation "
    BANK_DISCOUNT
    " Otsar Hahayal ILS: the closing balance on the row the bank marks as the last of its day "
    OTSAR_HAHAYAL_ILS
    " Otsar Hahayal foreign currency: the balance on the rows where the bank states one "
    OTSAR_HAHAYAL_FOREIGN
  }

  " A bank-reported balance of one account in one currency, read off the newest ingested transaction the bank reported a balance on "
  type FinancialAccountBalance {
    " account id and currency "
    id: ID!
    account: FinancialAccount!
    currency: Currency!
    " the balance the bank reported, in the account currency "
    balance: FinancialAmount!
    " the bank feed the balance was read from "
    source: FinancialAccountBalanceSource!
    " event date of the transaction that carries the balance "
    asOfDate: TimelessDate!
    " value (debit) date of that transaction, when the bank reported one "
    valueDate: TimelessDate
    " the transaction that carries the balance "
    transactionId: UUID!
    ownerId: UUID!
  }

  extend type Mutation {
    deleteFinancialAccount(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    createFinancialAccount(input: CreateFinancialAccountInput!): FinancialAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    updateFinancialAccount(id: UUID!, fields: UpdateFinancialAccountInput!): FinancialAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Represent something external that we scrape, like bank or card "
  interface FinancialAccount {
    id: UUID!
    " the name of the account"
    name: String!
    " Account number "
    number: String!
    " the general type of the account"
    type: FinancialAccountType!
    " indicates if the account is private or business "
    privateOrBusiness: PrivateOrBusinessType!
    " account's tax categories per currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
  }

  " extended type for currency tax category linked to financial account "
  type CurrencyTaxCategory {
    id: ID!
    currency: Currency!
    taxCategory: TaxCategory!
    " securities accounts only: the tax category of Long-Term Investments holdings in this currency; taxCategory holds the Marketable ones "
    nonTradableTaxCategory: TaxCategory
  }

  " represent a single credit card "
  type CardFinancialAccount implements FinancialAccount {
    id: UUID!
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    accountTaxCategories: [CurrencyTaxCategory!]!
    " the external identifier of the card "
    number: String!
    fourDigits: String!
    " the bank account the card is debited from, if configured "
    settlementAccount: BankFinancialAccount
  }

  " represent a single credit card "
  type CryptoWalletFinancialAccount implements FinancialAccount {
    id: UUID!
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    accountTaxCategories: [CurrencyTaxCategory!]!
    " the external identifier of the wallet "
    number: String!
  }

  " represent a foreign securities account "
  type ForeignSecuritiesFinancialAccount implements FinancialAccount {
    id: UUID!
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    accountTaxCategories: [CurrencyTaxCategory!]!
    number: String!
  }

  " represent a bank deposit account "
  type BankDepositFinancialAccount implements FinancialAccount {
    id: UUID!
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    accountTaxCategories: [CurrencyTaxCategory!]!
    number: String!
  }

  " input type for creating a financial account "
  input CreateFinancialAccountInput {
    number: String!
    name: String!
    ownerId: UUID!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    bankAccountDetails: BankAccountInsertInput
    currencies: [FinancialAccountCurrencyInput!]
    " credit cards only: the bank account (of the same owner) the card is debited from "
    settlementAccountId: UUID
  }

  " input type for updating a financial account "
  input UpdateFinancialAccountInput {
    number: String
    name: String
    ownerId: UUID
    type: FinancialAccountType
    privateOrBusiness: PrivateOrBusinessType
    bankAccountDetails: BankAccountUpdateInput
    currencies: [FinancialAccountCurrencyInput!]
    " credit cards only: the bank account (of the same owner) the card is debited from. null clears it "
    settlementAccountId: UUID
  }

  extend interface Transaction {
    " link to the account "
    account: FinancialAccount!
  }

  extend type CommonTransaction {
    account: FinancialAccount!
  }

  extend type ConversionTransaction {
    account: FinancialAccount!
  }

  extend type LtdFinancialEntity {
    accounts: [FinancialAccount!]!
  }

  extend type PersonalFinancialEntity {
    accounts: [FinancialAccount!]!
  }

  extend interface Business {
    accounts: [FinancialAccount!]!
  }

  " general types of financial accounts "
  enum FinancialAccountType {
    BANK_ACCOUNT
    CREDIT_CARD
    CRYPTO_WALLET
    BANK_DEPOSIT_ACCOUNT
    FOREIGN_SECURITIES
  }

  " private or business account type "
  enum PrivateOrBusinessType {
    PRIVATE
    BUSINESS
  }

  " input type for financial account currency and tax category "
  input FinancialAccountCurrencyInput {
    currency: Currency!
    taxCategoryId: UUID!
    " securities accounts only: the tax category of Long-Term Investments holdings in this currency. Omitted keeps the current one on update, null clears it "
    nonTradableTaxCategoryId: UUID
  }
`;
