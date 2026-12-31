import { gql } from 'graphql-modules';

export default gql`
  " represent a single bank account"
  type BankFinancialAccount implements FinancialAccount {
    id: UUID!
    " the name given to the account; when none is stored, the bank number and the account number joined by a dash, or the account number alone when the bank details are missing "
    name: String!
    number: String!
    type: FinancialAccountType!
    privateOrBusiness: PrivateOrBusinessType!
    " the tax category (bookkeeping account) the account posts to in the ledger, one entry per configured currency "
    accountTaxCategories: [CurrencyTaxCategory!]!
    " when the newest transaction of this account was imported into Accounter (by a scrape or an upload), not its bank date; null when the account has no transactions. A scrape that finds nothing new leaves it unchanged "
    lastImportedAt: DateTime
    " the external identifier of the bank account; same value as number "
    accountNumber: String!
    " number of the bank the account is held at "
    bankNumber: Int!
    " number of the bank branch the account is held at "
    branchNumber: Int!
    iban: String
    swiftCode: String
    extendedBankNumber: Int
    partyPreferredIndication: Int
    partyAccountInvolvementCode: Int
    accountDealDate: Int
    accountUpdateDate: Int
    metegDoarNet: Int
    kodHarshaatPeilut: Int
    accountClosingReasonCode: Int
    accountAgreementOpeningDate: Int
    serviceAuthorizationDesc: String
    branchTypeCode: Int
    mymailEntitlementSwitch: Int
    productLabel: String
  }

  " input type for creating a bank account: the bank and branch of the account, plus optional raw attributes as the bank reports them "
  input BankAccountInsertInput {
    " number of the bank the account is held at "
    bankNumber: Int!
    " number of the bank branch the account is held at "
    branchNumber: Int!
    iban: String
    swiftCode: String
    extendedBankNumber: Int
    partyPreferredIndication: Int
    partyAccountInvolvementCode: Int
    accountDealDate: Int
    accountUpdateDate: Int
    metegDoarNet: Int
    kodHarshaatPeilut: Int
    accountClosingReasonCode: Int
    accountAgreementOpeningDate: Int
    serviceAuthorizationDesc: String
    branchTypeCode: Int
    mymailEntitlementSwitch: Int
    productLabel: String
  }

  " input type for updating a bank account. Omitted or null fields keep their stored value "
  input BankAccountUpdateInput {
    " number of the bank the account is held at "
    bankNumber: Int
    " number of the bank branch the account is held at "
    branchNumber: Int
    iban: String
    swiftCode: String
    extendedBankNumber: Int
    partyPreferredIndication: Int
    partyAccountInvolvementCode: Int
    accountDealDate: Int
    accountUpdateDate: Int
    metegDoarNet: Int
    kodHarshaatPeilut: Int
    accountClosingReasonCode: Int
    accountAgreementOpeningDate: Int
    serviceAuthorizationDesc: String
    branchTypeCode: Int
    mymailEntitlementSwitch: Int
    productLabel: String
  }
`;
