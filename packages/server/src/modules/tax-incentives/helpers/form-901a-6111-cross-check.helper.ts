import type { Injector } from 'graphql-modules';
import { isActiveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { withActiveOwnerBooks } from '../../reports/helpers/active-owner-books.helper.js';
import { getShaam6111Data } from '../../reports/helpers/shaam6111.helper.js';
import {
  FORM_6111_DOMESTIC_REVENUE_CODES,
  form6111UnavailableIssue,
  type Form901aIssue,
} from './form-901a.helper.js';

/**
 * The 6111 domestic revenue (`FORM_6111_DOMESTIC_REVENUE_CODES`) of the active owner, or an issue
 * saying why not: a skip (another business) and a failure of the 6111 computation are both INFO,
 * because the cross-check is optional. A request without an active business fails instead of
 * skipping (`FORBIDDEN` propagates).
 */
export async function form6111DomesticRevenue(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<{ amount: number; lineCount: number } | { issue: Form901aIssue }> {
  // the 6111 computation reads the session's admin context: only right for the active business
  const outcome = await withActiveOwnerBooks(
    () => isActiveReportOwner(injector, ownerId),
    async () => {
      const { reportData } = await getShaam6111Data(injector, ownerId, year);
      const lines = reportData.profitAndLoss.filter(entry =>
        (FORM_6111_DOMESTIC_REVENUE_CODES as readonly number[]).includes(entry.code),
      );
      return {
        amount: lines.reduce((sum, entry) => sum + entry.amount, 0),
        // the non-zero lines were each rounded on their own
        lineCount: lines.filter(entry => entry.amount !== 0).length,
      };
    },
    { noActiveBusiness: 'THROW', loadFailure: 'CAPTURE' },
  );
  switch (outcome.status) {
    case 'LOADED':
      return outcome.data;
    case 'SKIPPED':
      return {
        issue: {
          code: 'FORM_6111_CROSS_CHECK_SKIPPED',
          severity: 'INFO',
          message:
            'The Israel row was not compared with form 6111: the report is for a business other than the active one, and the 6111 figures can only be computed for the active business.',
        },
      };
    case 'FAILED':
      console.error(`The 6111 cross-check of the form 901a of ${year} failed:`, outcome.error);
      return { issue: form6111UnavailableIssue(outcome.error) };
  }
}
