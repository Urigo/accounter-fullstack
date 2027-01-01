import type { TimelessDateString } from '../../../../helpers/dates.js';
import annualAuditQuery from '../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import setupChecksQuery from '../../../../relay/__generated__/Step00CompanySetupQuery.graphql.js';
import openingBalanceQuery from '../../../../relay/__generated__/Step03OpeningBalanceQuery.graphql.js';
import financialChargesQuery from '../../../../relay/__generated__/Step04FinancialChargesQuery.graphql.js';
import sortCodeChecksQuery from '../../../../relay/__generated__/Step05aValidateCodesQuery.graphql.js';
import lockDateQuery from '../../../../relay/__generated__/Step08LedgerLockQuery.graphql.js';
import shaam6111Query from '../../../../relay/__generated__/Step16Shaam6111Query.graphql.js';
import reportTemplatesQuery from '../../../../relay/__generated__/UseReportTemplatesQuery.graphql.js';
import { prefetchSectionQuery } from '../../../../relay/section-query.js';
import { auditedYear } from './audit-year.js';

/**
 * Sends the queries the page and its steps open with, with the variables they will ask for. The
 * checks of steps 1 and 2 are left to them: a step with a saved status does not run its own.
 */
export function prefetchAnnualAudit(ownerId: string, yearParam: string | undefined): void {
  const { year } = auditedYear(yearParam);
  const yearEnd = `${year}-12-31` as TimelessDateString;
  prefetchSectionQuery(annualAuditQuery, { ownerId, year, previousYear: year - 1 });
  prefetchSectionQuery(setupChecksQuery, { ownerId, year });
  prefetchSectionQuery(openingBalanceQuery, { ownerId, year });
  prefetchSectionQuery(financialChargesQuery, { ownerId, year: yearEnd });
  prefetchSectionQuery(sortCodeChecksQuery, { ownerId, year });
  prefetchSectionQuery(reportTemplatesQuery, {});
  prefetchSectionQuery(lockDateQuery, {});
  prefetchSectionQuery(shaam6111Query, { year, businessId: ownerId });
}
