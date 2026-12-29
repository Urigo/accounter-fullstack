import { useCallback, useContext } from 'react';
import { getMembershipRole } from '../../../helpers/memberships.js';
import { useRecordAnnualAuditTrialBalanceExport } from '../../../hooks/use-record-annual-audit-trial-balance-export.js';
import { UserContext } from '../../../providers/user-context.js';
import { useOwnerScopeIds } from '../../financial-entity/use-owner-scope-ids.js';
import type { TrialBalanceReportFilters } from './trial-balance-report-filters.js';

/**
 * The business and year whose year-end trial balance the filter shows, as step 10 of the annual
 * audit asks for it: one owner, all of its accounts, 1 January to 31 December, before the income
 * transfer. Null for any other report, such as a month's or a few accounts', or one after the income
 * transfer, which shows the profit and loss accounts closed.
 */
export function yearEndTrialBalanceOf(
  { fromDate, toDate, ownerIds, businessIDs, type, afterIncomeTransfer }: TrialBalanceReportFilters,
  ownerScopeIds: readonly string[] | undefined,
): { ownerId: string; year: number } | null {
  const year = fromDate?.slice(0, 4);
  if (!year || fromDate !== `${year}-01-01` || toDate !== `${year}-12-31`) {
    return null;
  }
  const owners = new Set(ownerIds?.length ? ownerIds : ownerScopeIds);
  if (owners.size !== 1 || businessIDs?.length || type || afterIncomeTransfer) {
    return null;
  }
  return { ownerId: [...owners][0]!, year: Number(year) };
}

/**
 * What to do once the report was downloaded: a year-end trial balance leaves its date in the annual
 * audit, for those who may work on it. Undefined when there is nothing to record.
 */
export function useRecordYearEndExport(
  filter: TrialBalanceReportFilters,
): (() => void) | undefined {
  const { userContext } = useContext(UserContext);
  const { recordExport } = useRecordAnnualAuditTrialBalanceExport();
  const exported = yearEndTrialBalanceOf(filter, useOwnerScopeIds());
  const ownerId = exported?.ownerId;
  const year = exported?.year;
  const role = getMembershipRole(userContext?.context, ownerId);

  const record = useCallback(() => {
    if (ownerId && year) {
      // Sent to the business of the report, which may not be the one the app is scoped to.
      void recordExport({ input: { ownerId, year } }, { businessId: ownerId });
    }
  }, [ownerId, year, recordExport]);

  return ownerId && (role === 'business_owner' || role === 'accountant') ? record : undefined;
}
