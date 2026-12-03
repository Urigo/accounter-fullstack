import { parse } from 'graphql';
import {
  getOperationName,
  type Exchange,
  type ExchangeInput,
  type Operation,
  type OperationResult,
} from 'urql';
import { filter, makeSubject, map, merge, pipe, share, tap } from 'wonka';
import { cacheExchange, type Cache, type CacheExchangeOpts } from '@urql/exchange-graphcache';
import { ChargesTableApprovalFieldsFragmentDoc, type AccountantStatus } from '../gql/graphql.js';
import possibleTypes from '../gql/possible-types.js';

/**
 * The client's normalized cache (Graphcache), for the charges list only.
 *
 * A normalized cache stores each entity once, under its type and id, so a mutation that returns a
 * charge updates every query showing that charge, with no refetch. That is safe only for types
 * whose `id` really identifies them, and only where the screens were written with a cache in mind.
 * Neither has been checked for the rest of the app, which has always had no cache at all: every
 * query goes to the network, and every screen refetches after its own mutations. So the cache is
 * adopted one route at a time, and an operation takes part only when its name is listed here.
 * Everything else skips the cache entirely and behaves as before.
 *
 * Adding an operation: check that every type it selects with an `id` is the same object wherever
 * that id appears, give the types it selects without one an entry in `keys`, and select `id` on
 * every entity. A mutation belongs here once its result carries what it changed
 * (`ChargeMutationResultFields`), or once `updates` below says what it changed.
 *
 * A cached list is live: the cache hands it to its screen again whenever one of its entities
 * changes. So whatever a screen changes in such a list by itself (dropping a deleted row) has to
 * reach the cache too, or the next such hand-over undoes it. And a screen may read an entity
 * from the cache instead of the server only where the cache is what the screen shows, which is
 * what the charges table's `cached` prop says.
 */
const CACHED_OPERATIONS: ReadonlySet<string> = new Set([
  // The All Charges list, and the single-row query every charges table uses to refresh a row.
  'AllCharges',
  'RefetchChargeForChargesTable',
  // The edits made from a row. Their results carry the row's fields.
  'UpdateCharge',
  'BatchUpdateCharges',
  'BatchUpdateChargesTags',
  // Returns only the new status; `updates` writes it onto the charge.
  'UpdateChargeAccountantApproval',
  // Returns only whether it worked; `updates` takes the charge out of the lists holding it.
  'DeleteCharge',
]);

export function isCachedOperation(operation: Operation): boolean {
  const name = getOperationName(operation.query);
  return name !== undefined && CACHED_OPERATIONS.has(name);
}

/** The concrete types behind the `Charge` interface. The cache files a charge under one of them. */
const CHARGE_TYPES: readonly string[] = possibleTypes.possibleTypes.Charge;

/** The cache keys under which a charge with this id may be stored, one per concrete type. */
function chargeKeys(cache: Cache, id: string): string[] {
  return CHARGE_TYPES.map(__typename => cache.keyOfEntity({ __typename, id })).filter(
    (key): key is string => !!key,
  );
}

/** The keys among `chargeKeys` that hold a charge now. */
function cachedChargeKeys(cache: Cache, id: string): string[] {
  return chargeKeys(cache, id).filter(key => cache.resolve(key, 'id') != null);
}

/** Every cached page of the All Charges list, with the cache keys of the charges on it. */
function listedPages(cache: Cache): { page: string; nodes: string[] }[] {
  const pages: { page: string; nodes: string[] }[] = [];
  for (const field of cache.inspectFields('Query')) {
    if (field.fieldName !== 'allCharges') {
      continue;
    }
    const page = cache.resolve('Query', field.fieldKey);
    const nodes = typeof page === 'string' ? cache.resolve(page, 'nodes') : null;
    if (typeof page === 'string' && Array.isArray(nodes)) {
      pages.push({ page, nodes: nodes.filter((node): node is string => typeof node === 'string') });
    }
  }
  return pages;
}

// Parsed here, not a generated document: nothing queries this shape, it only addresses the one
// deferred field for a cache write.
const ChargeLedgerValidityFragment = parse(
  'fragment ChargeLedgerValidity on Charge { id metadata { invalidLedger } }',
);

/**
 * Hands a charge's deferred row parts (the suggestions and the ledger validation) on to the entry
 * for its new type, where that has none.
 *
 * A mutation's result does not carry them. Without them a list holding the charge can no longer be
 * read whole, and the cache would fetch the whole list again to fill them in. The values are the
 * pre-edit ones, as they are after any other edit, until the row is next refetched.
 */
function keepDeferredParts(
  cache: Cache,
  formerKey: string,
  charge: { __typename: string; id: string },
): void {
  const suggestions = cache.resolve(formerKey, 'missingInfoSuggestions');
  if (
    cache.resolve(charge, 'missingInfoSuggestions') === undefined &&
    (suggestions === null || typeof suggestions === 'string')
  ) {
    cache.link(charge, 'missingInfoSuggestions', suggestions);
  }

  const formerMetadata = cache.resolve(formerKey, 'metadata');
  const metadata = cache.resolve(charge, 'metadata');
  if (typeof formerMetadata !== 'string' || typeof metadata !== 'string') {
    return;
  }
  const invalidLedger = cache.resolve(formerMetadata, 'invalidLedger');
  if (invalidLedger !== undefined && cache.resolve(metadata, 'invalidLedger') === undefined) {
    cache.writeFragment(ChargeLedgerValidityFragment, {
      ...charge,
      metadata: { __typename: 'ChargeMetadata', invalidLedger },
    });
  }
}

/**
 * Points every cached reference to a charge at the type it has now.
 *
 * A charge's concrete type is decided when it is read: setting a business trip on a `CommonCharge`
 * makes it a `BusinessTripCharge` with the same id. The cache files the answer under the new type,
 * while the lists that showed the charge still point at the old one, so without this the row
 * would keep its pre-edit values.
 */
function adoptChargeType(cache: Cache, charge: unknown): void {
  if (!charge || typeof charge !== 'object') {
    return;
  }
  const { __typename, id } = charge as { __typename?: unknown; id?: unknown };
  if (typeof __typename !== 'string' || typeof id !== 'string') {
    return;
  }
  const current = cache.keyOfEntity({ __typename, id });
  if (!current) {
    return;
  }
  const former = new Set(chargeKeys(cache, id).filter(key => key !== current));
  for (const key of former) {
    keepDeferredParts(cache, key, { __typename, id });
  }

  for (const field of cache.inspectFields('Query')) {
    if (field.fieldName === 'charge') {
      const linked = cache.resolve('Query', field.fieldKey);
      if (typeof linked === 'string' && former.has(linked)) {
        cache.link('Query', field.fieldKey, current);
      }
    }
  }
  for (const { page, nodes } of listedPages(cache)) {
    if (nodes.some(node => former.has(node))) {
      cache.link(
        page,
        'nodes',
        nodes.map(node => (former.has(node) ? current : node)),
      );
    }
  }
}

/**
 * Takes a deleted charge out of every cached list page.
 *
 * The cache hands a list to its screen again whenever one of its charges changes. A page that
 * still held the deleted charge would bring its row back on the next edit of any other row, after
 * the table had already dropped it.
 */
function dropDeletedCharge(cache: Cache, id: string): void {
  const deleted = new Set(chargeKeys(cache, id));
  for (const { page, nodes } of listedPages(cache)) {
    if (nodes.some(node => deleted.has(node))) {
      cache.link(
        page,
        'nodes',
        nodes.filter(node => !deleted.has(node)),
      );
    }
  }
}

/**
 * What a cache instance remembers besides its entities, about the responses still on their way.
 *
 * It serves one case. A response that arrives in parts (`@defer`) is written to the cache when its
 * last part is in (see `chargesCacheExchange`), which can be seconds after it was asked for. The
 * cache puts that late write in its place: whatever another operation wrote to a charge in the
 * meantime stays on top. Three things done in the meantime leave nothing on that charge to stay on
 * top, and are kept here until the response lands: a deletion, an approval of a charge the cache
 * does not hold yet, and a change of the charge's type, which files it under another key.
 */
type Arrivals = {
  /** Counts the queries sent and the things kept, so that one can be told newer than another. */
  clock: number;
  /** The queries sent to the network and not fully answered, with the count when each was sent. */
  awaited: Map<number, number>;
  /** The count at which the query now being written was sent. */
  writing: number;
  /** The charges deleted through this cache. A deleted charge never comes back, so they stay. */
  deleted: Set<string>;
  /** The approvals made while a query was awaited, with the count when each was made. */
  approvals: Map<string, { status: AccountantStatus; at: number }>;
  /** The type each charge was seen with while a query was awaited, and the count it dates from. */
  types: Map<string, { typename: string; at: number }>;
};

/**
 * Notes the type an answer shows a charge to have. `at` is the count the answer dates from: when
 * its query was sent, or for a mutation, now.
 */
function noteType(arrivals: Arrivals, charge: unknown, at: number): void {
  const { __typename, id } = (charge ?? {}) as { __typename?: unknown; id?: unknown };
  if (
    arrivals.awaited.size > 0 &&
    Number.isFinite(at) &&
    typeof __typename === 'string' &&
    typeof id === 'string'
  ) {
    arrivals.types.set(id, { typename: __typename, at });
  }
}

/** Writes an accountant status onto the charge, under each type the cache holds it as. */
function writeApproval(cache: Cache, id: string, status: AccountantStatus): void {
  for (const __typename of CHARGE_TYPES) {
    const charge = { __typename, id };
    if (cache.resolve(charge, 'id') != null) {
      cache.writeFragment(ChargesTableApprovalFieldsFragmentDoc, {
        ...charge,
        accountantApproval: status,
      });
    }
  }
}

/**
 * Brings a charge that a query's answer just wrote up to date with what happened to it after the
 * query was sent: drops it if it was deleted, points its lists at the type it has since taken, and
 * writes the approval made since.
 */
function bringUpToDate(cache: Cache, arrivals: Arrivals, charge: unknown): void {
  const { __typename, id } = (charge ?? {}) as { __typename?: unknown; id?: unknown };
  if (typeof id !== 'string') {
    return;
  }
  if (arrivals.deleted.has(id)) {
    dropDeletedCharge(cache, id);
    return;
  }
  const type = arrivals.types.get(id);
  if (type && type.at > arrivals.writing && type.typename !== __typename) {
    adoptChargeType(cache, { __typename: type.typename, id });
  }
  const approval = arrivals.approvals.get(id);
  if (approval && approval.at > arrivals.writing) {
    writeApproval(cache, id, approval.status);
  }
}

function chargesCacheConfig(arrivals: Arrivals): CacheExchangeOpts {
  return {
    // Lets a fragment on an interface or union (`... on Charge`) match the concrete type an
    // entity is stored under. Without it the cache guesses from the fields it happens to hold.
    possibleTypes: possibleTypes.possibleTypes,
    keys: {
      // Not entities: they have no id and belong to the object that holds them, so they are
      // stored as part of it.
      ChargeMetadata: () => null,
      ChargeSuggestions: () => null,
      FinancialAmount: () => null,
      PageInfo: () => null,
      PaginatedCharges: () => null,
      ValidationData: () => null,
      // Mutation payload wrappers.
      BatchUpdateChargesSuccessfulResult: () => null,
      BatchUpdateChargesTagsSuccessfulResult: () => null,
      CommonError: () => null,
      UpdateChargeSuccessfulResult: () => null,
    },
    resolvers: {
      Query: {
        // Lets `charge(chargeId)` be answered with a charge a list already loaded. The cache
        // links a query field to the entity it returned, and has no such link for a request
        // never made.
        charge(_parent, args, cache) {
          const linked = cache.resolve('Query', 'charge', args);
          if (typeof linked === 'string') {
            return linked;
          }
          return typeof args.chargeId === 'string'
            ? cachedChargeKeys(cache, args.chargeId)[0]
            : undefined;
        },
      },
    },
    updates: {
      Query: {
        charge(result, _args, cache) {
          adoptChargeType(cache, result.charge);
          noteType(arrivals, result.charge, arrivals.writing);
          bringUpToDate(cache, arrivals, result.charge);
        },
        // A list sent before a charge on it was deleted, approved or given another type still
        // names that charge, as it was.
        allCharges(result, _args, cache) {
          const nodes = (result.allCharges as { nodes?: unknown } | null)?.nodes;
          for (const node of Array.isArray(nodes) ? nodes : []) {
            bringUpToDate(cache, arrivals, node);
          }
        },
      },
      Mutation: {
        updateCharge(result, _args, cache) {
          const charge = (result.updateCharge as { charge?: unknown } | null)?.charge;
          adoptChargeType(cache, charge);
          noteType(arrivals, charge, ++arrivals.clock);
        },
        // The result is the new status alone. The charge's id is in the arguments, and approving
        // changes nothing else on the charge, so that is all there is to write.
        updateChargeAccountantApproval(result, args, cache) {
          const status = result.updateChargeAccountantApproval;
          if (typeof status !== 'string' || typeof args.chargeId !== 'string') {
            return;
          }
          writeApproval(cache, args.chargeId, status as AccountantStatus);
          // A list still on its way may hold the charge, and the cache may not hold it yet.
          if (arrivals.awaited.size > 0) {
            arrivals.approvals.set(args.chargeId, {
              status: status as AccountantStatus,
              at: ++arrivals.clock,
            });
          }
        },
        // The result says only that the charge is gone.
        deleteCharge(result, args, cache) {
          if (result.deleteCharge === true && typeof args.chargeId === 'string') {
            arrivals.deleted.add(args.chargeId);
            dropDeletedCharge(cache, args.chargeId);
          }
        },
      },
    },
  };
}

/**
 * Sends the operations `isInScope` accepts through `exchange`, and every other operation straight
 * on to the next exchange, as if `exchange` were not installed.
 *
 * Both paths share one downstream pipeline. Calling `forward` once per path would build the
 * exchanges after this one twice, and those hold state (the auth exchange queues and replays
 * operations): a replayed operation would then be sent twice.
 */
export function scopedExchange(
  isInScope: (operation: Operation) => boolean,
  exchange: Exchange,
): Exchange {
  return ({ client, forward, dispatchDebug }) =>
    operations$ => {
      const operations = pipe(operations$, share);
      // What `exchange` forwards, on its way to the shared downstream.
      const forwarded = makeSubject<Operation>();
      const downstreamResults = pipe(
        merge([
          pipe(
            operations,
            filter(operation => !isInScope(operation)),
          ),
          forwarded.source,
        ]),
        forward,
        share,
      );

      const scoped = exchange({
        client,
        dispatchDebug,
        // Shared, as urql shares the `forward` it hands every exchange: an exchange may read its
        // results in more than one place, and each extra subscription here would forward its
        // operations (a mutation among them) once more.
        forward: scopedOperations$ =>
          pipe(
            merge([
              pipe(
                scopedOperations$,
                tap(forwarded.next),
                filter((_operation): _operation is never => false),
              ),
              pipe(
                downstreamResults,
                filter((result: OperationResult) => isInScope(result.operation)),
              ),
            ]),
            share,
          ),
      });

      return merge([
        pipe(operations, filter(isInScope), scoped),
        pipe(
          downstreamResults,
          filter(result => !isInScope(result.operation)),
        ),
      ]);
    };
}

/**
 * Lets the client send the request the cache asks for after answering a query in part.
 *
 * When the cache holds a charge but not the parts of the row that arrive later (`@defer`), it
 * answers with what it has, marks the answer as having more to come, and asks the client to run
 * the query again against the network. The client drops that request: it still counts the query
 * as in flight, and releases it only for an answer marked stale. Unmarked, the row would keep the
 * partial charge, and every later refetch of it would be dropped too. The answer is stale in the
 * plain sense as well, so say so.
 *
 * Not while the network is already answering that query: the request the client drops is then the
 * right one to drop. Marked stale, the query would be sent again next to the response still
 * arriving.
 */
function markPartialAnswerStale(
  result: OperationResult,
  awaited: ReadonlyMap<number, number>,
): OperationResult {
  return result.hasNext &&
    !result.stale &&
    result.operation.context.meta?.cacheOutcome === 'partial' &&
    !awaited.has(result.operation.key)
    ? { ...result, stale: true }
    : result;
}

/** A part of a query's response that is not its last (`@defer`). */
function isEarlyPart(result: OperationResult): boolean {
  return !!result.hasNext && result.operation.kind === 'query';
}

/**
 * The cache, limited to `CACHED_OPERATIONS`. A function, not a shared instance: a new client must
 * start with an empty cache, which is what keeps one user's or business scope's data from reaching
 * the next (`resetUrqlClientAndNotify`).
 *
 * The cache takes a response that arrives in parts (`@defer`) only once it is complete; the parts
 * before the last go straight to whoever asked. Every part carries the whole result so far, so the
 * last one holds each row as it was when the list was read. Written part by part, it would put a
 * charge edited while the list was still arriving back to that. Written once, at the end, it is
 * an answer to a query sent before the edit, and the cache keeps the edit on top of it. Until
 * then the screen shows the early parts as it would without a cache, and a row edited in the
 * meantime asks the server for itself.
 */
export function chargesCacheExchange(): Exchange {
  return scopedExchange(isCachedOperation, input => {
    const arrivals: Arrivals = {
      clock: 0,
      awaited: new Map(),
      writing: Number.POSITIVE_INFINITY,
      deleted: new Set(),
      approvals: new Map(),
      types: new Map(),
    };
    const cache = cacheExchange(chargesCacheConfig(arrivals));
    const earlyParts = makeSubject<OperationResult>();

    const forward: ExchangeInput['forward'] = operations$ =>
      pipe(
        operations$,
        tap(operation => {
          if (operation.kind === 'query') {
            // Nothing was awaited, so everything kept is older than this query.
            if (arrivals.awaited.size === 0) {
              arrivals.approvals.clear();
              arrivals.types.clear();
            }
            if (!arrivals.awaited.has(operation.key)) {
              arrivals.awaited.set(operation.key, ++arrivals.clock);
            }
          } else if (operation.kind === 'teardown') {
            arrivals.awaited.delete(operation.key);
          }
        }),
        input.forward,
        tap(result => {
          if (isEarlyPart(result)) {
            earlyParts.next(result);
            return;
          }
          arrivals.writing = arrivals.awaited.get(result.operation.key) ?? Number.POSITIVE_INFINITY;
          arrivals.awaited.delete(result.operation.key);
        }),
        filter(result => !isEarlyPart(result)),
        share,
      );

    return operations$ =>
      merge([
        pipe(
          cache({ ...input, forward })(operations$),
          map(result => markPartialAnswerStale(result, arrivals.awaited)),
        ),
        earlyParts.source,
      ]);
  });
}
