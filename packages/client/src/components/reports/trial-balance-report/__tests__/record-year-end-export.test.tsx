import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { UserContext, type UserInfo } from '../../../../providers/user-context.js';
import { useFilterWithOwners } from '../report-owners.js';
import type { TrialBalanceReportFilters } from '../trial-balance-report-filters.js';
import { useRecordYearEndExport } from '../year-end-export.js';

const recordExport = vi.hoisted(() => vi.fn());
vi.mock('../../../../hooks/use-record-annual-audit-trial-balance-export.js', () => ({
  useRecordAnnualAuditTrialBalanceExport: () => ({ fetching: false, recordExport }),
}));

const wrapper = ({ children }: PropsWithChildren) => (
  <UserContext.Provider
    value={{
      userContext: {
        context: {
          memberships: [
            { businessId: 'alpha', role: 'accountant' },
            { businessId: 'beta', role: 'business_owner' },
          ],
          activeReadScope: ['beta', 'alpha'],
          adminBusinessId: 'beta',
        },
      } as unknown as UserInfo,
      setUserContext: () => void 0,
    }}
  >
    {children}
  </UserContext.Provider>
);

/** What the download does, with the filter as the report screen passes it on */
const onDownloaded = (filter: TrialBalanceReportFilters) =>
  renderHook(() => useRecordYearEndExport(useFilterWithOwners(filter)), { wrapper }).result.current;

const YEAR = { fromDate: '2031-01-01', toDate: '2031-12-31' } as const;

describe('recording a year-end export for a user of several businesses', () => {
  beforeEach(() => recordExport.mockReset());

  it("records it for the active business when no owner is chosen: the file is of that one's books", () => {
    onDownloaded(YEAR)?.();
    expect(recordExport).toHaveBeenCalledExactlyOnceWith(
      { input: { ownerId: 'alpha', year: 2031 } },
      { businessId: 'alpha' },
    );
  });

  it('records nothing for several chosen owners', () => {
    expect(onDownloaded({ ...YEAR, ownerIds: ['alpha', 'beta'] })).toBeUndefined();
  });
});
