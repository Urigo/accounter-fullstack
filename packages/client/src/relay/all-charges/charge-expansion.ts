// Written by `yarn workspace @accounter/client mirror:expansion` (mirror-charge-expansion.ts)
// from the `ChargeExpansionFields` fragment of components/charges/charge-extended-info.tsx.
// Do not edit: change the fields there and run the command again.
import { graphql } from 'react-relay';
import type { GraphQLTaggedNode } from 'relay-runtime';

/**
 * A deferred piece of a charge's details. Reading one suspends until the server has sent it, so
 * each is read by a component of its own (`charge-expansion-panel.tsx`).
 */
export type ChargeExpansionPart = {
  name: string;
  /** The part whose data holds this one's object; null when that is the charge's own fragment. */
  parent: string | null;
  /** Where that object is in the parent's data. */
  path: readonly string[];
  fragment: GraphQLTaggedNode;
};

/** The details of one charge. */
export const chargeExpansionQuery = graphql`
  query ChargeExpansionQuery($id: ID!) {
    node(id: $id) {
      # An alias, as Relay asks for a fragment on Charge under a field that returns any Node.
      ...ChargeExpansion_charge @alias(as: "charge")
    }
  }
`;

/** The details of several charges in one request, for when every row is expanded. */
export const chargeExpansionBatchQuery = graphql`
  query ChargeExpansionBatchQuery($ids: [ID!]!) {
    nodes(ids: $ids) {
      id
      ...ChargeExpansion_charge @alias(as: "charge")
    }
  }
`;

/** What shows as soon as the details load; every section is a deferred part. */
export const chargeExpansionFragment = graphql`
  fragment ChargeExpansion_charge on Charge {
    id
    __typename
    ownerId
    metadata {
      transactionsCount
      documentsCount
      receiptsCount
      invoicesCount
      ledgerCount
      miscExpensesCount
      depreciationRecordsCount
      depreciationDisposalsCount
      isLedgerLocked
      openDocuments
    }
    totalAmount {
      raw
    }
    discussionSummary {
      total
      open
    }
    ...ChargeExpansionDocumentsGalleryFields_charge @defer
    ...ChargeExpansionTableDocumentsFields_charge @defer
    ...ChargeExpansionChargeLedgerRecordsTableFields_charge @defer
    ...ChargeExpansionChargeTableTransactionsFields_charge @defer
    ...ChargeExpansionConversionChargeInfo_charge @defer
    ...ChargeExpansionCreditcardBankChargeInfo_charge @defer
    ...ChargeExpansionForeignSecuritiesChargeInfo_charge @defer
    ...ChargeExpansionTableSalariesFields_charge @defer
    ... on BusinessTripCharge {
      businessTrip {
        id
        ... on BusinessTrip {
          id
          ... on BusinessTrip {
            id
            name
            dates {
              start
              end
            }
            purpose
            destination {
              id
              name
            }
            ... on BusinessTrip {
              id
              accountantApproval
            }
          }
          ... on BusinessTrip {
            id
            ...ChargeExpansionDeferredBusinessTrip_businessTrip @defer
          }
        }
      }
    }
    ...ChargeExpansionChargesTableErrorsFields_charge @defer
    ...ChargeExpansionTableMiscExpensesFields_charge @defer
    ...ChargeExpansionExchangeRatesInfo_charge @defer
  }
`;

export const chargeExpansionParts: readonly ChargeExpansionPart[] = [
  {
    name: 'DocumentsGalleryFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionDocumentsGalleryFields_charge on Charge {
        id
        additionalDocuments {
          id
          image
          ... on FinancialDocument {
            documentType
          }
        }
      }
    `,
  },
  {
    name: 'TableDocumentsFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionTableDocumentsFields_charge on Charge {
        id
        additionalDocuments {
          id
          discussionSummary {
            total
            open
          }
          ... on Document {
            id
            documentType
            image
            file
            description
            remarks
            charge {
              id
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
        }
      }
    `,
  },
  {
    name: 'ChargeLedgerRecordsTableFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionChargeLedgerRecordsTableFields_charge on Charge {
        id
        ledger(generateIfMissing: true) {
          __typename
          records {
            id
            ... on LedgerRecord {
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
          }
          ...ChargeExpansionDeferredLedger_ledger @defer
        }
      }
    `,
  },
  {
    name: 'DeferredLedger',
    parent: 'ChargeLedgerRecordsTableFields',
    path: ['ledger'],
    fragment: graphql`
      fragment ChargeExpansionDeferredLedger_ledger on Ledger {
        validate {
          ... on LedgerValidation {
            matches
            proposedRecords {
              ... on ProposedLedgerRecord {
                replacesRecordId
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
            }
          }
        }
      }
    `,
  },
  {
    name: 'ChargeTableTransactionsFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionChargeTableTransactionsFields_charge on Charge {
        id
        transactions {
          id
          discussionSummary {
            total
            open
          }
          ... on Transaction {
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
        }
      }
    `,
  },
  {
    name: 'ConversionChargeInfo',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionConversionChargeInfo_charge on Charge {
        id
        __typename
        ... on ConversionCharge {
          eventRate {
            from
            to
            rate
          }
          officialRate {
            from
            to
            rate
          }
        }
      }
    `,
  },
  {
    name: 'CreditcardBankChargeInfo',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionCreditcardBankChargeInfo_charge on Charge {
        id
        __typename
        ... on CreditcardBankCharge {
          creditCardStatements {
            id
            currency
            debitDate
            linkMethod
            confirmed
            total {
              raw
              formatted
            }
            cardAccount {
              id
              name
              number
            }
            bankTransaction {
              id
              amount {
                raw
                formatted
              }
            }
            transactions {
              id
              ... on Transaction {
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
            }
          }
          creditCardStatementSuggestions {
            bankTransaction {
              id
              effectiveDate
              sourceDescription
              amount {
                raw
                formatted
              }
            }
            suggestions {
              reason
              previouslyRejected
              statements {
                id
                currency
                debitDate
                total {
                  formatted
                }
                cardAccount {
                  id
                  name
                  number
                }
              }
            }
          }
        }
      }
    `,
  },
  {
    name: 'ForeignSecuritiesChargeInfo',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionForeignSecuritiesChargeInfo_charge on Charge {
        id
        __typename
        counterparty {
          id
        }
        ... on ForeignSecuritiesCharge {
          counterparties {
            id
          }
          securities {
            id
            securityKey
            isOffsetting
            netAmount {
              raw
              formatted
            }
            details {
              id
              engName
              hebName
              symbol
              itemType
              stockType
              exchange
              currencyCode
              isEtf
              asOfDate
            }
            securityBusiness {
              id
              isin
              symbol
              engName
              hebName
              ... on SecurityBusiness {
                id
                isin
                exchange
                currencyCode
                itemType
                stockType
                isEtf
                isForeign
              }
            }
            executions {
              id
              ... on SecurityExecution {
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
              }
            }
          }
        }
      }
    `,
  },
  {
    name: 'TableSalariesFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionTableSalariesFields_charge on Charge {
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
    `,
  },
  {
    name: 'DeferredBusinessTrip',
    parent: null,
    path: ['businessTrip'],
    fragment: graphql`
      fragment ChargeExpansionDeferredBusinessTrip_businessTrip on BusinessTrip {
        summary {
          excessExpenditure {
            formatted
          }
          excessTax
          rows {
            type
            totalForeignCurrency {
              formatted
            }
            totalLocalCurrency {
              formatted
            }
            taxableForeignCurrency {
              formatted
            }
            taxableLocalCurrency {
              formatted
            }
            maxTaxableForeignCurrency {
              formatted
            }
            maxTaxableLocalCurrency {
              formatted
            }
            excessExpenditure {
              formatted
            }
          }
          errors
        }
      }
    `,
  },
  {
    name: 'ChargesTableErrorsFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionChargesTableErrorsFields_charge on Charge {
        id
        generalFeesSuggestion {
          taxCategory {
            id
            name
          }
        }
        errorsLedger: ledger(generateIfMissing: true) {
          exchangeRateGaps {
            entity {
              id
              name
            }
            from
            to
            fromAmount
            toAmount
            date
            appliedRate
            officialRate
            gapPercent
            exceedsThreshold
            thresholdPercent
          }
          validate {
            errors
            missingSecuritiesTaxCategories
            missingAdminContextTaxCategories
            missingSecurityPrices {
              year
              count
            }
            missingFinancialAccountTaxCategories {
              currency
              ownerId
              nonTradable
              account {
                id
                name
              }
            }
          }
        }
      }
    `,
  },
  {
    name: 'TableMiscExpensesFields',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionTableMiscExpensesFields_charge on Charge {
        id
        miscExpenses {
          id
          amount {
            formatted
          }
          description
          invoiceDate
          valueDate
          creditor {
            id
            name
          }
          debtor {
            id
            name
          }
          chargeId
          ... on MiscExpense {
            id
            amount {
              raw
              currency
            }
            description
            invoiceDate
            valueDate
            creditor {
              id
            }
            debtor {
              id
            }
          }
        }
      }
    `,
  },
  {
    name: 'ExchangeRatesInfo',
    parent: null,
    path: [],
    fragment: graphql`
      fragment ChargeExpansionExchangeRatesInfo_charge on Charge {
        id
        __typename
        ... on FinancialCharge {
          exchangeRates {
            aud
            cad
            eur
            gbp
            ils
            jpy
            sek
            usd
            eth
            grt
            usdc
          }
        }
      }
    `,
  },
];
