import { useSyncExternalStore } from 'react';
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
import { NODE_TYPES } from './node-types.js';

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

/**
 * Where the store files an object. A `Node` (a charge, a business, a tax category) is filed under
 * its id, as `node(id:)` expects. Any other object is filed under its type and id: several types
 * reuse another object's id (a business's `Client`, `AdminBusiness` and `SecurityBusiness` carry the
 * business's id, `AdminContextInfo` the owner's), and filed under the bare id they would be merged
 * into the business's own record.
 *
 * An object whose id is only unique inside its parent is filed under the parent instead. A row of a
 * dynamic report has the id of its account, and the draft and each saved baseline have a row for the
 * same account, in another place or under another name. An asset in the depreciation report has the
 * id of its depreciation record in every year's report, with other amounts in each. A security held
 * at a year's end, or missing its price then, has the security's id in every year. An account the
 * annual audit finds without a sort code or an IRS code has its own id in every year's check. The
 * financial statements of a year are read as the draft and as the finalized copy, two documents of
 * one year: filed by the read that asked for them, neither can overwrite the other, whatever their
 * ids. A traveller of a business trip has the id of the person, on every trip they went on and in
 * every lodging they stayed in.
 */
const OWNED_BY_PARENT = new Set([
  'DynamicReportNode',
  'DepreciationReportRecord',
  'SecurityYearEndHolding',
  'SecuritiesFairValueMissingPrice',
  'AnnualAuditSortCodeEntity',
  'AnnualAuditIrsCodeEntity',
  'FinancialStatements',
  'BusinessTripAttendee',
  'BusinessTripAttendeeStay',
]);

export function getDataID(fieldValue: { [key: string]: unknown }, typeName: string): unknown {
  const { id } = fieldValue;
  if (id == null || OWNED_BY_PARENT.has(typeName)) {
    return undefined;
  }
  return NODE_TYPES.has(typeName) ? id : `${typeName}:${String(id)}`;
}

function createEnvironment(): Environment {
  return new Environment({
    getDataID,
    network: Network.create(fetchGraphQL),
    store: new Store(new RecordSource(), { gcReleaseBufferSize: 10 }),
    missingFieldHandlers,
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

/**
 * The current environment, and a new one when the user or scope changes. For code that reads Relay
 * without a `<RelayProvider>` around it (`useSectionQuery`).
 */
export function useCurrentRelayEnvironment(): Environment {
  return useSyncExternalStore(subscribe, getRelayEnvironment);
}
