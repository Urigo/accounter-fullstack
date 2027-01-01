// Written by `yarn workspace @accounter/client mirror:fragments` (mirror-shared-fragments.ts)
// from urql fragments of components that urql screens use too. Do not edit: change the urql
// fragment and run the command again.
import { graphql } from 'react-relay';

export const transactionForTransactionsTableFields = graphql`
  fragment sharedFragments_TransactionForTransactionsTableFields on Transaction {
    id
    isFee
    swiftStatus {
      state
      description
    }
    chargeId
    eventDate
    effectiveDate
    sourceEffectiveDate
    amount {
      raw
      formatted
    }
    cryptoExchangeRate {
      rate
    }
    account {
      id
      name
      type
    }
    sourceDescription
    referenceKey
    counterparty {
      __typename
      name
      id
    }
    missingInfoSuggestions {
      business {
        id
      }
    }
  }
`;

export const transactionToDownloadForTransactionsTableFields = graphql`
  fragment sharedFragments_TransactionToDownloadForTransactionsTableFields on Transaction {
    id
    account {
      id
      name
      type
    }
    amount {
      currency
      raw
    }
    counterparty {
      id
      name
    }
    effectiveDate
    eventDate
    referenceKey
    sourceDescription
  }
`;

export const tableDocumentsRowFields = graphql`
  fragment sharedFragments_TableDocumentsRowFields on Document {
    id
    documentType
    image
    file
    description
    remarks
    charge {
      id
    }
    possibleDuplicates {
      reasons
      document {
        id
        documentType
        charge {
          id
        }
        ... on FinancialDocument {
          serialNumber
          date
          amount {
            formatted
          }
        }
      }
    }
    ... on FinancialDocument {
      amount {
        raw
        formatted
        currency
      }
      missingInfoSuggestions {
        amount {
          raw
          formatted
          currency
        }
        isIncome
        vat {
          raw
          formatted
          currency
        }
        counterparty {
          __typename
          id
          name
        }
        owner {
          __typename
          id
          name
        }
      }
      date
      vat {
        raw
        formatted
        currency
      }
      serialNumber
      allocationNumber
      creditor {
        __typename
        id
        name
        ... on LtdFinancialEntity {
          country {
            id
            code
          }
        }
      }
      debtor {
        __typename
        id
        name
        ... on LtdFinancialEntity {
          country {
            id
            code
          }
        }
      }
      issuedDocumentInfo {
        id
        status
        originalDocument {
          income {
            description
          }
        }
      }
    }
  }
`;

export const ledgerRecordsTableFields = graphql`
  fragment sharedFragments_LedgerRecordsTableFields on LedgerRecord {
    id
    creditAccount1 {
      __typename
      id
      name
    }
    creditAccount2 {
      __typename
      id
      name
    }
    debitAccount1 {
      __typename
      id
      name
    }
    debitAccount2 {
      __typename
      id
      name
    }
    creditAmount1 {
      formatted
      currency
    }
    creditAmount2 {
      formatted
      currency
    }
    debitAmount1 {
      formatted
      currency
    }
    debitAmount2 {
      formatted
      currency
    }
    localCurrencyCreditAmount1 {
      formatted
      raw
    }
    localCurrencyCreditAmount2 {
      formatted
      raw
    }
    localCurrencyDebitAmount1 {
      formatted
      raw
    }
    localCurrencyDebitAmount2 {
      formatted
      raw
    }
    invoiceDate
    valueDate
    description
    reference
  }
`;

export const securityDescriptorFields = graphql`
  fragment sharedFragments_SecurityDescriptorFields on SecurityBusiness {
    id
    isin
    exchange
    currencyCode
    itemType
    stockType
    isEtf
    isForeign
  }
`;

export const securityExecutionFields = graphql`
  fragment sharedFragments_SecurityExecutionFields on SecurityExecution {
    id
    tradeDate
    valueDate
    settlementDate
    tradeType
    transactionType
    paymentType
    quantity
    tradePrice
    tradeGrossValue {
      formatted
    }
    netValue {
      formatted
    }
    tradeCommission {
      formatted
    }
    managementFees {
      formatted
    }
    israelTaxValue {
      raw
      formatted
    }
    foreignTaxValue {
      raw
      formatted
    }
    israelTaxValueByPayments {
      raw
      formatted
    }
    capitalTaxValue {
      raw
      formatted
    }
    eventDate {
      id
      date
      source
      note
      isLocked
    }
  }
`;

export const issueDocumentClientFields = graphql`
  fragment sharedFragments_IssueDocumentClientFields on Client {
    id
    originalBusiness {
      id
      address
      city
      zipCode
      country {
        id
        code
      }
      governmentId
      name
      phoneNumber
    }
    emails
  }
`;

export const newDocumentDraft = graphql`
  fragment sharedFragments_NewDocumentDraft on DocumentDraft {
    description
    remarks
    footer
    type
    date
    dueDate
    language
    currency
    vatType
    discount {
      amount
      type
    }
    rounding
    signed
    maxPayments
    client {
      id
      originalBusiness {
        id
        name
      }
      integrations {
        id
      }
      emails
      ... on Client {
        id
        originalBusiness {
          id
          address
          city
          zipCode
          country {
            id
            code
          }
          governmentId
          name
          phoneNumber
        }
        emails
      }
    }
    income {
      currency
      currencyRate
      description
      itemId
      price
      quantity
      vatRate
      vatType
    }
    payment {
      currency
      currencyRate
      date
      price
      type
      bankName
      bankBranch
      bankAccount
      chequeNum
      accountId
      transactionId
      cardType
      cardNum
      numPayments
      firstPayment
    }
    linkedDocumentIds
    linkedPaymentId
    linkType
  }
`;

export const discussionViewFields = graphql`
  fragment sharedFragments_DiscussionViewFields on Discussion {
    id
    kind
    isOpen
    canChangeKind
    createdAt
    removedItemLabel
    onCharge {
      id
    }
    onDocument {
      id
      documentType
      ... on FinancialDocument {
        serialNumber
        date
      }
      ... on Unprocessed {
        serialNumber
        date
      }
    }
    onTransaction {
      id
      eventDate
      sourceDescription
      amount {
        formatted
      }
    }
    startedBy {
      userId
      name
      isFormerMember
    }
    resolvedAt
    resolvedBy {
      userId
      name
      isFormerMember
    }
    messages {
      id
      content
      contentState
      createdAt
      editedAt
      removedAt
      isMine
      byAssistant
      author {
        userId
        name
        isFormerMember
      }
    }
  }
`;

export const tableSalariesFields = graphql`
  fragment sharedFragments_TableSalariesFields on Charge {
    id
    __typename
    ... on SalaryCharge {
      salaryRecords {
        directAmount {
          formatted
        }
        baseAmount {
          formatted
        }
        employee {
          id
          name
        }
        pensionFund {
          id
          name
        }
        pensionEmployeeAmount {
          formatted
        }
        pensionEmployerAmount {
          formatted
        }
        compensationsAmount {
          formatted
        }
        trainingFund {
          id
          name
        }
        trainingFundEmployeeAmount {
          formatted
        }
        trainingFundEmployerAmount {
          formatted
        }
        socialSecurityEmployeeAmount {
          formatted
        }
        socialSecurityEmployerAmount {
          formatted
        }
        incomeTaxAmount {
          formatted
        }
        healthInsuranceAmount {
          formatted
        }
      }
    }
  }
`;
