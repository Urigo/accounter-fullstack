import { useQuery } from 'urql';
import { NetSuiteConnectionDocument, type NetSuiteConnectionQuery } from '../gql/graphql.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query NetSuiteConnection {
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

type UseNetSuiteConnection = {
  data: NetSuiteConnectionQuery['netSuiteAccount'] | undefined;
  fetching: boolean;
  error: Error | undefined;
  /** Read the account from NetSuite again, past any cached answer */
  check: () => void;
};

/**
 * Reads the connected NetSuite account live, which also tests the saved credentials. Paused until
 * `check` is called: each check signs a token and calls NetSuite.
 */
export const useNetSuiteConnection = (): UseNetSuiteConnection => {
  const [{ data, fetching, error }, reexecute] = useQuery({
    query: NetSuiteConnectionDocument,
    pause: true,
  });

  return {
    data: data?.netSuiteAccount,
    fetching,
    error,
    check: () => reexecute({ requestPolicy: 'network-only' }),
  };
};
