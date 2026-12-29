import type { Injector } from 'graphql-modules';
import { supportedTaxYears } from '@accounter/opcn1214-generator';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  collectSecuritiesAnnualTurnover,
  type SecuritiesAnnualTurnover,
} from '../../reports/helpers/securities-annual-turnover.helper.js';
import type { Report1214AmountProto, Report1214IssueProto } from '../types.js';

/** The record 1000 code of the sales turnover of traded securities; see `CODE_SOURCES`. */
export const SECURITIES_TURNOVER_CODE = '029';

export const REPORT_1214_SECURITIES_TURNOVER_RULES = {
  /** warning: reading the year's securities sales failed, so 029 has no computed amount. */
  securitiesTurnoverFailed: 'accounter.amounts.securitiesTurnoverFailed',
  /** warning: sales could not be priced or a cancellation matched no sale, so 029 may be wrong. */
  securitiesTurnoverIncomplete: 'accounter.amounts.securitiesTurnoverIncomplete',
  /** info: the stored override of 029 differs from the turnover the sales add up to. */
  securitiesTurnoverOverridden: 'accounter.amounts.securitiesTurnoverOverridden',
} as const;

/** The year's securities turnover, or `null` with the reason (if there is one) as an issue. */
export interface Report1214SecuritiesTurnover {
  turnover: SecuritiesAnnualTurnover | null;
  issues: Report1214IssueProto[];
}

const turnoverIssue = (
  ruleId: string,
  severity: Report1214IssueProto['severity'],
  message: string,
): Report1214IssueProto => ({
  ruleId,
  severity,
  path: `amounts["${SECURITIES_TURNOVER_CODE}"]`,
  code: SECURITIES_TURNOVER_CODE,
  message,
});

/**
 * Loads the year's securities turnover for code 029. Nothing is read for a year without a
 * generator layout or a business without an admin context. A failure to read it is a warning: the
 * report goes on without the computed amount.
 */
export async function loadReport1214SecuritiesTurnover(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1214SecuritiesTurnover> {
  if (!supportedTaxYears().includes(year)) {
    return { turnover: null, issues: [] };
  }
  try {
    const adminContext = await injector
      .get(AdminContextProvider)
      .adminContextByOwnerIdLoader.load(ownerId);
    if (!adminContext) {
      return { turnover: null, issues: [] };
    }
    const turnover = await collectSecuritiesAnnualTurnover(injector, {
      ownerId,
      year,
      localCurrency: adminContext.defaultLocalCurrency,
    });
    return { turnover, issues: [] };
  } catch (error) {
    console.error('Failed to compute the securities turnover of form 1214:', error);
    return {
      turnover: null,
      issues: [
        turnoverIssue(
          REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverFailed,
          'warning',
          `The securities sales of ${year} could not be read, so their turnover (code 029) is not computed: set it in the 1214 profile`,
        ),
      ],
    };
  }
}

/**
 * What a reader of the report should know about the securities turnover (029). Pure.
 *
 * - warning: sales are missing from it, or a cancellation matched none of them. Raised also under
 *   an override, which the user may have typed for that reason, and when no amount is left at all.
 * - info: a stored override replaces a different computed amount. Not when the year has no sales:
 *   the override then stands for sales Accounter does not hold, at another bank say.
 */
export function securitiesTurnoverIssues(
  year: number,
  turnover: SecuritiesAnnualTurnover | null,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source' | 'computedAmount'>>,
): Report1214IssueProto[] {
  const issues: Report1214IssueProto[] = [];
  if (turnover && turnover.unpricedSaleCount > 0) {
    issues.push(
      turnoverIssue(
        REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverIncomplete,
        'warning',
        `The securities turnover (code 029) may be too low: the proceeds of some securities sales of ${year} could not be worked out (${turnover.unpricedSaleCount} of ${turnover.saleCount}). The securities semi-annual report lists them`,
      ),
    );
  }
  if (turnover && turnover.unmatchedCancellationCount > 0) {
    issues.push(
      turnoverIssue(
        REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverIncomplete,
        'warning',
        `The securities turnover (code 029) may be wrong: some cancellations of securities sales in ${year} match no sale of the year (${turnover.unmatchedCancellationCount}). The securities semi-annual report lists them`,
      ),
    );
  }

  const row = rows.find(({ code }) => code === SECURITIES_TURNOVER_CODE);
  if (row?.source === 'OVERRIDE' && turnover?.saleCount && turnover.total !== row.amount) {
    issues.push(
      turnoverIssue(
        REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverOverridden,
        'info',
        `Code 029 (securities turnover) is set by hand to ${row.amount}, while the securities sales of ${year} add up to ${turnover.total}. The amount set by hand is used: remove it from the 1214 profile to use the computed one`,
      ),
    );
  }
  return issues;
}
