import { commitLocalUpdate, graphql } from 'react-relay';
import { createOperationDescriptor, getRequest, type Environment } from 'relay-runtime';
import type { ChargeRows_charges$data } from '../__generated__/ChargeRows_charges.graphql.js';
import type { ChargeRowsDeferred_charge$data } from '../__generated__/ChargeRowsDeferred_charge.graphql.js';
import type { ChargeRowsDiscussions_charge$data } from '../__generated__/ChargeRowsDiscussions_charge.graphql.js';
import type { CounterpartyProps } from '../../components/charges/cells/counterparty.js';
import { getDateProps } from '../../components/charges/cells/date.js';
import type { ChargeRow, SavedCharge } from '../../components/charges/charges-table.js';
import {
  shouldHaveCounterparty,
  shouldHaveTaxCategory,
  shouldHaveVat,
} from '../../components/charges/utils.js';

/**
 * What a row of the charges table shows as soon as the charge loads. One fragment for the whole
 * row, not one per cell: the cells are the shared, plain-props ones of `components/charges/cells`,
 * and the table needs every row's values at once to sort by a column.
 */
export const chargeRowsFragment = graphql`
  fragment ChargeRows_charges on Charge @relay(plural: true) {
    __typename
    id
    accountantApproval
    minEventDate
    minDebitDate
    minDocumentsDate
    maxEventDate
    maxDebitDate
    maxDocumentsDate
    totalAmount {
      raw
      currency
    }
    ... on CreditcardBankCharge {
      validCreditCardAmount
    }
    vat {
      raw
    }
    counterparty {
      __typename
      id
      name
    }
    ... on ForeignSecuritiesCharge {
      counterparties {
        __typename
        id
        name
      }
    }
    userDescription
    tags {
      id
      name
      namePath
    }
    taxCategory {
      id
      name
    }
    ... on BusinessTripCharge {
      businessTrip {
        id
        name
      }
    }
    ... on BankDepositCharge {
      deposit {
        id
        name
      }
    }
    metadata {
      transactionsCount
      documentsCount
      ledgerCount
      miscExpensesCount
      depreciationRecordsCount
    }
    validationData {
      missingInfo
    }
  }
`;

/**
 * The two parts of a row that are slow to compute, the ledger validation and the suggestions. The
 * list spreads this with `@defer`, so the rows show without waiting for them.
 */
export const chargeRowDeferredFragment = graphql`
  fragment ChargeRowsDeferred_charge on Charge {
    id
    metadata {
      invalidLedger
    }
    missingInfoSuggestions {
      description
      tags {
        id
        name
        namePath
      }
    }
    counterpartySuggestion {
      counterparty {
        __typename
        id
        name
      }
      transactionIds
    }
  }
`;

/**
 * The discussion counter of a row (V1 to V3): how many discussions the charge shows, on itself and
 * on the documents and transactions it holds, and how many are open issues. A deferred part of its
 * own, so that the counter neither slows the rows' first paint nor waits for the slower ledger
 * fields above. It stays out of `ChargeRows_charges`: a charge mutation's result does not carry it
 * (see `writeSavedCharge`).
 */
export const chargeRowDiscussionsFragment = graphql`
  fragment ChargeRowsDiscussions_charge on Charge {
    id
    discussionSummary {
      total
      open
    }
  }
`;

/**
 * One charge again from the server, for after an edit: its row, then the row's deferred parts, and
 * with `withDetails` its expanded details too (`charge-expansion.ts`), so that a charge whose
 * details are open is brought up to date in one request.
 */
export const chargeRowRefetchQuery = graphql`
  query ChargeRowsRefetchQuery($id: ID!, $withDetails: Boolean!) {
    node(id: $id) {
      # An alias each, as Relay asks for a fragment on Charge under a field that returns any Node.
      ...ChargeRows_charges @alias(as: "row")
      ...ChargeRowsDeferred_charge @alias(as: "deferred") @defer
      ...ChargeRowsDiscussions_charge @alias(as: "discussions") @defer
      ...ChargeExpansion_charge @alias(as: "details") @include(if: $withDetails)
    }
  }
`;

/**
 * Several charges again from the server in one request, after an action on many at once: each
 * one's row, then its deferred parts. The answer lands in the store under each charge's id, where
 * the rows read it, as `chargeRowRefetchQuery`'s does. Details that are open are not fetched again,
 * as a batch action's own refresh never did.
 */
export const chargeRowsBatchRefetchQuery = graphql`
  query ChargeRowsBatchRefetchQuery($ids: [UUID!]!) {
    chargesByIDs(chargeIDs: $ids) {
      ...ChargeRows_charges
      ...ChargeRowsDeferred_charge @defer
    }
  }
`;

/**
 * Only ever written, never fetched: its shape is how a charge that a urql mutation handed back
 * (the fields of a row, see `ChargeMutationResultFields`) is filed into the store. `Query.charge`
 * returns a `Charge`, the type the row fragment is on, so the payload needs nothing but the charge.
 */
const chargeRowWriteQuery = graphql`
  query ChargeRowsWriteQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      ...ChargeRows_charges
    }
  }
`;

/**
 * Writes a charge that a mutation handed back into the store, so its row shows the edit with no
 * request. The mutation ran through urql; its result carries the fields `ChargeRows_charges`
 * selects, which a test keeps true.
 */
export function writeSavedCharge(environment: Environment, saved: SavedCharge): void {
  const charge = saved as unknown as { id: string; __typename: string };
  environment.commitPayload(
    createOperationDescriptor(getRequest(chargeRowWriteQuery), { chargeId: charge.id }),
    {
      charge: {
        ...charge,
        // Relay asks the server, with every fragment on an interface, whether the object's type
        // implements it, and keeps the answer per type. This is that answer for `Charge`, under
        // the name the compiler gives it. A payload without it is read as "this type is not a
        // Charge", and from then on `node(id:)` reads every charge of the type as not being one:
        // the details under its row show an error. A urql result does not carry it, so it is
        // added here.
        [IS_CHARGE]: charge.__typename,
      },
    },
  );
}

/** Relay's response key for "this type implements `Charge`" (the `abstractKey` in its artifacts). */
const IS_CHARGE = '__isCharge';

/** Writes a charge's new accountant status into the store. */
export function writeAccountantApproval(
  environment: Environment,
  chargeId: string,
  status: ChargeData['accountantApproval'],
): void {
  commitLocalUpdate(environment, store => {
    store.get(chargeId)?.setValue(status, 'accountantApproval');
  });
}

type ChargeData = ChargeRows_charges$data[number];

/** What a row's cells call after they changed the charge (see `ChargeRow` in the charges table). */
export type ChargeRowHandlers = Pick<
  ChargeRow,
  'onChange' | 'onSaved' | 'onApprovalSaved' | 'onChangeWithExpansion' | 'onDelete'
>;

/**
 * The cells' props for one charge. `deferred` is the charge's deferred part once it has arrived;
 * until then the row shows without a suggestion or a ledger verdict. `discussions` is the
 * counter's, which arrives on its own: until then the row shows no counter.
 */
export function toChargeRow(
  charge: ChargeData,
  deferred: ChargeRowsDeferred_charge$data | undefined,
  handlers: ChargeRowHandlers,
  discussions?: ChargeRowsDiscussions_charge$data,
): ChargeRow {
  const type = charge.__typename as ChargeRow['type'];
  const missing = (info: ChargeMissingInfo): boolean | undefined =>
    charge.validationData?.missingInfo.includes(info);
  const suggestions = deferred?.missingInfoSuggestions;

  return {
    id: charge.id,
    ...handlers,
    type,
    date: getDateProps({
      minDebitDate: charge.minDebitDate,
      minEventDate: charge.minEventDate,
      minDocumentsDate: charge.minDocumentsDate,
      maxDebitDate: charge.maxDebitDate,
      maxEventDate: charge.maxEventDate,
      maxDocumentsDate: charge.maxDocumentsDate,
    }),
    amount: charge.totalAmount
      ? {
          value: charge.totalAmount.raw,
          currency: charge.totalAmount.currency,
          shouldValidate: charge.__typename === 'CreditcardBankCharge',
          isValid:
            charge.__typename === 'CreditcardBankCharge'
              ? (charge.validCreditCardAmount ?? undefined)
              : undefined,
        }
      : undefined,
    vat: shouldHaveVat(type)
      ? {
          value: charge.vat?.raw,
          currency: charge.totalAmount?.currency,
          missingInfo: missing('VAT'),
          amountValue: charge.totalAmount?.raw,
        }
      : undefined,
    counterparty: shouldHaveCounterparty(type)
      ? {
          counterparty: charge.counterparty ? toEntity(charge.counterparty) : undefined,
          counterparties:
            charge.__typename === 'ForeignSecuritiesCharge'
              ? charge.counterparties?.map(toEntity)
              : undefined,
          type,
          isMissing: missing('COUNTERPARTY'),
          suggestion: deferred?.counterpartySuggestion
            ? {
                counterparty: toEntity(deferred.counterpartySuggestion.counterparty),
                transactionIds: [...deferred.counterpartySuggestion.transactionIds],
              }
            : undefined,
        }
      : undefined,
    description: {
      chargeId: charge.id,
      value: charge.userDescription?.trim() ?? undefined,
      isMissing: missing('DESCRIPTION'),
      suggestedDescription: suggestions?.description?.trim() ?? undefined,
    },
    tags: {
      chargeId: charge.id,
      tags: charge.tags.map(tag => ({
        id: tag.id,
        name: tag.name,
        namePath: tag.namePath ? [...tag.namePath] : undefined,
      })),
      suggestedTags:
        suggestions?.tags.map(tag => ({
          id: tag.id,
          name: tag.name,
          namePath: tag.namePath ? [...tag.namePath] : undefined,
        })) ?? [],
      isMissing: missing('TAGS'),
    },
    taxCategory: shouldHaveTaxCategory(type)
      ? {
          taxCategory: charge.taxCategory
            ? { id: charge.taxCategory.id, name: charge.taxCategory.name }
            : undefined,
          isMissing: missing('TAX_CATEGORY'),
        }
      : undefined,
    businessTrip:
      charge.__typename === 'BusinessTripCharge' && charge.businessTrip
        ? { id: charge.businessTrip.id, name: charge.businessTrip.name }
        : undefined,
    bankDeposit:
      charge.__typename === 'BankDepositCharge'
        ? {
            deposit: charge.deposit
              ? { id: charge.deposit.id, name: charge.deposit.name }
              : undefined,
          }
        : undefined,
    moreInfo: {
      chargeId: charge.id,
      type,
      isTransactionsMissing: missing('TRANSACTIONS'),
      isDocumentsMissing: missing('DOCUMENTS'),
      info: charge.metadata
        ? {
            transactionsCount: charge.metadata.transactionsCount,
            documentsCount: charge.metadata.documentsCount,
            ledgerCount: charge.metadata.ledgerCount,
            miscExpensesCount: charge.metadata.miscExpensesCount,
            depreciationRecordsCount: charge.metadata.depreciationRecordsCount,
            invalidLedger: deferred?.metadata?.invalidLedger,
          }
        : undefined,
      discussions: discussions
        ? { total: discussions.discussionSummary.total, open: discussions.discussionSummary.open }
        : undefined,
    },
    accountantApproval: charge.accountantApproval,
  };
}

type Entity = NonNullable<CounterpartyProps['counterparty']>;

/** Relay types the `__typename` of an interface field as a string; the cell wants the union. */
function toEntity(entity: { __typename: string; id: string; name: string }): Entity {
  return {
    __typename: entity.__typename as Entity['__typename'],
    id: entity.id,
    name: entity.name,
  };
}

type ChargeMissingInfo = NonNullable<ChargeData['validationData']>['missingInfo'][number];
