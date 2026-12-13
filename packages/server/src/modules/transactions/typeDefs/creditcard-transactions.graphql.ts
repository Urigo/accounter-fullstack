import { gql } from 'graphql-modules';

export default gql`
  extend type CreditcardBankCharge {
    " the credit card transactions this bank debit settles: transactions of a credit card account whose number is the bank transaction's reference (or whose name appears in its description), in the same currency and with the same debit date "
    creditCardTransactions: [Transaction!]!
    " true when the sum of creditCardTransactions equals the bank debit amount; false when it differs or cannot be computed "
    validCreditCardAmount: Boolean!
  }
`;
