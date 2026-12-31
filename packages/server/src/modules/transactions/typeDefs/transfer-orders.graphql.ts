import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " the saved beneficiaries of foreign bank transfers in the business scope, the most recently paid first "
    bankTransferBeneficiaries: [BankTransferBeneficiary!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " sets the business a saved transfer beneficiary is (null clears it); later transfers to it get that business as their counterparty "
    setBankTransferBeneficiaryBusiness(id: UUID!, businessId: UUID): BankTransferBeneficiary!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " a payee saved on a bank account for foreign transfers, and the business it is "
  type BankTransferBeneficiary {
    id: UUID!
    " the business whose bank account the beneficiary is saved on "
    ownerId: UUID!
    name: String!
    " the beneficiary's account at their bank: an IBAN, or a local account number "
    account: String
    bankName: String
    country: String
    lastTransferDate: TimelessDate
    " the business this beneficiary is; null until a person or the automations set it "
    business: FinancialEntity
  }

  " an outgoing bank transfer order: who a transfer paid, where, and what for, as the bank holds it "
  type BankTransferOrder {
    id: UUID!
    " the order's number in the account it was sent from "
    orderNumber: Int!
    " the bank's status of the order, e.g. executed or cancelled "
    status: String
    " the beneficiary's name as the bank holds it "
    beneficiaryName: String!
    " the free-text reference typed when the transfer was sent "
    reference: String
    amount: FinancialAmount!
    debitDate: TimelessDate
    " the payment details sent with the transfer (often invoice numbers) "
    paymentDetails: String
    " the Bank of Israel transfer purpose "
    transferPurpose: String
    " who pays the foreign banks' fees "
    foreignFeeTerms: String
    beneficiaryAddress: String
    beneficiaryCountry: String
    " the beneficiary's account at their bank: an IBAN, or a local account number "
    beneficiaryAccount: String
    beneficiaryBankName: String
    beneficiaryBankSwift: String
    beneficiaryBankCountry: String
  }

  extend interface Transaction {
    " the bank transfer order this transaction is the account statement row of "
    transferOrder: BankTransferOrder
  }

  extend type CommonTransaction {
    transferOrder: BankTransferOrder
  }

  extend type ConversionTransaction {
    transferOrder: BankTransferOrder
  }
`;
