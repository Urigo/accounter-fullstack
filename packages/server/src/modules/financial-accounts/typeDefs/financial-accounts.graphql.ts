import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every financial account (bank account, credit card, crypto wallet, deposit account, securities account) of the businesses in scope. Not paginated. "
    allFinancialAccounts: [FinancialAccount!]! @requiresAuth
    " The financial accounts held by one business. Empty when the business holds none. "
    financialAccountsByOwner(
      " id of the business that holds the accounts "
      ownerId: UUID!
    ): [FinancialAccount!]! @requiresAuth
    " One financial account by id. Errors with Financial account not found when it does not exist or is not visible to the caller. "
    financialAccount(id: UUID!): FinancialAccount! @requiresAuth
    " The latest balance each bank account reported, per currency. Only rows a bank positively reported a balance on count; see FinancialAccountBalanceSource "
    financialAccountBalances(
      " only these accounts; omit or pass an empty list for all bank accounts "
      accountIds: [UUID!]
      " only balances of accounts owned by any of these (admin) businesses "
      ownerIds: [UUID!]
      " the balance as of this day: only transactions with an event date on or before it are considered. Omit for the latest "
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
    " the bank account the balance belongs to "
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
    " the business that owns the transaction carrying the balance "
    ownerId: UUID!
  }

  extend type Mutation {
    " Delete a financial account, with its bank details. Fails while bank transactions or per-currency tax categories still reference the account. Returns true, also when no account has this id. "
    deleteFinancialAccount(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Register a financial account (bank account, credit card, crypto wallet, deposit account or securities account) for a business, with its tax category per currency and, for a credit card, the bank account it is debited from. A BANK_ACCOUNT needs bankAccountDetails.bankNumber and branchNumber, otherwise the call fails with code BAD_USER_INPUT. The account, its bank details, its tax categories and a card's settlement account are saved in one transaction. "
    createFinancialAccount(input: CreateFinancialAccountInput!): FinancialAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Update a financial account: number, holder, type, bank details, the tax category per currency and a credit card's settlement (debiting) bank account. Omitted or null fields keep their value; fields.name is ignored, so an account cannot be renamed here. A non-empty fields.currencies replaces the per-currency tax categories: currencies not listed lose theirs. The steps are separate writes, not one transaction. "
    updateFinancialAccount(id: UUID!, fields: UpdateFinancialAccountInput!): FinancialAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " A source of transactions that belongs to one business: a specific bank account, credit card, crypto wallet, deposit account or securities account "
  interface FinancialAccount {
    id: UUID!
    " the name given to the account; when none is stored, a label built from its number "
    name: String!
    " Account number "
    number: String!
    " the general type of the account"
    type: FinancialAccountType!
    " indicates if the account is private or business "
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
  }

  " The tax category a financial account posts to in one currency "
  type CurrencyTaxCategory {
    " the account id and the currency, joined by a dash "
    id: ID!
    currency: Currency!
    " the tax category ledger records of the account post to for this currency "
    taxCategory: TaxCategory!
    " securities accounts only: the tax category of Long-Term Investments holdings in this currency; taxCategory holds the Marketable ones "
    nonTradableTaxCategory: TaxCategory
  }

  " represent a single credit card "
  type CardFinancialAccount implements FinancialAccount {
    id: UUID!
    " the name given to the card; the card number when none is stored "
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
    " the external identifier of the card "
    number: String!
    " the stored card number, same value as number "
    fourDigits: String!
    " the bank account the card is debited from, if configured "
    settlementAccount: BankFinancialAccount
    " when no settlement account is configured: the bank account most of the card's linked debits come from, once at least 2 agree "
    suggestedSettlementAccount: BankFinancialAccount
    " the number of the card's linked debits that come from the suggested settlement account "
    suggestedSettlementAccountLinksCount: Int
  }

  " represent a single crypto wallet "
  type CryptoWalletFinancialAccount implements FinancialAccount {
    id: UUID!
    " the name given to the wallet; when none is stored, the wallet address, cut to its last 8 characters when it is 20 characters or longer "
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
    " the external identifier of the wallet "
    number: String!
  }

  " represent a foreign securities account "
  type ForeignSecuritiesFinancialAccount implements FinancialAccount {
    id: UUID!
    " the name given to the account; the account number when none is stored "
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
    number: String!
  }

  " represent a bank deposit account "
  type BankDepositFinancialAccount implements FinancialAccount {
    id: UUID!
    " the name given to the account; the account number when none is stored "
    name: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
    number: String!
  }

  " input type for creating a financial account "
  input CreateFinancialAccountInput {
    " account number, card number or wallet address "
    number: String!
    " display name of the account "
    name: String!
    " id of the business that holds the account "
    ownerId: UUID!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " bank and branch details; required, with bankNumber and branchNumber, when type is BANK_ACCOUNT "
    bankAccountDetails: BankAccountInsertInput
    " the tax category the account posts to, per currency "
    currencies: [FinancialAccountCurrencyInput!]
    " credit cards only: the bank account (of the same owner) the card is debited from "
    settlementAccountId: UUID
  }

  " input type for updating a financial account. Omitted or null fields keep their stored value "
  input UpdateFinancialAccountInput {
    " account number, card number or wallet address "
    number: String
    " ignored by updateFinancialAccount: the stored name is not changed "
    name: String
    " id of the business that holds the account "
    ownerId: UUID
    type: FinancialAccountType
    privateOrBusiness: PrivateOrBusinessType
    " bank and branch details to change; details not passed keep their value "
    bankAccountDetails: BankAccountUpdateInput
    " when non-empty, the full list of per-currency tax categories: listed currencies are set and every other currency of the account loses its tax category. Empty or omitted changes nothing "
    currencies: [FinancialAccountCurrencyInput!]
    " credit cards only: the bank account (of the same owner) the card is debited from. null clears it "
    settlementAccountId: UUID
  }

  extend interface Transaction {
    " the financial account (bank account, credit card, wallet) the transaction was recorded in "
    account: FinancialAccount!
  }

  extend type CommonTransaction {
    " the financial account (bank account, credit card, wallet) the transaction was recorded in "
    account: FinancialAccount!
  }

  extend type ConversionTransaction {
    " the financial account (bank account, credit card, wallet) the transaction was recorded in "
    account: FinancialAccount!
  }

  extend type LtdFinancialEntity {
    " the financial accounts (bank accounts, credit cards, wallets) held by this business "
    accounts: [FinancialAccount!]!
  }

  extend type PersonalFinancialEntity {
    " the financial accounts (bank accounts, credit cards, wallets) held by this business "
    accounts: [FinancialAccount!]!
  }

  extend interface Business {
    " the financial accounts (bank accounts, credit cards, wallets) held by this business "
    accounts: [FinancialAccount!]!
  }

  " general types of financial accounts "
  enum FinancialAccountType {
    " resolves to BankFinancialAccount "
    BANK_ACCOUNT
    " resolves to CardFinancialAccount "
    CREDIT_CARD
    " resolves to CryptoWalletFinancialAccount "
    CRYPTO_WALLET
    " resolves to BankDepositFinancialAccount "
    BANK_DEPOSIT_ACCOUNT
    " resolves to ForeignSecuritiesFinancialAccount "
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
    " id of the tax category that ledger records of the account post to in this currency "
    taxCategoryId: UUID!
    " securities accounts only: the tax category of Long-Term Investments holdings in this currency. Omitted keeps the current one on update, null clears it "
    nonTradableTaxCategoryId: UUID
  }
`;
