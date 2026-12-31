import { createContext } from 'react';
import type { SignedInUserProviderQuery$data } from '../relay/__generated__/SignedInUserProviderQuery.graphql.js';
import type { LookupError } from '../relay/lookup-query.js';

/**
 * The signed-in user's context, as every screen reads it. Apart from the provider that reads it
 * from the server (`signed-in-user-provider.tsx`): this module is in the first chunk of every page,
 * and Relay is not.
 */
type ContextType = {
  userContext: UserInfo | null;
  setUserContext: (filtersContext: UserInfo | null) => void;
  /** Missing when they could not be read. See `useWorkspaceFeatures`. */
  features?: WorkspaceFeatures | null;
  /**
   * Re-reads the user context from the server, without the app-wide loader the first read shows,
   * after a change to a setting it is derived from.
   */
  refreshUserContext?: () => Promise<void>;
  /** The boot read: who the caller is and whether they are provisioned. See {@link SessionState}. */
  session?: SessionState;
};

/** The optional parts of the app that the caller has in the business they work in. */
export type WorkspaceFeatures = {
  /** Employees' expenses, for whoever keeps the books */
  employeeExpenses: boolean;
  /** NetSuite, for whoever keeps the books */
  netSuite: boolean;
  /** The caller's own expenses */
  myExpenses: boolean;
  /** The caller's own payslips */
  myPayroll: boolean;
};

/**
 * The caller's identity and provisioning state (`viewer`), from the request that also reads the
 * user context. `viewer` answers even for an identity linked to no business, whose `userContext`
 * fails with `ONBOARDING_REQUIRED`, so the onboarding guard can still tell why.
 */
export type SessionState = {
  /** The boot request has answered, with data, an error or both. */
  loaded: boolean;
  /**
   * Set only when `viewer` itself could not be read. The `userContext` error of an unprovisioned
   * identity comes in the same response and is not one: `viewer` answered, and says why.
   */
  error: LookupError | undefined;
  viewer: SignedInUserProviderQuery$data['viewer'];
};

export interface BusinessMembershipInfo {
  businessId: string;
  role: string;
  businessName?: string | null;
}

export interface UserInfo {
  context: {
    memberships: BusinessMembershipInfo[];
    activeReadScope: string[];
    // Derived client-side from the active read scope while the multi-business
    // client UI is built; kept so existing single-business consumers compile.
    adminBusinessId: string;
    defaultLocalCurrency: string;
    defaultCryptoConversionFiatCurrency: string;
    ledgerLock?: string | null;
    financialAccountsBusinessesIds: string[];
    /** The general foreign-securities business — the fallback counterparty for a trade. */
    foreignSecuritiesBusinessId: string | null;
    locality: string;
  };
}

// Map the (now multi-business) server payload to the client context shape,
// deriving the legacy single-business fields used across the app today.
export function toUserInfoContext(
  userContext: NonNullable<SignedInUserProviderQuery$data['userContext']>,
): UserInfo['context'] {
  const memberships = userContext.memberships ?? [];
  const activeReadScope = userContext.activeReadScope ?? [];
  const adminBusinessId = activeReadScope[0] ?? memberships[0]?.businessId ?? '';
  return {
    memberships: [...memberships],
    activeReadScope: [...activeReadScope],
    adminBusinessId,
    defaultLocalCurrency: userContext.defaultLocalCurrency ?? '',
    defaultCryptoConversionFiatCurrency: userContext.defaultCryptoConversionFiatCurrency ?? '',
    ledgerLock: userContext.ledgerLock,
    financialAccountsBusinessesIds: [...(userContext.financialAccountsBusinessesIds ?? [])],
    foreignSecuritiesBusinessId: userContext.foreignSecuritiesBusinessId ?? null,
    locality: userContext.locality ?? '',
  };
}

export const UserContext = createContext<ContextType>({
  userContext: null,
  setUserContext: () => void 0,
});
