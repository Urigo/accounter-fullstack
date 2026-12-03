import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { RelayEnvironmentProvider } from 'react-relay';
import {
  Environment,
  Network,
  RecordSource,
  ROOT_TYPE,
  Store,
  type MissingFieldHandler,
} from 'relay-runtime';
import { onGraphqlClientReset } from '../providers/urql.js';
import { fetchGraphQL } from './network.js';
import { getDataID } from './path-keyed.js';

/**
 * `node(id:)` asks for an object by its id, and the store files every object under its id. So when
 * the object is already there, the store can answer without the server.
 */
const missingFieldHandlers: MissingFieldHandler[] = [
  {
    kind: 'linked',
    handle(field, record, args) {
      if (record?.getType() === ROOT_TYPE && field.name === 'node' && typeof args.id === 'string') {
        return args.id;
      }
      return undefined;
    },
  },
];

function createEnvironment(): Environment {
  return new Environment({
    network: Network.create(fetchGraphQL),
    store: new Store(new RecordSource(), { gcReleaseBufferSize: 10 }),
    missingFieldHandlers,
    // By `id`, as Relay does by default, except for the few objects whose id is not their own.
    getDataID: value => getDataID(value) as string,
  });
}

let environment: Environment | null = null;
const listeners = new Set<() => void>();

/**
 * The Relay environment (network and store) of the screens that use Relay.
 *
 * A store holds what one user may see under one business scope, and the same ids mean other data
 * under another. So it is thrown away together with the urql client, whenever either changes.
 */
export function getRelayEnvironment(): Environment {
  environment ??= createEnvironment();
  return environment;
}

onGraphqlClientReset(() => {
  if (!environment) {
    return;
  }
  environment = null;
  for (const listener of listeners) {
    listener();
  }
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Gives a screen the current environment, and a new one when the user or scope changes. */
export function RelayProvider({ children }: { children: ReactNode }): ReactElement {
  const current = useSyncExternalStore(subscribe, getRelayEnvironment);
  return <RelayEnvironmentProvider environment={current}>{children}</RelayEnvironmentProvider>;
}
