import { startQueryForUser } from './start-query.js';

/**
 * Starts the Missing Recurring Charges query as soon as the router matches the URL (see
 * `startQuery`), with the variables the screen will ask for: the periods after the ledger lock.
 */
export function missingRecurringChargesLoader(): null {
  return startQueryForUser(
    Promise.all([
      import('../../relay/__generated__/MissingRecurringChargesQuery.graphql.js'),
      import('../../relay/section-query.js'),
      import('../../helpers/recurring-charges.js'),
    ]),
    ([{ default: query }, { prefetchSectionQuery }, { missingRecurringChargesVariables }], user) =>
      prefetchSectionQuery(query, missingRecurringChargesVariables(user.ledgerLock)),
  );
}
