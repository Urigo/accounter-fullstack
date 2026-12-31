import { useCallback, useState } from 'react';
import { graphql } from 'react-relay';
import type { UseNetsuiteConnectionQuery } from '../relay/__generated__/UseNetsuiteConnectionQuery.graphql.js';
import { fetchCompleteAnswer } from '../relay/fetch-complete-answer.js';

const query = graphql`
  query UseNetsuiteConnectionQuery {
    netSuiteAccount {
      id
      accountId
      subsidiaries {
        id
        name
        countryCode
        currency
      }
    }
  }
`;

export type NetSuiteConnection = {
  data: UseNetsuiteConnectionQuery['response']['netSuiteAccount'] | undefined;
  fetching: boolean;
  error: Error | undefined;
};

const NOT_CHECKED: NetSuiteConnection = { data: undefined, fetching: false, error: undefined };

/**
 * Reads the connected NetSuite account live, which also tests the saved credentials. Nothing is
 * read until `check` is called: each check signs a token and calls NetSuite.
 */
export const useNetSuiteConnection = (): NetSuiteConnection & { check: () => void } => {
  const [connection, setConnection] = useState(NOT_CHECKED);

  const check = useCallback(() => {
    setConnection({ ...NOT_CHECKED, fetching: true });
    fetchCompleteAnswer<UseNetsuiteConnectionQuery>(query, {}).then(
      ({ netSuiteAccount }) => setConnection({ ...NOT_CHECKED, data: netSuiteAccount }),
      (error: unknown) =>
        setConnection({
          ...NOT_CHECKED,
          error: error instanceof Error ? error : new Error(String(error)),
        }),
    );
  }, []);

  return { ...connection, check };
};
