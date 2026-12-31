import type { LoaderFunctionArgs } from 'react-router';
import { startQuery } from './start-query.js';

/** Loaders of the employee expenses screens: like those of payroll, each starts its screen's query. */

const sectionQuery = () => import('../../relay/section-query.js');

export function myExpensesLoader(): null {
  return startQuery(
    Promise.all([import('../../relay/__generated__/MyExpensesQuery.graphql.js'), sectionQuery()]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}

export function expensesLoader({ request }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/ExpensesQuery.graphql.js'),
      import('../../relay/__generated__/ExpensesOptionsQuery.graphql.js'),
      sectionQuery(),
      import('../../components/employee-expenses/expenses/filters.js'),
    ]),
    ([
      { default: query },
      { default: optionsQuery },
      { prefetchSectionQuery },
      { expensesVariables, readExpensesFilters },
    ]) =>
      Promise.all([
        prefetchSectionQuery(
          query,
          expensesVariables(readExpensesFilters(new URL(request.url).searchParams)),
        ),
        prefetchSectionQuery(optionsQuery, {}),
      ]),
  );
}

export function expenseSettingsLoader(): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/ExpenseSettingsQuery.graphql.js'),
      sectionQuery(),
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) => prefetchSectionQuery(query, {}),
  );
}
