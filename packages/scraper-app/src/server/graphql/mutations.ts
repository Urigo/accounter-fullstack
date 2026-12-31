import type {
  HapoalimForeignTransactions,
  HapoalimForeignTransferBeneficiaries,
  HapoalimILSTransactions,
  IsracardCardsTransactionsList,
} from '@accounter/modern-poalim-scraper';
import { parseLeumiAmount } from '@accounter/modern-poalim-scraper';
import {
  IsracardTransactionInput,
  MaxTransactionInput,
  OtsarHahayalCreditCardTransactionInput,
  PayoneerTransactionInput,
  UploadAmexTransactionsMutationVariables,
  UploadIsracardTransactionsMutationVariables,
  UploadLeumiCreditCardTransactionsMutationVariables,
  UploadLeumiForeignTransactionsMutationVariables,
  UploadLeumiIlsTransactionsMutationVariables,
  UploadOtsarHahayalForeignTransactionsMutationVariables,
  UploadOtsarHahayalIlsTransactionsMutationVariables,
  UploadPayoneerTransactionsMutationVariables,
  UploadPoalimDepositTaxEventsMutationVariables,
  UploadPoalimForeignTransactionsMutationVariables,
  UploadPoalimForeignTransferBeneficiariesMutationVariables,
  UploadPoalimForeignTransferOrdersMutationVariables,
  UploadPoalimIlsTransactionsMutationVariables,
  UploadPoalimSecuritiesMutationVariables,
  UploadPoalimSecuritiesTransactionsMutationVariables,
  UploadPoalimSwiftTransactionsMutationVariables,
} from '../gql/index.js';
import type { CalPayload } from '../payload-schemas/cal.schema.js';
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
import type { PayoneerActivityItem, PayoneerData } from '../scrapers/payoneer.js';
import type { DecoratedSwiftTransactions, DecoratedTransferOrders } from '../scrapers/poalim.js';
import {
  convertNumberDateToString,
  convertPoalimCurrencyCodeToSymbol,
  findPoalimSwiftElement,
} from '../utils.js';

// ── Mutation document strings ──────────────────────────────────────────────────

export const UPLOAD_POALIM_ILS = /* GraphQL */ `
  mutation UploadPoalimIlsTransactions($transactions: [PoalimIlsTransactionInput!]!) {
    uploadPoalimIlsTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_FOREIGN = /* GraphQL */ `
  mutation UploadPoalimForeignTransactions($transactions: [PoalimForeignTransactionInput!]!) {
    uploadPoalimForeignTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_TRANSFER_BENEFICIARIES = /* GraphQL */ `
  mutation UploadPoalimForeignTransferBeneficiaries(
    $beneficiaries: [PoalimForeignTransferBeneficiaryInput!]!
  ) {
    uploadPoalimForeignTransferBeneficiaries(beneficiaries: $beneficiaries) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_TRANSFER_ORDERS = /* GraphQL */ `
  mutation UploadPoalimForeignTransferOrders($orders: [PoalimForeignTransferOrderInput!]!) {
    uploadPoalimForeignTransferOrders(orders: $orders) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_SWIFT = /* GraphQL */ `
  mutation UploadPoalimSwiftTransactions($swifts: [PoalimSwiftTransactionInput!]!) {
    uploadPoalimSwiftTransactions(swifts: $swifts) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_ISRACARD = /* GraphQL */ `
  mutation UploadIsracardTransactions($transactions: [IsracardTransactionInput!]!) {
    uploadIsracardTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_AMEX = /* GraphQL */ `
  mutation UploadAmexTransactions($transactions: [AmexTransactionInput!]!) {
    uploadAmexTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_CAL = /* GraphQL */ `
  mutation UploadCalTransactions($transactions: [CalTransactionInput!]!) {
    uploadCalTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_DISCOUNT = /* GraphQL */ `
  mutation UploadDiscountTransactions($transactions: [DiscountTransactionInput!]!) {
    uploadDiscountTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_MAX = /* GraphQL */ `
  mutation UploadMaxTransactions($transactions: [MaxTransactionInput!]!) {
    uploadMaxTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_SECURITIES = /* GraphQL */ `
  mutation UploadPoalimSecurities($securities: [PoalimSecurityInput!]!) {
    uploadPoalimSecurities(securities: $securities) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_SECURITIES_TRANSACTIONS = /* GraphQL */ `
  mutation UploadPoalimSecuritiesTransactions($transactions: [PoalimSecurityTransactionInput!]!) {
    uploadPoalimSecuritiesTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_POALIM_DEPOSIT_TAX_EVENTS = /* GraphQL */ `
  mutation UploadPoalimDepositTaxEvents($events: [PoalimDepositTaxEventInput!]!) {
    uploadPoalimDepositTaxEvents(events: $events) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_OTSAR_ILS = /* GraphQL */ `
  mutation UploadOtsarHahayalIlsTransactions($transactions: [OtsarHahayalIlsTransactionInput!]!) {
    uploadOtsarHahayalIlsTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_OTSAR_FOREIGN = /* GraphQL */ `
  mutation UploadOtsarHahayalForeignTransactions(
    $transactions: [OtsarHahayalForeignTransactionInput!]!
  ) {
    uploadOtsarHahayalForeignTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_OTSAR_CREDITCARD = /* GraphQL */ `
  mutation UploadOtsarHahayalCreditCardTransactions(
    $transactions: [OtsarHahayalCreditCardTransactionInput!]!
  ) {
    uploadOtsarHahayalCreditCardTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
      pendingRestatements {
        id
        incomingIndex
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

/** Applies the restatements the user approved: each rewrites its stored row in place. */
export const APPLY_OTSAR_CREDITCARD_RESTATEMENTS = /* GraphQL */ `
  mutation ApplyOtsarHahayalCreditCardRestatements(
    $restatements: [OtsarHahayalCreditCardRestatementInput!]!
  ) {
    applyOtsarHahayalCreditCardRestatements(restatements: $restatements) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

/** The securities to fetch market prices for, each with the first day to fetch. */
export const POALIM_SECURITY_PRICE_TARGETS = /* GraphQL */ `
  query PoalimSecurityPriceTargets {
    poalimSecurityPriceTargets {
      securityKey
      fetchFrom
    }
  }
`;

/**
 * Stores market prices by date. A history close that differs from the stored one is held back:
 * the answer lists every open restatement of the business for the user to decide on.
 */
export const UPLOAD_POALIM_SECURITY_PRICES = /* GraphQL */ `
  mutation UploadPoalimSecurityPrices($prices: [PoalimSecurityPriceInput!]!) {
    uploadPoalimSecurityPrices(prices: $prices) {
      inserted
      updated
      unchanged
      pendingRestatements {
        id
        securityKey
        firstDetectedAt
        lastDetectedAt
        lastChangedDate
        fetchFrom
        impliedRatio
        changedCount
        changes {
          date
          storedPrice
          newPrice
        }
      }
    }
  }
`;

/** Replaces a security's stored history with a full one fetched again, once the user approved. */
export const APPLY_POALIM_SECURITY_PRICE_RESTATEMENTS = /* GraphQL */ `
  mutation ApplyPoalimSecurityPriceRestatements(
    $restatements: [PoalimSecurityPriceRestatementInput!]!
  ) {
    applyPoalimSecurityPriceRestatements(restatements: $restatements) {
      inserted
      updated
      unchanged
      removed
    }
  }
`;

/** Stores the bank's own holdings of securities accounts, each account's full list. */
export const UPLOAD_POALIM_SECURITY_BALANCES = /* GraphQL */ `
  mutation UploadPoalimSecurityBalances($accounts: [PoalimSecurityBalancesAccountInput!]!) {
    uploadPoalimSecurityBalances(accounts: $accounts) {
      inserted
      updated
      unchanged
      zeroed
    }
  }
`;

// ── Variable builders ─────────────────────────────────────────────────────────
// Each function maps a typed payload to the mutation variables object.
// Field names match the GraphQL input types in graphql schema, which mirror
// the pgtyped INSERT param shapes from the legacy scraper.

export function poalimIlsVars(
  payload: HapoalimILSTransactions,
): UploadPoalimIlsTransactionsMutationVariables {
  // accountNumber / branchNumber / bankNumber are embedded in each transaction row
  // via retrievalTransactionData — spread onto every transaction so the server can
  // partition by account without a separate top-level arg.
  const { accountNumber, branchNumber, bankNumber } = payload.retrievalTransactionData;
  const transactions: UploadPoalimIlsTransactionsMutationVariables['transactions'] =
    payload.transactions.map(t => {
      const beneficiaryDetails: Pick<
        Exclude<UploadPoalimIlsTransactionsMutationVariables['transactions'], Array<unknown>>,
        | 'beneficiaryDetailsData'
        | 'beneficiaryDetailsDataMessageDetail'
        | 'beneficiaryDetailsDataMessageHeadline'
        | 'beneficiaryDetailsDataPartyHeadline'
        | 'beneficiaryDetailsDataPartyName'
        | 'beneficiaryDetailsDataRecordNumber'
        | 'beneficiaryDetailsDataTableNumber'
      > = t.beneficiaryDetailsData
        ? {
            beneficiaryDetailsData: null, // InputMaybe<Scalars['String']['input']>; OPTIONAL
            beneficiaryDetailsDataMessageDetail: t.beneficiaryDetailsData?.messageDetail, // InputMaybe<Scalars['String']['input']>; OPTIONAL
            beneficiaryDetailsDataMessageHeadline: t.beneficiaryDetailsData?.messageHeadline, // InputMaybe<Scalars['String']['input']>; OPTIONAL
            beneficiaryDetailsDataPartyHeadline: t.beneficiaryDetailsData?.partyHeadline, // InputMaybe<Scalars['String']['input']>; OPTIONAL
            beneficiaryDetailsDataPartyName: t.beneficiaryDetailsData?.partyName, // InputMaybe<Scalars['String']['input']>; OPTIONAL
            beneficiaryDetailsDataRecordNumber: t.beneficiaryDetailsData?.recordNumber, // InputMaybe<Scalars['Int']['input']>; OPTIONAL
            beneficiaryDetailsDataTableNumber: t.beneficiaryDetailsData?.tableNumber, // InputMaybe<Scalars['Int']['input']>; OPTIONAL
          }
        : {};
      return {
        accountNumber,
        activityDescription: t.activityDescription, // Scalars['String']['input'];
        activityDescriptionIncludeValueDate: t.activityDescriptionIncludeValueDate, // InputMaybe<Scalars['String']['input']>; OPTIONAL
        activityTypeCode: t.activityTypeCode, // Scalars['Int']['input'];
        bankNumber,
        ...beneficiaryDetails,
        branchNumber,
        comment: t.comment,
        commentExistenceSwitch: t.commentExistenceSwitch !== 0,
        contraAccountNumber: t.contraAccountNumber,
        contraAccountTypeCode: t.contraAccountTypeCode,
        contraBankNumber: t.contraBankNumber,
        contraBranchNumber: t.contraBranchNumber,
        currentBalance: t.currentBalance,
        dataGroupCode: t.dataGroupCode,
        details: t.details,
        differentDateIndication: t.differentDateIndication,
        englishActionDesc: t.englishActionDesc,
        eventActivityTypeCode: t.eventActivityTypeCode,
        eventAmount: t.eventAmount,
        eventDate: convertNumberDateToString(t.eventDate),
        eventId: String(t.eventId),
        executingBranchNumber: t.executingBranchNumber,
        expandedEventDate: t.expandedEventDate,
        fieldDescDisplaySwitch: t.fieldDescDisplaySwitch === 1,
        formattedEventDate: t.formattedEventDate,
        formattedOriginalEventCreateDate: t.formattedOriginalEventCreateDate,
        formattedValueDate: t.formattedValueDate,
        internalLinkCode: t.internalLinkCode,
        marketingOfferContext: t.marketingOfferContext !== 0,
        offerActivityContext: t.offerActivityContext,
        originalEventCreateDate: t.originalEventCreateDate,
        pfmDetails: t.pfmDetails,
        recordNumber: t.recordNumber,
        referenceCatenatedNumber: t.referenceCatenatedNumber,
        referenceNumber: String(t.referenceNumber),
        rejectedDataEventPertainingIndication: t.rejectedDataEventPertainingIndication,
        serialNumber: t.serialNumber,
        tableNumber: t.tableNumber,
        textCode: t.textCode,
        transactionType: t.transactionType,
        valueDate: convertNumberDateToString(t.valueDate),
      };
    });
  return { transactions };
}

/**
 * How many rows of the shekel statement go in one upload. The server stores an upload in one SQL
 * statement, which takes 65,535 values: 1,337 rows of 49. A long run can bring more than that.
 */
const POALIM_ILS_BATCH_ROWS = 500;

/** A shekel statement in parts small enough to upload: at least one, also when it has no rows. */
export function poalimIlsBatches(payload: HapoalimILSTransactions): HapoalimILSTransactions[] {
  const batches: HapoalimILSTransactions[] = [];
  do {
    const start = batches.length * POALIM_ILS_BATCH_ROWS;
    const transactions = payload.transactions.slice(start, start + POALIM_ILS_BATCH_ROWS);
    batches.push({ ...payload, transactions });
  } while (batches.length * POALIM_ILS_BATCH_ROWS < payload.transactions.length);
  return batches;
}

export function poalimForeignVars(
  payload: HapoalimForeignTransactions,
  account: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimForeignTransactionsMutationVariables {
  // The foreign payload groups transactions by currency under balancesAndLimitsDataList.
  // Flatten to one row per transaction, carrying currencySwiftCode and account coords.
  const transactions: UploadPoalimForeignTransactionsMutationVariables['transactions'] =
    payload.balancesAndLimitsDataList.flatMap(entry => {
      const currency = convertPoalimCurrencyCodeToSymbol(entry.currencyCode);
      // Only the business view names the account on the entry
      const bankNumber = entry.bankNumber ?? account.bankNumber;
      const branchNumber = entry.branchNumber ?? account.branchNumber;
      const accountNumber = entry.accountNumber ?? account.accountNumber;
      return entry.transactions.map(t => {
        const metadataAttributes: Pick<
          Exclude<UploadPoalimForeignTransactionsMutationVariables['transactions'], Array<unknown>>,
          | 'metadataAttributesContraAccountFieldNameLable'
          | 'metadataAttributesContraAccountNumber'
          | 'metadataAttributesContraBankNumber'
          | 'metadataAttributesContraBranchNumber'
          | 'metadataAttributesContraCurrencyCode'
          | 'metadataAttributesCurrencyRate'
          | 'metadataAttributesDataGroupCode'
          | 'metadataAttributesOriginalEventKey'
          | 'metadataAttributesRateFixingCode'
        > = {};
        if (t.metadata) {
          if (t.metadata.attributes) {
            metadataAttributes.metadataAttributesOriginalEventKey = JSON.stringify(
              t.metadata.attributes.originalEventKey,
            );
            metadataAttributes.metadataAttributesContraBranchNumber = JSON.stringify(
              t.metadata.attributes.contraBranchNumber,
            );
            metadataAttributes.metadataAttributesContraAccountNumber = JSON.stringify(
              t.metadata.attributes.contraAccountNumber,
            );
            metadataAttributes.metadataAttributesContraBankNumber = JSON.stringify(
              t.metadata.attributes.contraBankNumber,
            );
            metadataAttributes.metadataAttributesContraAccountFieldNameLable = JSON.stringify(
              t.metadata.attributes.contraAccountFieldNameLable,
            );
            metadataAttributes.metadataAttributesDataGroupCode = JSON.stringify(
              t.metadata.attributes.dataGroupCode,
            );
            metadataAttributes.metadataAttributesCurrencyRate = JSON.stringify(
              t.metadata.attributes.currencyRate,
            );
            metadataAttributes.metadataAttributesContraCurrencyCode = JSON.stringify(
              t.metadata.attributes.contraCurrencyCode,
            );
            metadataAttributes.metadataAttributesRateFixingCode = JSON.stringify(
              t.metadata.attributes.rateFixingCode,
            );
          } else {
            metadataAttributes.metadataAttributesContraAccountFieldNameLable = null;
            metadataAttributes.metadataAttributesContraAccountNumber = null;
            metadataAttributes.metadataAttributesContraBankNumber = null;
            metadataAttributes.metadataAttributesContraBranchNumber = null;
            metadataAttributes.metadataAttributesContraCurrencyCode = null;
            metadataAttributes.metadataAttributesCurrencyRate = null;
            metadataAttributes.metadataAttributesDataGroupCode = null;
            metadataAttributes.metadataAttributesOriginalEventKey = null;
            metadataAttributes.metadataAttributesRateFixingCode = null;
          }
        }

        return {
          accountName: t.accountName ?? null,
          accountNumber,
          activityDescription: t.activityDescription,
          activityTypeCode: t.activityTypeCode,
          bankNumber,
          branchNumber,
          commentExistenceSwitch:
            t.commentExistenceSwitch != null && t.commentExistenceSwitch !== 0,
          comments: t.comments ?? null,
          contraAccountFieldNameLable: t.contraAccountFieldNameLable ?? null,
          contraAccountNumber: t.contraAccountNumber ?? 0,
          contraBankNumber: t.contraBankNumber ?? 0,
          contraBranchNumber: t.contraBranchNumber ?? 0,
          contraCurrencyCode: t.contraCurrencyCode,
          currency,
          currencyLongDescription: t.currencyLongDescription,
          currencyRate: t.currencyRate,
          currencySwiftCode: t.currencySwiftCode,
          currentBalance: t.currentBalance,
          dataGroupCode: t.dataGroupCode != null && t.dataGroupCode !== 0,
          eventActivityTypeCode: t.eventActivityTypeCode,
          eventAmount: t.eventAmount,
          eventDetails: t.eventDetails,
          eventNumber: t.eventNumber,
          executingDate: convertNumberDateToString(t.executingDate),
          formattedExecutingDate: t.formattedExecutingDate,
          formattedValueDate: t.formattedValueDate,
          ...metadataAttributes,
          originalEventKey: t.originalEventKey != null && t.originalEventKey !== 0,
          originalSystemId: t.originalSystemId,
          rateFixingCode: t.rateFixingCode,
          rateFixingDescription: t.rateFixingDescription,
          rateFixingShortDescription: t.rateFixingShortDescription,
          referenceCatenatedNumber: t.referenceCatenatedNumber,
          referenceNumber: String(t.referenceNumber),
          transactionType: t.transactionType,
          urlAddress: t.urlAddress,
          validityDate: convertNumberDateToString(t.validityDate),
          valueDate: convertNumberDateToString(t.valueDate),
        };
      });
    });
  return { transactions } as UploadPoalimForeignTransactionsMutationVariables;
}

/** `yyyyMMdd` as `yyyy-MM-dd`, or null for anything else. */
function poalimDateToIso(value: number | null | undefined): string | null {
  const text = value == null ? '' : String(value);
  return /^\d{8}$/.test(text)
    ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
    : null;
}

/** The text with blanks dropped, or null when nothing is left. */
function joinText(parts: readonly (string | null | undefined)[], separator: string): string | null {
  const kept = parts.map(part => part?.trim()).filter(Boolean);
  return kept.length > 0 ? kept.join(separator) : null;
}

export function poalimTransferOrdersVars(
  payload: DecoratedTransferOrders,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimForeignTransferOrdersMutationVariables {
  const orders = payload.orders.map(({ summary, details }) => {
    const order = details?.orderDetailsData;
    const beneficiary = details?.beneficiaryData;
    const bank = details?.bankExtraData;
    return {
      bankNumber: bankAccount.bankNumber,
      branchNumber: bankAccount.branchNumber,
      accountNumber: bankAccount.accountNumber,
      orderNumber: summary.orderNumber,
      statusCode: order?.foreignTradeEventStatusCode ?? summary.foreignTradeEventStatusCode,
      statusDescription:
        order?.foreignTradeEventStatusDesc ?? summary.foreignTradeEventStatusDesc ?? null,
      beneficiaryName:
        joinText([beneficiary?.beneficiaryName], '') ?? summary.beneficiaryEnglishName,
      reference: summary.referenceNumber,
      amount: summary.eventAmount,
      currency: summary.currencySwiftCode,
      transferPurpose: summary.foreignTradeTransferEssenceDescription ?? null,
      beneficiaryBankId: summary.foreignTradeBankId ?? null,
      lastUpdatedAt: summary.formattedLastUpdatingDateTime ?? null,
      eventSerialId: order?.foreignTradeEventSerialId ?? null,
      eventId: order?.eventId == null ? null : String(order.eventId),
      debitDate: poalimDateToIso(order?.debitDate),
      debitCurrency: order?.debitCurrencySwiftDescription ?? null,
      debitAccountType: order?.debitDetailedAccountTypeDescription ?? null,
      transferPurposeCode: order?.foreignTradeTransferEssenceCode ?? null,
      transferMethod: order?.transferMethodDescription ?? null,
      bankFeeTerms: order?.bankCommissionDescription ?? null,
      foreignFeeTerms: order?.foreignBankCommissionDescription ?? null,
      foreignFeeTermsCode: order?.foreignBankCommissionCode ?? null,
      taxAmount: order?.eventTaxAmount ?? null,
      paymentDetails: joinText(
        [
          order?.paymentDetailsText1,
          order?.paymentDetailsText2,
          order?.paymentDetailsText3,
          order?.paymentDetailsText4,
        ],
        '\n',
      ),
      beneficiaryId: details?.beneficiaryIdentifierData?.foreignTradeBeneficiaryId ?? null,
      beneficiaryType: order?.beneficiaryTypeDescription ?? null,
      beneficiaryStreet: joinText(
        [beneficiary?.streetName ?? beneficiary?.beneficiaryEnglishStreetName1],
        '',
      ),
      beneficiaryBuildingNumber: joinText([beneficiary?.buildingNumber], ''),
      beneficiaryCity: joinText(
        [beneficiary?.cityName ?? beneficiary?.beneficiaryEnglishCityName1],
        '',
      ),
      beneficiaryZipCode: joinText([beneficiary?.zipCode], ''),
      beneficiaryCountry: joinText(
        [
          beneficiary?.beneficiaryEnglishCountryDescription ??
            beneficiary?.beneficiaryEnglishCountryName,
        ],
        '',
      ),
      beneficiaryAccount: joinText([bank?.accountNumber], ''),
      beneficiaryBankName: joinText([bank?.englishBankName], ''),
      beneficiaryBankSwift:
        joinText([bank?.catenatedSwiftBankCode], '') ?? summary.foreignTradeBankId ?? null,
      beneficiaryBankAddress: joinText(
        [bank?.bankEnglishStreetName, bank?.bankEnglishCityName],
        ', ',
      ),
      beneficiaryBankCountry: joinText(
        [bank?.bankEnglishCountryDescription ?? bank?.bankEnglishCountryName],
        '',
      ),
      beneficiaryBankClearingId: joinText([bank?.clearingId], ''),
      rawSummary: JSON.stringify(summary),
      rawDetails: details ? JSON.stringify(details) : null,
    };
  });
  return { orders };
}

export function poalimSwiftVars(
  payload: DecoratedSwiftTransactions,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimSwiftTransactionsMutationVariables {
  const swifts = payload.swiftsList.map(s => ({
    accountNumber: bankAccount.accountNumber,
    branchNumber: bankAccount.branchNumber,
    bankNumber: bankAccount.bankNumber,

    startDate: s.startDate.toString(),
    formattedStartDate: s.formattedStartDate,
    swiftStatusCode: s.swiftStatusCode,
    swiftStatusDesc: s.swiftStatusDesc,
    amount: s.amount,
    currencyCodeCatenatedKey: s.currencyCodeCatenatedKey,
    currencyLongDescription: s.currencyLongDescription,
    chargePartyName: s.chargePartyName,
    referenceNumber: s.referenceNumber,
    transferCatenatedId: s.transferCatenatedId,
    dataOriginCode: s.dataOriginCode.toString(),
    documentTypeCode: s.documentTypeCode,

    swiftIsnSerialNumber: s.details.swiftBankDetails.swiftIsnSerialNumber,
    swiftBankCode: s.details.swiftBankDetails.swiftBankCode,
    orderCustomerName: s.details.swiftBankDetails.orderCustomerName,
    beneficiaryEnglishStreetName: s.details.swiftBankDetails.beneficiaryEnglishStreetName1,
    beneficiaryEnglishCityName: s.details.swiftBankDetails.beneficiaryEnglishCityName1,
    beneficiaryEnglishCountryName: s.details.swiftBankDetails.beneficiaryEnglishCountryName,

    swiftSendersReference20: findPoalimSwiftElement(s.details, ':20:'),
    swiftBankOperationCode23B: findPoalimSwiftElement(s.details, ':23B:'),
    swiftInstructionCode23E: findPoalimSwiftElement(s.details, ':23E:'),
    swiftValueDateCurrencyAmount32A: findPoalimSwiftElement(s.details, ':32A:'),

    swiftCurrencyInstructedAmount33B: findPoalimSwiftElement(s.details, ':33B:', true),
    swiftExchangeRate36: findPoalimSwiftElement(s.details, ':36:', true),

    swiftOrderingCustomer50K:
      findPoalimSwiftElement(s.details, ':50K:') ??
      findPoalimSwiftElement(s.details, ':50F:', true),

    swiftOrderingInstitution52A: findPoalimSwiftElement(s.details, ':52A:', true),

    swiftOrderingInstitution52D: findPoalimSwiftElement(s.details, ':52D:', true),

    swiftSendersCorrespondent53A:
      findPoalimSwiftElement(s.details, ':53B:') ??
      findPoalimSwiftElement(s.details, ':53A:', true),

    swiftReceiversCorrespondent54A: findPoalimSwiftElement(s.details, ':54A:', true),

    swiftAccountWithInstitution57:
      findPoalimSwiftElement(s.details, ':57A:') ??
      findPoalimSwiftElement(s.details, ':57D:', true),

    swiftBeneficiaryCustomer59:
      findPoalimSwiftElement(s.details, ':59:') ?? findPoalimSwiftElement(s.details, ':59F:', true),

    swiftRemittanceInformation70: findPoalimSwiftElement(s.details, ':70:', true),

    swiftDetailsOfCharges71A: findPoalimSwiftElement(s.details, ':71A:', true),

    swiftSendersCharges71F: findPoalimSwiftElement(s.details, ':71F:', true),

    swiftSendersToReceiverInformation72: findPoalimSwiftElement(s.details, ':72:', true),

    swiftRegulatoryReporting77B: findPoalimSwiftElement(s.details, ':77B:', true),
  }));
  return { swifts } as UploadPoalimSwiftTransactionsMutationVariables;
}

/**
 * Flattens `View.Meta.Security[]` into one input row per security, stamping the
 * account coordinates (the response body carries none — the account is only in
 * the request URL) and the shared `-AsOfDate`.
 */
export function poalimSecuritiesInfoVars(
  payload: PoalimSecuritiesInfoPayload,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimSecuritiesMutationVariables {
  const asOfDate = payload.View.Meta['-AsOfDate'];
  const securities = payload.View.Meta.Security.map(s => ({
    bankNumber: bankAccount.bankNumber,
    branchNumber: bankAccount.branchNumber,
    accountNumber: bankAccount.accountNumber,
    asOfDate,

    securityKey: s['-Key'],
    engName: s.EngName,
    hebName: s.HebName,
    itemType: s.ItemType,
    isEtf: s.IsEtf ?? null,
    isForeign: s.IsForeign,
    currencyCode: s.CurrencyCode,
    exchange: s.Exchange,
    equityType: s.EquityType,
    allowedOrderDirection: s.AllowedOrderDirection ?? null,
    equitySubType: s.EquitySubType,
    engSymbol: s.EngSymbol ?? null,
    hebSymbol: s.HebSymbol ?? null,
    symbol: s.Symbol ?? null,
    expirationDate: s.ExpirationDate ?? null,
    stockType: s.StockType ?? null,
    creationEquityNum: s.CreationEquityNum ?? null,
    contractType: s.ContractType ?? null,
  }));
  // No `as` cast: the payload schema types every field it reads, so this
  // mapping is checked against PoalimSecurityInput rather than asserted.
  return { securities } satisfies UploadPoalimSecuritiesMutationVariables;
}

/**
 * Flattens `Account.Execution[]` into one input row per executed activity,
 * stamping the account coordinates. The rows do carry `Branch`/`Account`, but the
 * requested account is used instead so these always agree with the other Poalim
 * uploads (and with the dedup key on the server side).
 *
 * Field names are the bank's own, misspellings included.
 */
export function poalimSecuritiesTransactionsVars(
  payload: PoalimSecuritiesTransactionsPayload,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimSecuritiesTransactionsMutationVariables {
  const transactions = payload.Account.Execution.map(t => ({
    bankNumber: bankAccount.bankNumber,
    branchNumber: bankAccount.branchNumber,
    accountNumber: bankAccount.accountNumber,

    security: t.Security,
    tradeDate: t.TradeDate,
    valueDate: t.ValueDate ?? null,
    settlementDate: t.SettlementDate ?? null,
    tradeType: t.TradeType,
    transactionType: t.TransactionType,
    nv: t.NV ?? null,
    tradePrice: t.TradePrice ?? null,
    netValueTradeCurrency: t.NetValueTradeCurrency ?? null,
    paymentType: t.PaymentType ?? null,
    paymentDate: t.PaymentDate ?? null,
    exDate: t.ExDate ?? null,
    cancelDate: t.CancelDate ?? null,

    accountName: t.AccountName ?? null,
    executingBranch: t.ExecutingBranch ?? null,
    financialAccountBranch: t.FinancialAccountBranch ?? null,
    financialAccountNumber: t.FinancialAccountNumber ?? null,

    isin: t.ISIN ?? null,
    symbol: t.Symbol ?? null,
    symbolOsi: t.SymbolOSI ?? null,
    engName: t.EngName ?? null,
    hebName: t.HebName ?? null,
    engNameFull: t.EngNameFull ?? null,
    hebNameFull: t.HebNameFull ?? null,
    securityGroup: t.SecurityGroup ?? null,
    securitySubGroup: t.SecuritySubGroup ?? null,
    issueCurrency: t.IssueCurrency ?? null,
    issuerCountry: t.IssuerCountry ?? null,
    issuerCountryCode: t.IssuerCountryCode ?? null,
    issuerExchange: t.IssuerExchange ?? null,
    exchangeCountry: t.ExchangeCountry ?? null,
    isTradable: t.IsTradable ?? null,
    isUsEquity: t.IsUSEquity ?? null,
    isJumbo: t.IsJumbo ?? null,
    impliedAssetMult: t.ImpliedAssetMult ?? null,
    expiryDate: t.ExpiryDate ?? null,

    tradeCurrency: t.TradeCurrency ?? null,
    settlementCurrency: t.SettlementCurrency ?? null,
    commissionsCurrency: t.CommissionsCurrency ?? null,
    paymentCurrency: t.PaymentCurrency ?? null,
    tradeGrossValueTradeCurrency: t.TradeGrossValueTradeCurrency ?? null,
    tradeGrossValueNis: t.TradeGrossValueNIS ?? null,
    netValueNis: t.NetValueNIS ?? null,
    netValueSettlementCurrency: t.NetValueSettlementCurrency ?? null,
    settlementPrice: t.SettlementPrice ?? null,
    tradeCommissionPercent: t.TradeCommissionPercent ?? null,
    tradeCommissionValueNis: t.TradeCommissionValueNIS ?? null,
    tradeCommissionValueTradeCurrency: t.TradeCommissionValueTradeCurrency ?? null,
    agentCommissionValueTradeCurrency: t.AgentCommissionValueTradeCurrency ?? null,
    managementFeesPercent: t.ManagementFeesPercent ?? null,
    managementFeesValueNis: t.ManagementFeesValueNIS ?? null,
    managementFeesValueTradeCurrency: t.ManagementFeesValueTradeCurrency ?? null,
    israeTaxValue: t.IsraeTaxValue ?? null,
    israelTaxPercent: t.IsraelTaxPercent ?? null,
    israelTaxValueByPaymentsSettlementCurrency:
      t.IsraelTaxValueByPaymentsSettlementCurrency ?? null,
    foreignTaxPercent: t.ForeignTaxPercent ?? null,
    foreignTaxValueSettlementCurrency: t.ForeignTaxValueSettlementCurrency ?? null,
    capitalTaxPercent: t.CapitalTaxPercent ?? null,
    capitalTaxValueSettlementCurrency: t.CapitalTaxValueSettlementCurrency ?? null,
    postDeductionTaxValueNis: t.PostDeductionTaxValueNIS ?? null,
    previousActionsDeductions: t.PreviousActionsDeductions ?? null,
    postActionDeductionBalance: t.PostActionDeductionBalance ?? null,
    nominalProfitLossNis: t.NominalProfitLossNIS ?? null,
    nominalProfitLossLinkage: t.NominalProfitLossLinkage ?? null,
    realProfitLossNis: t.RealProfitLossNIS ?? null,
    accumulatedInterest: t.AccumulatedInterest ?? null,
    fundPlusAccumulatedInerestValue: t.FundPlusAccumulatedInerestValue ?? null,
    peymentPecentage: t.PeymentPecentage ?? null,
    paymentLinkingValue: t.PaymentLinkingValue ?? null,
    exDateBalance: t.ExDateBalance ?? null,
    issueCurrencyToTradeCurrencyRate: t.IssueCurrencyToTradeCurrencyRate ?? null,
    tradeCurrnecyRate: t.TradeCurrnecyRate ?? null,
    personalCurrencyRate: t.PersonalCurrencyRate ?? null,

    paymentName: t.PaymentName ?? null,
    orderOrigin: t.OrderOrigin ?? null,
    orderType: t.OrderType ?? null,
    orderSubject: t.OrderSubject ?? null,
    orderedNv: t.OrderedNV ?? null,
    executedNv: t.ExecutedNV ?? null,
    orderedValue: t.OrderedValue ?? null,
    executionDate: t.ExecutionDate ?? null,
    lastTranactionDate: t.LastTranactionDate ?? null,
    isCancelTransaction: t.IsCancelTransaction ?? null,
  }));
  // No `as` cast: the payload schema types every field it reads, so this
  // mapping is checked against PoalimSecurityTransactionInput rather than asserted.
  return { transactions } satisfies UploadPoalimSecuritiesTransactionsMutationVariables;
}

function transformIsracardAmexTransaction(
  t:
    | Exclude<
        IsracardCardsTransactionsList['CardsTransactionsListBean']['Index0']['CurrentCardTransactions'][0]['txnIsrael'],
        null | undefined
      >[0]
    | Exclude<
        IsracardCardsTransactionsList['CardsTransactionsListBean']['Index0']['CurrentCardTransactions'][0]['txnAbroad'],
        null | undefined
      >[0],
  card: string,
): IsracardTransactionInput {
  const inputTransaction: IsracardTransactionInput = {
    card,
    specificDate: t.specificDate,
    cardIndex: Number.parseInt(t.cardIndex, 10),
    dealsInbound: t.dealsInbound,
    supplierId: t.supplierId ? Number(t.supplierId) : null,
    supplierName: t.supplierName,
    dealSumType: t.dealSumType,
    paymentSumSign: t.paymentSumSign,
    purchaseDate: t.purchaseDate,
    fullPurchaseDate: t.fullPurchaseDate,
    moreInfo: t.moreInfo,
    horaatKeva: t.horaatKeva,
    voucherNumber: t.voucherNumber ? Number(t.voucherNumber) : null,
    voucherNumberRatz: t.voucherNumberRatz ? Number(t.voucherNumberRatz) : null,
    solek: t.solek,
    purchaseDateOutbound: t.purchaseDateOutbound,
    fullPurchaseDateOutbound: t.fullPurchaseDateOutbound,
    currencyId: t.currencyId,
    currentPaymentCurrency: t.currentPaymentCurrency,
    city: t.city,
    supplierNameOutbound: t.supplierNameOutbound,
    fullSupplierNameOutbound: t.fullSupplierNameOutbound,
    paymentDate: t.paymentDate,
    fullPaymentDate: t.fullPaymentDate,
    isShowDealsOutbound: t.isShowDealsOutbound,
    adendum: t.adendum,
    voucherNumberRatzOutbound: t.voucherNumberRatzOutbound
      ? Number(t.voucherNumberRatzOutbound)
      : null,
    isShowLinkForSupplierDetails: t.isShowLinkForSupplierDetails,
    dealSum: t.dealSum,
    paymentSum: t.paymentSum,
    fullSupplierNameHeb: t.fullSupplierNameHeb,
    dealSumOutbound: t.dealSumOutbound,
    paymentSumOutbound: t.paymentSumOutbound,
    isHoraatKeva: t.isHoraatKeva,
    stage: t.stage,
    returnCode: t.returnCode,
    message: t.message,
    returnMessage: t.returnMessage,
    displayProperties: t.displayProperties,
    tablePageNum: t.tablePageNum === '0' ? false : true,
    isError: t.isError,
    isCaptcha: t.isCaptcha,
    isButton: t.isButton,
    siteName: t.siteName,
    kodMatbeaMekori: t.kodMatbeaMekori ?? null,
    esbServicesCall: t.EsbServicesCall ?? null,
  };

  // remove known unstable keys from input transaction
  const optionalTransactionKeys = [
    'clientIpAddress',
    'bcKey',
    'chargingDate',
    'requestNumber',
    'accountErrorCode',
    'monthlyRefundCardIndex',
    'id',
    'EsbServicesCall', // renamed to esbServicesCall above, to coerce to camelCase
  ];

  for (const key of optionalTransactionKeys) {
    if (inputTransaction[key as keyof IsracardTransactionInput] !== undefined) {
      delete inputTransaction[key as keyof IsracardTransactionInput];
    }
  }

  return inputTransaction;
}

// Isracard / Amex: CardsTransactionsListBean → flatten to per-transaction rows.
// Each row gets `card` (the 4-digit card identifier from cardNumberList),
// matching the `card` column the legacy scraper writes.
function flattenIsracardAmexPayloads(
  payloads: IsracardCardsTransactionsList[],
): IsracardTransactionInput[] {
  return payloads.flatMap(p => {
    const cardNumbers = p.CardsTransactionsListBean.cardNumberList.map(c => c.match(/\d{4}/)?.[0]);
    return Object.keys(p.CardsTransactionsListBean)
      .filter(k => /^Index\d+$/.test(k))
      .flatMap(k => {
        const card = cardNumbers[Number(k.slice(5))]; // 'Index0' → 0 → cardNumbers[0]
        if (!card) {
          throw new Error(`Missing card number for ${k} in Isracard payload`);
        }
        const idx = p.CardsTransactionsListBean[
          k
        ] as IsracardCardsTransactionsList['CardsTransactionsListBean']['Index0'];
        return idx.CurrentCardTransactions.flatMap(cardGroup => {
          const israelTxns = (cardGroup.txnIsrael ?? []).map(t =>
            transformIsracardAmexTransaction(t, card),
          );
          const abroadTxns = (cardGroup.txnAbroad ?? []).map(t =>
            transformIsracardAmexTransaction(t, card),
          );
          return [...israelTxns, ...abroadTxns];
        });
      });
  });
}

export function isracardVars(
  payloads: IsracardCardsTransactionsList[],
): UploadIsracardTransactionsMutationVariables {
  return { transactions: flattenIsracardAmexPayloads(payloads) };
}

export function amexVars(
  payloads: IsracardCardsTransactionsList[],
): UploadAmexTransactionsMutationVariables {
  return { transactions: flattenIsracardAmexPayloads(payloads) };
}

export function calVars(payload: CalPayload) {
  // CalPayload is { card, month, transactions[] }[] — flatten to per-transaction rows.
  // Each row gets `card` from the outer entry so the server knows which card it belongs to.
  const transactions = payload.flatMap(entry =>
    entry.transactions.map(t => ({
      ...t,
      card: entry.card,
      // Coerce numeric string fields
      trnAmt: t.trnAmt == null ? null : String(t.trnAmt),
      amtBeforeConvAndIndex:
        t.amtBeforeConvAndIndex == null ? null : String(t.amtBeforeConvAndIndex),
      cashAccountTrnAmt: t.cashAccountTrnAmt == null ? null : String(t.cashAccountTrnAmt),
    })),
  );
  return { transactions };
}

export function discountVars(payload: DiscountPayload) {
  // DiscountPayload is { accountNumber, month, balance, transactions[] }[] — flatten.
  // The scraper returns PascalCase field names (OperationDate, etc.); map to camelCase
  // to match the GraphQL input type and DB column conventions.
  const transactions = payload.flatMap(entry =>
    entry.transactions.map(t => {
      const raw = t as Record<string, unknown>;
      return {
        accountNumber: entry.accountNumber,
        operationDate: raw['OperationDate'] ?? null,
        valueDate: raw['ValueDate'] ?? null,
        operationCode: raw['OperationCode'] ?? null,
        operationDescription: raw['OperationDescription'] ?? null,
        operationDescription2: raw['OperationDescription2'] ?? null,
        operationDescription3: raw['OperationDescription3'] ?? null,
        operationBranch: raw['OperationBranch'] ?? null,
        operationBank: raw['OperationBank'] ?? null,
        channel: raw['Channel'] ?? null,
        channelName: raw['ChannelName'] ?? null,
        checkNumber: raw['CheckNumber'] ?? null,
        instituteCode: raw['InstituteCode'] ?? null,
        operationAmount: raw['OperationAmount'] == null ? null : String(raw['OperationAmount']),
        balanceAfterOperation:
          raw['BalanceAfterOperation'] == null ? null : String(raw['BalanceAfterOperation']),
        operationNumber: raw['OperationNumber'] ?? null,
        branchTreasuryNumber: raw['BranchTreasuryNumber'] ?? null,
        urn: raw['Urn'] ?? null,
        operationDetailsServiceName: raw['OperationDetailsServiceName'] ?? null,
        commissionChannelCode: raw['CommissionChannelCode'] ?? null,
        commissionChannelName: raw['CommissionChannelName'] ?? null,
        commissionTypeName: raw['CommissionTypeName'] ?? null,
        businessDayDate: raw['BusinessDayDate'] ?? null,
        eventName: raw['EventName'] ?? null,
        categoryCode: raw['CategoryCode'] ?? null,
        categoryDescCode: raw['CategoryDescCode'] ?? null,
        categoryDescription: raw['CategoryDescription'] ?? null,
        operationDescriptionToDisplay: raw['OperationDescriptionToDisplay'] ?? null,
        operationOrder: raw['OperationOrder'] ?? null,
        isLastSeen: raw['IsLastSeen'] ?? null,
      };
    }),
  );
  return { transactions };
}

export function maxVars(payload: MaxPayload) {
  // MaxPayload is { accountNumber, txns[] }[] — flatten to per-transaction rows.
  const transactions = payload.flatMap(entry =>
    entry.txns.map(rawT => {
      const { dealData, merchantData, runtimeReference, ...t } = rawT;
      const transaction: MaxTransactionInput = {
        ...t,
        ethocaInd: t.ethocaInd ?? false,
        isRegisterCh: t.isRegisterCh ?? false,
        isSpreadingAutorizationAllowed: t.isSpreadingAutorizationAllowed ?? false,
        spreadTransactionByCampainInd: t.spreadTransactionByCampainInd ?? false,
        paymentDate: t.paymentDate ?? null,
        dealDataAcq: dealData?.acq ?? null,
        dealDataAdjustmentAmount: dealData?.adjustmentAmount ?? null,
        dealDataAdjustmentType: dealData?.adjustmentType ?? null,
        dealDataAmount: dealData?.amount ?? null,
        dealDataAmountIls: dealData?.amountIls ?? null,
        dealDataAmountLeft: dealData?.amountLeft ?? null,
        dealDataArn: dealData?.arn ?? null,
        dealDataAuthorizationNumber: dealData?.authorizationNumber ?? null,
        dealDataCardName: dealData?.cardName ?? null,
        dealDataCardToken: dealData?.cardToken ?? null,
        dealDataCommissionVat: dealData?.commissionVat ?? null,
        dealDataDirectExchange: dealData?.directExchange ?? null,
        dealDataExchangeCommissionAmount: dealData?.exchangeCommissionAmount ?? null,
        dealDataExchangeCommissionMaam: dealData?.exchangeCommissionMaam ?? null,
        dealDataExchangeCommissionType: dealData?.exchangeCommissionType ?? null,
        dealDataExchangeDirect: dealData?.exchangeDirect ?? null,
        dealDataExchangeRate: dealData?.exchangeRate ?? null,
        dealDataIndexRateBase: dealData?.indexRateBase ?? null,
        dealDataIndexRatePmt: dealData?.indexRatePmt ?? null,
        dealDataInterestAmount: dealData?.interestAmount ?? null,
        dealDataIsAllowedSpreadWithBenefit: dealData?.isAllowedSpreadWithBenefit ?? null,
        dealDataIssuerCurrency: dealData?.issuerCurrency ?? null,
        dealDataIssuerExchangeRate: dealData?.issuerExchangeRate ?? null,
        dealDataOriginalTerm: dealData?.originalTerm ? dealData?.originalTerm.toString() : null,
        dealDataPercentMaam: dealData?.percentMaam ?? null,
        dealDataPlan: dealData?.plan ?? null,
        dealDataPosEntryEmv: dealData?.posEntryEmv ?? null,
        dealDataProcessingDate: dealData?.processingDate ?? null,
        dealDataPurchaseAmount: dealData?.purchaseAmount ?? null,
        dealDataPurchaseTime: dealData?.purchaseTime ?? null,
        dealDataRefNbr: dealData?.refNbr ?? null,
        dealDataShowCancelDebit: dealData?.showCancelDebit ?? null,
        dealDataShowSpread: dealData?.showSpread ?? null,
        dealDataShowSpreadBenefitButton: dealData?.showSpreadBenefitButton ?? null,
        dealDataShowSpreadButton: dealData?.showSpreadButton ?? null,
        dealDataShowSpreadForLeumi: dealData?.showSpreadForLeumi ?? null,
        dealDataTdmCardToken: dealData?.tdmCardToken ?? null,
        dealDataTdmTransactionType: dealData?.tdmTransactionType ?? null,
        dealDataTransactionType: dealData?.transactionType ?? null,
        dealDataTxnCode: dealData?.txnCode ?? null,
        dealDataUserName: dealData?.userName ?? null,
        dealDataWithdrawalCommissionAmount: dealData?.withdrawalCommissionAmount ?? null,

        merchantAddress: merchantData.address,
        merchantCoordinates: merchantData.coordinates,
        merchantMaxPhone: merchantData.maxPhone ?? false,
        merchant: merchantData.merchant,
        merchantCommercialName: merchantData.merchantCommercialName,
        merchantNumber: merchantData.merchantNumber,
        merchantPhone: merchantData.merchantPhone,
        merchantTaxId: merchantData.merchantTaxId ?? '',

        runtimeReferenceInternalId: runtimeReference.id,
        runtimeReferenceType: runtimeReference.type,
        // Coerce numeric string fields
        actualPaymentAmount: t.actualPaymentAmount == null ? null : String(t.actualPaymentAmount),
        // dealDataAmount: t.dealDataAmount == null ? null : String(t.dealDataAmount),
        // dealDataAmountIls: t.dealDataAmountIls == null ? null : String(t.dealDataAmountIls),
      };
      return transaction;
    }),
  );
  return { transactions };
}

export const UPLOAD_LEUMI_ILS = /* GraphQL */ `
  mutation UploadLeumiIlsTransactions($transactions: [LeumiIlsTransactionInput!]!) {
    uploadLeumiIlsTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_LEUMI_FOREIGN = /* GraphQL */ `
  mutation UploadLeumiForeignTransactions($transactions: [LeumiForeignTransactionInput!]!) {
    uploadLeumiForeignTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

export const UPLOAD_LEUMI_CREDITCARD = /* GraphQL */ `
  mutation UploadLeumiCreditCardTransactions($transactions: [LeumiCreditCardTransactionInput!]!) {
    uploadLeumiCreditCardTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

/** `24/11/2026` or `24/11/26` → `2026-11-24`. */
function leumiSlashDate(value: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(value);
  if (!match) throw new Error(`Not a Leumi date: "${value}"`);
  const [, day, month, year] = match;
  return `${year!.length === 2 ? `20${year}` : year}-${month}-${day}`;
}

const ISRAEL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });

/**
 * The bank sends card dates as the UTC instant of midnight in Israel
 * (`2026-10-05T21:00:00.003Z` is 6 October). The calendar day is read in Israel time, so it
 * does not depend on where this app runs.
 */
function leumiIsraelDate(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) throw new Error(`Not a Leumi timestamp: "${instant}"`);
  return ISRAEL_DATE.format(date);
}

/** `1,234.56` → `1234.56`; an empty cell is 0. */
function leumiAmount(value: string): number {
  return value === '' ? 0 : parseLeumiAmount(value);
}

export function leumiIlsVars(ilsData: LeumiIlsData[]): UploadLeumiIlsTransactionsMutationVariables {
  const transactions = ilsData.flatMap(({ accountNumber, transactions: txns }) =>
    txns.map(t => ({
      accountNumber,
      date: leumiSlashDate(t.DateSO),
      effectiveDate: leumiSlashDate(t.EffectiveDateSO),
      amount: t.Amount,
      credit: t.Credit,
      debit: t.Debit,
      description: t.Description,
      additionalData: t.AdditionalData ?? undefined,
      runningBalance: t.RunningBalance,
      referenceNumber: String(t.ReferenceNumberLong),
      checkNumber: String(t.CheckNumberLong),
      fitid: t.FITID,
      typeCode: t.TypeInt,
      additionalActivityType: t.AdditionalActivityTypeInt,
      extensionTypeCode: t.ExtensionTypeCode,
      segmentationFlag: t.SegmentationFlagInt,
      creditCardIndex: t.CreditCardIndex,
      ifLink: t.IfLinkInt,
    })),
  );
  return { transactions };
}

export function leumiForeignVars(
  foreignData: LeumiForeignData[],
): UploadLeumiForeignTransactionsMutationVariables {
  const transactions = foreignData.flatMap(({ accountNumber, activity }) =>
    activity.transactions.map(t => ({
      accountNumber,
      currency: activity.currency,
      date: leumiSlashDate(t.date),
      description: t.description,
      reference: t.reference,
      debit: leumiAmount(t.debit),
      credit: leumiAmount(t.credit),
      balance: leumiAmount(t.balance),
    })),
  );
  return { transactions };
}

export function leumiCreditCardVars(
  creditCardData: LeumiCreditCardData[],
): UploadLeumiCreditCardTransactionsMutationVariables {
  const transactions = creditCardData.flatMap(card =>
    card.transactions.map(({ chargeCurrency, tableId, transaction: t }) => ({
      cardLast4: card.cardLast4,
      relatedAccountNumber: card.relatedAccountNumber,
      cardTransactionId: t.CardTransactionId,
      dealDate: leumiIsraelDate(t.DateDealUTC),
      debitDate: leumiIsraelDate(t.DebitCardDebitPeriodUTC),
      merchantName: t.DebitCardFirmName.trim(),
      dealDescription: t.DealDescription,
      dealAmount: t.AmountDouble,
      dealCurrencyCode: t.TransactionCurrency,
      chargeAmount: t.NextPaymentAmountDouble,
      chargeCurrency,
      transactionType: t.TypeOfTransaction,
      tableId,
    })),
  );
  return { transactions };
}

export function otsarIlsVars(
  ilsData: OtsarHahayalIlsData[],
): UploadOtsarHahayalIlsTransactionsMutationVariables {
  const transactions = ilsData.flatMap(({ account, accountType, transactions: txns }) =>
    txns.map(t => ({
      accountNumber: Number(account.account),
      accountType,
      branchNumber: Number(account.branch),
      actionCode: t.ActionCode,
      bfbSource: t.bfbSource,
      closingBalance: t.closingBalance,
      correspondentAccount: t.CorrespondentAccount,
      correspondentAccountType: t.CorrespondentAccountType,
      correspondentBank: t.CorrespondentBank,
      correspondentBranch: t.CorrespondentBranch,
      creditAmount: t.creditAmount,
      // The bank sends null for these texts on some transactions and blanks on others. The server
      // requires a string, and an empty one means the same to it.
      customerName: t.CustomerName ?? '',
      dateOfBusinessDay: t.dateOfBusinessDay,
      dateOfRegistration: t.dateOfRegistration,
      debitAmount: t.debitAmount,
      depositorId: t.DepositorId,
      description: t.description,
      drillDownUrl: t.drillDownUrl,
      drillDownData: t.drillDownData == null ? undefined : JSON.stringify(t.drillDownData),
      firstTransactionOfDay: t.firstTransactionOfDay,
      lastTransactionOfDay: t.lastTransactionOfDay,
      name: t.Name ?? '',
      openingBalance: t.openingBalance,
      operationSource: t.OprationSource,
      originReference: t.originReference ?? undefined,
      reference: t.reference,
      salaryInd: t.SalaryInd,
      transactionReason: t.TransactionReason ?? '',
      transactionSource: t.transactionSource,
    })),
  );
  return { transactions };
}

export function otsarForeignVars(
  foreignData: ForeignAccountData[],
): UploadOtsarHahayalForeignTransactionsMutationVariables {
  const transactions = foreignData.flatMap(({ metadata, transactions: txns }) =>
    txns.map(t => ({
      account: metadata.account,
      branch: metadata.branch,
      accountType: metadata.accountType,
      currency: metadata.currency,
      openingBalance: metadata.openingBalance,
      balance: t.balance ?? undefined,
      valueDate: t.valueDate,
      credit: t.credit,
      debit: t.debit,
      description: t.description,
      sp: t.sp ?? undefined,
      reference: t.reference,
      date: t.date,
      subTransactions: JSON.stringify(t.subTransactions),
    })),
  );
  return { transactions };
}

/**
 * Returns a plain array (the generated variables type also allows a single object), so that a
 * pending restatement's `incomingIndex` can be read back against it.
 */
export function otsarCreditCardVars(creditCardData: OtsarHahayalCreditCardData[]): {
  transactions: OtsarHahayalCreditCardTransactionInput[];
} {
  const transactions = creditCardData.flatMap(({ card, dealGroup, transactions: txns }) =>
    txns.map(t => ({
      resourceId: card.resourceId,
      maskedPan: card.maskedPan,
      cardType: card.cardType,
      dealGroup,
      date: t.date,
      chargeDate: t.chargeDate,
      name: t.name,
      dealAmount: t.dealAmount,
      chargeAmount: t.chargeAmount,
      notes: t.notes,
      walletType: t.walletType,
      chargeCurrency: t.chargeCurrency,
      dealCurrency: t.dealCurrency,
      counter: t.counter ?? 0,
    })),
  );
  return { transactions };
}

/**
 * Maps `savingsAndCurrentProductsTaxEvents[]` 1:1 onto upload rows. The rows carry
 * no account, so the requested account is stamped on; `executingDate` (yyyymmdd)
 * becomes an ISO date. Field names are the bank's own, `crditAmount` included.
 */
export function poalimDepositTaxEventsVars(
  payload: PoalimDepositsTaxEventsPayload,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimDepositTaxEventsMutationVariables {
  const events = payload.savingsAndCurrentProductsTaxEvents.map(e => {
    const d = String(e.executingDate);
    return {
      bankNumber: bankAccount.bankNumber,
      branchNumber: bankAccount.branchNumber,
      accountNumber: bankAccount.accountNumber,
      eventSerialNumber: e.eventSerialNumber,
      executingDate: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
      formattedExecutingDate: e.formattedExecutingDate ?? null,
      actionTypeDescription: e.actionTypeDescription,
      shortProductName: e.shortProductName ?? null,
      taxActionTypeDescription: e.taxActionTypeDescription ?? null,
      taxEventAmount: e.taxEventAmount,
      debitCurrencyShortedDescription: e.debitCurrencyShortedDescription ?? null,
      debitAmount: e.debitAmount,
      crditAmount: e.crditAmount,
      additionalInformationExistenceSwitch: e.additionalInformationExistenceSwitch ?? null,
    };
  });
  return { events } satisfies UploadPoalimDepositTaxEventsMutationVariables;
}

export const UPLOAD_PAYONEER = /* GraphQL */ `
  mutation UploadPayoneerTransactions($transactions: [PayoneerTransactionInput!]!) {
    uploadPayoneerTransactions(transactions: $transactions) {
      inserted
      skipped
      insertedIds
      insertedTransactions {
        id
        date
        description
        amount
        account
        chargeId
      }
      changedTransactions {
        id
        chargeId
        valueDateRestatement {
          oldValueDate
          newValueDate
          ledgerBuilt
          inLockedPeriod
        }
        changedFields {
          field
          oldValue
          newValue
        }
      }
    }
  }
`;

/**
 * One Payoneer activity item as the server stores it. `amount` is the change to the balance,
 * fee included, and `fee` is what Payoneer took out of it, always as a deduction: the details
 * report it negative on the main data but positive on some screens.
 */
export function toPayoneerTransactionInput(item: PayoneerActivityItem): PayoneerTransactionInput {
  const main = item.details.activityMainData;
  const details = item.details.activityDetails ?? {};
  return {
    accountId: String(main.EntityId),
    transactionId: String(main.ActivityItemId),
    activityType: main.ActivityTypeId,
    status: main.ActivityItemStatus ?? null,
    activityDate: main.ActivityDate,
    currency: main.Currency,
    amount: main.Amount,
    fee: main.Fee ? -Math.abs(main.Fee) : 0,
    balance: main.Balance ?? null,
    description: item.description,
    counterpartyName: details.InitiatorName ?? details.DisplayName ?? null,
    paymentDescription:
      details.PaymentDescription ?? details.UserDescription ?? main.UserDescription ?? null,
    receivingAccount: details.PseudoAccount ?? main.GLPSAccountNumber ?? null,
    transferId: details.LoadId ?? null,
    targetAccount: details.AccountNumber ?? null,
    grossAmount: details.SourceAmount ?? null,
    amountSent: details.AmountLoaded ?? null,
    rawData: JSON.stringify(item.details),
  };
}

export function payoneerVars(data: PayoneerData): UploadPayoneerTransactionsMutationVariables {
  return { transactions: data.items.map(toPayoneerTransactionInput) };
}

// ── API key check ────────────────────────────────────────────────────────────

/** The business an API key belongs to: the one membership the server gives a key. */
export const API_KEY_BUSINESS = /* GraphQL */ `
  query ScraperApiKeyBusiness {
    userContext {
      memberships {
        businessId
        businessName
      }
    }
  }
`;

// ── Account set-up check ─────────────────────────────────────────────────────

export const SCRAPER_ACCOUNTS_SET_UP = /* GraphQL */ `
  query ScraperAccountsSetUp($source: ScraperAccountSource!, $accounts: [ScraperAccountInput!]!) {
    scraperAccountsSetUp(source: $source, accounts: $accounts) {
      businessId
      missing {
        accountNumber
        accountType
        reason
        setUpAs {
          bankNumber
          branchNumber
        }
      }
    }
  }
`;

export function poalimTransferBeneficiariesVars(
  payload: HapoalimForeignTransferBeneficiaries,
  bankAccount: {
    bankNumber: number;
    branchNumber: number;
    accountNumber: number;
  },
): UploadPoalimForeignTransferBeneficiariesMutationVariables {
  const beneficiaries = payload.beneficiariesData.map(beneficiary => ({
    bankNumber: bankAccount.bankNumber,
    branchNumber: bankAccount.branchNumber,
    accountNumber: bankAccount.accountNumber,
    beneficiaryId: beneficiary.foreignTradeBeneficiaryId,
    beneficiaryExtensionId: joinText([beneficiary.foreignTradeBeneficiaryExtensionId], ''),
    name: beneficiary.beneficiaryEnglishName,
    typeCode: beneficiary.beneficiaryTypeCode ?? null,
    typeDescription: joinText([beneficiary.beneficiaryTypeDescription], ''),
    relationshipCode: beneficiary.beneficiaryCorporationRelationshipTypeCode ?? null,
    relationshipDescription: joinText([beneficiary.beneficiaryCorporationRelationshipTypeDesc], ''),
    country: joinText([beneficiary.beneficiaryEnglishCountryDescription], ''),
    beneficiaryAccount: joinText([beneficiary.accountNumber], ''),
    bankName: joinText([beneficiary.englishBankName], ''),
    bankId: joinText([beneficiary.catenatedSwiftBankCode ?? beneficiary.foreignTradeBankId], ''),
    bankCountry: joinText([beneficiary.bankEnglishCountryDescription], ''),
    lastTransferDate: poalimDateToIso(beneficiary.lastTransferDate),
    raw: JSON.stringify(beneficiary),
  }));
  return { beneficiaries };
}
