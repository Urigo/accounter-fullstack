import { gql } from 'graphql-modules';

export default gql`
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
