import { EmployeeExpenseStatus } from '../../../gql/schema-types.js';
import {
  formatTimelessDateString,
  yearBefore,
  type TimelessDateString,
} from '../../../helpers/dates.js';
import type { NetsuiteDocumentsQuery$variables } from '../../../relay/__generated__/NetsuiteDocumentsQuery.graphql.js';

/** What the list of NetSuite records shows, kept in the address. */

export type DocumentsShown = 'open' | 'all';

export type DocumentsFilters = {
  shown: DocumentsShown;
  employeeId: string | null;
};

export const DOCUMENTS_PARAMS = { shown: 'show', employee: 'employee' } as const;

export function readDocumentsFilters(params: URLSearchParams): DocumentsFilters {
  return {
    shown: params.get(DOCUMENTS_PARAMS.shown) === 'all' ? 'all' : 'open',
    employeeId: params.get(DOCUMENTS_PARAMS.employee),
  };
}

export function documentsVariables(
  { shown, employeeId }: DocumentsFilters,
  today: TimelessDateString = formatTimelessDateString(new Date()),
): NetsuiteDocumentsQuery$variables {
  return {
    filters: {
      employeeId,
      // what is not paid is listed however old it is
      ...(shown === 'open' ? { openOnly: true } : { fromDate: yearBefore(today) }),
    },
    approved: { statuses: [EmployeeExpenseStatus.Approved] },
  };
}
