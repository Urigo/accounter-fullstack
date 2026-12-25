import type { LoaderFunctionArgs } from 'react-router';
import { startQuery } from './start-query.js';

/**
 * Loaders of the payroll screens. Each starts its screen's query as soon as the router matches the
 * URL (see `startQuery`), with the variables the screen will ask for. The screens follow the search
 * string themselves (a year, a tab), so their routes reload only for another path
 * (`shouldRevalidateEntityScreen`).
 */

const sectionQuery = () => import('../../relay/section-query.js');
const payrollHelpers = () => import('../../helpers/payroll.js');

const searchParamsOf = (request: Request): URLSearchParams => new URL(request.url).searchParams;

export function workersLoader(): null {
  return startQuery(
    Promise.all([import('../../relay/__generated__/WorkersQuery.graphql.js'), sectionQuery()]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}

export function workerLoader({ params }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/WorkerQuery.graphql.js'),
      sectionQuery(),
      payrollHelpers(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { monthInputsFrom }]) =>
      prefetchSectionQuery(query, { id: params['workerId'], inputsFrom: monthInputsFrom() }),
  );
}

/** The stored run of the month. The screen asks for the preview once it knows if it needs one. */
export function payrollMonthLoader({ params }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/PayrollRunQuery.graphql.js'),
      sectionQuery(),
      payrollHelpers(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { payrollMonthOf }]) =>
      prefetchSectionQuery(query, { month: payrollMonthOf(params['month']) }),
  );
}

export function payrollAuditLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/AuditPayrollQuery.graphql.js'),
      sectionQuery(),
      payrollHelpers(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { auditedMonths }]) => {
      const months = auditedMonths(searchParamsOf(request));
      return months.fromMonth > months.toMonth ? null : prefetchSectionQuery(query, months);
    },
  );
}

export function pensionsLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/PensionsQuery.graphql.js'),
      sectionQuery(),
      payrollHelpers(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { parsePayrollYear }]) =>
      prefetchSectionQuery(query, {
        year: parsePayrollYear(searchParamsOf(request).get('year')),
      }),
  );
}

export function myPayrollLoader(): null {
  return startQuery(
    Promise.all([import('../../relay/__generated__/MyPayrollQuery.graphql.js'), sectionQuery()]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}

export function salariesLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/SalariesQuery.graphql.js'),
      sectionQuery(),
      import('../../components/salaries/salaries-filter.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { readSalariesFilter, salariesVariables }]) =>
      prefetchSectionQuery(query, salariesVariables(readSalariesFilter(searchParamsOf(request)))),
  );
}
