import type { Injector } from 'graphql-modules';
import { getShaam6111Data } from '../../reports/helpers/shaam6111.helper.js';
import {
  FORM_6111_DOMESTIC_REVENUE_CODES,
  form6111UnavailableIssue,
  type Form901aIssue,
} from './form-901a.helper.js';

/**
 * The 6111 domestic revenue (`FORM_6111_DOMESTIC_REVENUE_CODES`) of the owner, or an INFO issue when
 * the 6111 computation failed, because the cross-check is optional. The lines come from the owner's
 * own ledger, so any business in the caller's read scope can be compared, active or not.
 */
export async function form6111DomesticRevenue(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<{ amount: number; lineCount: number } | { issue: Form901aIssue }> {
  try {
    const { reportData } = await getShaam6111Data(injector, ownerId, year);
    const lines = reportData.profitAndLoss.filter(entry =>
      (FORM_6111_DOMESTIC_REVENUE_CODES as readonly number[]).includes(entry.code),
    );
    return {
      amount: lines.reduce((sum, entry) => sum + entry.amount, 0),
      // the non-zero lines were each rounded on their own
      lineCount: lines.filter(entry => entry.amount !== 0).length,
    };
  } catch (error) {
    console.error(`The 6111 cross-check of the form 901a of ${year} failed:`, error);
    return { issue: form6111UnavailableIssue(error) };
  }
}
