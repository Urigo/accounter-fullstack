export type * from './__generated__/manual-automations.types.js';
export type * from './__generated__/types.js';

/** A side of a transfer between own accounts that got its counterparty, by ids. */
export type OwnTransferCounterpartySetProto = {
  __typename?: 'OwnTransferCounterpartySet';
  transaction: string;
  counterparty: string;
};

/** A transaction whose counterparty came from its bank transfer order, by ids. */
export type TransferOrderCounterpartyAssignedProto = {
  __typename?: 'TransferOrderCounterpartyAssigned';
  transaction: string;
  counterparty: string;
  beneficiaryName: string;
  reason:
    | 'SAVED_BENEFICIARY'
    | 'ACCOUNT_HISTORY'
    | 'SAVED_BENEFICIARY_HISTORY'
    | 'NAME_HISTORY'
    | 'NAME'
    | 'PHRASE';
};

/** A business whose address was filled from a bank transfer order, by id. */
export type BusinessDetailsFilledFromTransferOrderProto = {
  __typename?: 'BusinessDetailsFilledFromTransferOrder';
  business: string;
  address: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
};

/** A business whose details differ from its latest transfer order's, with both, by id. */
export type BusinessDetailsOverrideProposedProto = {
  __typename?: 'BusinessDetailsOverrideProposed';
  business: string;
  ownerId: string;
  current: BusinessAddressDetailsProto;
  proposed: BusinessAddressDetailsProto;
};

export type BusinessAddressDetailsProto = {
  address: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
};
