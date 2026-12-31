import { useContext, useEffect, useMemo } from 'react';
import { graphql } from 'react-relay';
import { UserContext } from '../providers/user-context.js';
import type { UseWorkspaceFeaturesQuery } from '../relay/__generated__/UseWorkspaceFeaturesQuery.graphql.js';
import { refreshLookup, useLookupQuery } from '../relay/lookup-query.js';
import { useAfterPageLoad } from './use-after-page-load.js';
import { usePayrollRole } from './use-payroll-role.js';

const query = graphql`
  query UseWorkspaceFeaturesQuery {
    workspaceFeatures {
      id
      employeeExpenses
      netSuite
      myExpenses
      myPayroll
    }
  }
`;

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

const NONE: WorkspaceFeatures = {
  employeeExpenses: false,
  netSuite: false,
  myExpenses: false,
  myPayroll: false,
};

/** The last answer in this browser, so that the menu does not grow a moment after each load. */
const STORAGE_KEY = 'accounter:workspaceFeatures';

type Remembered = { key: string; features: WorkspaceFeatures };

function recall(key: string): WorkspaceFeatures | null {
  try {
    const entry = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Remembered | null;
    return entry?.key === key ? { ...NONE, ...entry.features } : null;
  } catch {
    return null;
  }
}

function remember(key: string, features: WorkspaceFeatures): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ key, features } satisfies Remembered));
  } catch {
    // No storage: the menu waits for the answer instead.
  }
}

/** Asks again after something that turns a part on or off, such as connecting NetSuite. */
export const refreshWorkspaceFeatures = (): Promise<void> =>
  refreshLookup<UseWorkspaceFeaturesQuery>(query, {});

/**
 * Which optional parts of the app to offer. A business that uses none of them sees no sign of them,
 * and neither does anyone while the answer is missing.
 */
export function useWorkspaceFeatures(): { features: WorkspaceFeatures; loaded: boolean } {
  const { userContext } = useContext(UserContext);
  const { role, isEmployee } = usePayrollRole();
  const pageLoaded = useAfterPageLoad();
  const key = `${userContext?.context.adminBusinessId ?? ''}:${role ?? ''}`;
  // It waits for the page like the other reads of the header, except where it decides the page: an
  // employee's first screen.
  const [{ data, error }] = useLookupQuery<UseWorkspaceFeaturesQuery>(
    query,
    {},
    { pause: !isEmployee && !pageLoaded },
  );
  const answer = data?.workspaceFeatures;
  const remembered = useMemo(() => recall(key), [key]);

  useEffect(() => {
    if (answer) {
      const { employeeExpenses, netSuite, myExpenses, myPayroll } = answer;
      remember(key, { employeeExpenses, netSuite, myExpenses, myPayroll });
    }
  }, [key, answer]);

  return {
    features: answer ?? remembered ?? NONE,
    loaded: !!answer || !!remembered || !!error,
  };
}
