import { createContext, useContext } from 'react';
import { useBatchUpdateChargesAccountantApproval } from '../../hooks/use-batch-update-charges-accountant-approval.js';
import { useBatchUpdateChargesTags } from '../../hooks/use-batch-update-charges-tags.js';
import {
  useFetchMultipleCharges,
  type UseFetchMultipleCharges,
} from '../../hooks/use-fetch-multiple-charges.js';
import { useMergeCharges } from '../../hooks/use-merge-charges.js';
import { useRegenerateLedgerRecords } from '../../hooks/use-regenerate-ledger-records.js';
import { useUpdateBusinessTripAccountantApproval } from '../../hooks/use-update-business-trip-accountant-approval.js';
import { useUpdateChargeAccountantApproval } from '../../hooks/use-update-charge-accountant-approval.js';
import { useUpdateCharge } from '../../hooks/use-update-charge.js';
import { useUpdateTransactions } from '../../hooks/use-update-transactions.js';

/**
 * The hooks through which the charge rows, the accountant status control, the merge form and the
 * batch actions read and save. A screen picks them once for everything inside it:
 *
 * - By default, the urql hooks of `src/hooks`.
 * - A screen whose charges are in Relay's store and that sends nothing through urql (the VAT
 *   report) provides Relay versions with the same signatures (`src/relay/mutations`). Their
 *   payloads are filed into the store as they arrive, so a row that called one needs neither the
 *   charge it hands back (`onSaved`) nor a refetch to show the edit.
 *
 * The value is fixed for the life of a screen: a component calls the hook it gets from here on
 * every render, so the same hook runs each time.
 */
export type ChargeHooks = {
  useUpdateCharge: typeof useUpdateCharge;
  useUpdateTransactions: typeof useUpdateTransactions;
  useUpdateChargeAccountantApproval: typeof useUpdateChargeAccountantApproval;
  useUpdateBusinessTripAccountantApproval: typeof useUpdateBusinessTripAccountantApproval;
  useMergeCharges: typeof useMergeCharges;
  useFetchMultipleCharges: UseFetchMultipleCharges;
  useBatchUpdateChargesAccountantApproval: typeof useBatchUpdateChargesAccountantApproval;
  useBatchUpdateChargesTags: typeof useBatchUpdateChargesTags;
  useRegenerateLedgerRecords: typeof useRegenerateLedgerRecords;
};

export const URQL_CHARGE_HOOKS: ChargeHooks = {
  useUpdateCharge,
  useUpdateTransactions,
  useUpdateChargeAccountantApproval,
  useUpdateBusinessTripAccountantApproval,
  useMergeCharges,
  useFetchMultipleCharges,
  useBatchUpdateChargesAccountantApproval,
  useBatchUpdateChargesTags,
  useRegenerateLedgerRecords,
};

export const ChargeHooksContext = createContext<ChargeHooks>(URQL_CHARGE_HOOKS);

/** The read and save hooks the screen chose (see `ChargeHooks`). */
export function useChargeHooks(): ChargeHooks {
  return useContext(ChargeHooksContext);
}
