import {
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type CacheConfig,
  type GraphQLResponse,
  type Variables,
} from 'relay-runtime';
import { getDataID } from './environment.js';
import type { OnErrors } from './network.js';

/** What a test's server says: data, errors or both. Throwing is a server that cannot be reached. */
export type TestPayload = {
  data: unknown;
  errors?: { message: string; path?: string[]; extensions?: Record<string, unknown> }[];
};

export type TestServer = (
  operationName: string,
  variables: Variables,
  cacheConfig: CacheConfig,
) => TestPayload | Promise<TestPayload>;

/**
 * For unit tests that need Relay's store: an environment whose requests `server` answers, filed as
 * the app files them. Give it to the code under test by mocking `environment.js`:
 *
 *   const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
 *   vi.mock('…/relay/environment.js', async importOriginal => ({
 *     ...(await importOriginal<object>()),
 *     getRelayEnvironment: () => current.environment,
 *     useCurrentRelayEnvironment: () => current.environment,
 *   }));
 */
export function createTestEnvironment(server: TestServer): Environment {
  return new Environment({
    getDataID,
    store: new Store(new RecordSource()),
    network: Network.create((request, variables, cacheConfig) =>
      Observable.create<GraphQLResponse>(sink => {
        let wanted = true;
        const run = async (): Promise<void> => {
          try {
            // The app's network layer sends nothing in the same task: it reads the credentials
            // first. A server that answered at once would beat requests made before this one.
            await new Promise(resolve => setTimeout(resolve, 0));
            if (!wanted) {
              return;
            }
            const payload = await server(request.name, variables, cacheConfig);
            if (!wanted) {
              return;
            }
            if (payload.errors) {
              (cacheConfig.metadata?.onErrors as OnErrors | undefined)?.(payload.errors);
            }
            sink.next(payload as GraphQLResponse);
            sink.complete();
          } catch (error) {
            if (wanted) {
              sink.error(error as Error);
            }
          }
        };
        void run();
        return () => {
          wanted = false;
        };
      }),
    ),
  });
}
