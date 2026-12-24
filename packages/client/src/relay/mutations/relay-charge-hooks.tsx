import type { ReactElement, ReactNode } from 'react';
import { ChargeHooksContext, type ChargeHooks } from '../../components/charges/charge-hooks.js';
import { RelayProvider } from '../relay-provider.js';
import { useBatchUpdateChargesAccountantApprovalRelay } from './batch-update-charges-accountant-approval.js';
import { useBatchUpdateChargesTagsRelay } from './batch-update-charges-tags.js';
import { useFetchMultipleChargesRelay } from './fetch-multiple-charges.js';
import { useMergeChargesRelay } from './merge-charges.js';
import { useRegenerateLedgerRecordsRelay } from './regenerate-ledger.js';
import { useUpdateBusinessTripAccountantApprovalRelay } from './update-business-trip-accountant-approval.js';
import { useUpdateChargeAccountantApprovalRelay } from './update-charge-accountant-approval.js';
import { useUpdateChargeRelay } from './update-charge.js';
import { useUpdateTransactionsRelay } from './update-transactions.js';

/** The charge hooks of a screen that reads and saves through Relay alone (see `charge-hooks.ts`). */
export const RELAY_CHARGE_HOOKS: ChargeHooks = {
  useUpdateCharge: useUpdateChargeRelay,
  useUpdateTransactions: useUpdateTransactionsRelay,
  useUpdateChargeAccountantApproval: useUpdateChargeAccountantApprovalRelay,
  useUpdateBusinessTripAccountantApproval: useUpdateBusinessTripAccountantApprovalRelay,
  useMergeCharges: useMergeChargesRelay,
  useFetchMultipleCharges: useFetchMultipleChargesRelay,
  useBatchUpdateChargesAccountantApproval: useBatchUpdateChargesAccountantApprovalRelay,
  useBatchUpdateChargesTags: useBatchUpdateChargesTagsRelay,
  useRegenerateLedgerRecords: useRegenerateLedgerRecordsRelay,
};

/**
 * Relay's store and the Relay charge hooks, for everything inside. Wrap each tree of the screen in
 * it: the page itself, and what it puts in the header (`setFiltersContext`), which renders outside
 * the page.
 */
export function RelayChargeHooksProvider({ children }: { children: ReactNode }): ReactElement {
  return (
    <RelayProvider>
      <ChargeHooksContext.Provider value={RELAY_CHARGE_HOOKS}>
        {children}
      </ChargeHooksContext.Provider>
    </RelayProvider>
  );
}
