import {
  Client,
  fetchExchange,
  getOperationName,
  gql,
  makeResult,
  type Exchange,
  type Operation,
  type OperationResult,
} from 'urql';
import { describe, expect, it } from 'vitest';
import { filter, makeSubject, merge, pipe, tap } from 'wonka';
import {
  AllChargesDocument,
  DeleteChargeDocument,
  RefetchChargeForChargesTableDocument,
  UpdateChargeAccountantApprovalDocument,
  UpdateChargeDocument,
  type AllChargesQuery,
} from '../../gql/graphql.js';
import { chargesCacheExchange } from '../urql-cache.js';

// A real client with the cache in front of a scripted, request-recording `fetch`, so the tests
// assert on the requests actually sent. Responses carry `__typename` on every object, as the
// server's do: the cache asks for it everywhere.

function makeCharge(overrides: Record<string, unknown> = {}) {
  return {
    id: 'charge-1',
    __typename: 'CommonCharge',
    minEventDate: '2024-01-01',
    minDebitDate: null,
    minDocumentsDate: null,
    maxDebitDate: null,
    maxEventDate: '2024-01-01',
    maxDocumentsDate: null,
    totalAmount: { __typename: 'FinancialAmount', raw: -100, currency: 'ILS' },
    vat: { __typename: 'FinancialAmount', raw: -15 },
    counterparty: { __typename: 'LtdFinancialEntity', name: 'Acme', id: 'business-1' },
    userDescription: null as string | null,
    tags: [{ __typename: 'Tag', id: 'tag-1', name: 'Office', namePath: null }],
    taxCategory: { __typename: 'TaxCategory', id: 'tax-1', name: 'Expenses' },
    metadata: {
      __typename: 'ChargeMetadata',
      transactionsCount: 1,
      documentsCount: 1,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
    },
    accountantApproval: 'UNAPPROVED',
    validationData: { __typename: 'ValidationData', missingInfo: ['DESCRIPTION'] },
    ...overrides,
  };
}

/** The parts of a row that arrive later (`@defer`). Charge mutations do not return them. */
function withDeferredParts(charge: ReturnType<typeof makeCharge>) {
  return {
    ...charge,
    metadata: { ...charge.metadata, invalidLedger: 'VALID' },
    missingInfoSuggestions: {
      __typename: 'ChargeSuggestions',
      description: 'Suggested description',
      tags: [],
    },
  };
}

type Responder = (variables: Record<string, unknown>) => unknown;

function makeClient(operations: string[], responses: Record<string, Responder>): Client {
  const scriptedFetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      operationName: string;
      variables?: Record<string, unknown>;
    };
    operations.push(body.operationName);
    const payload = JSON.stringify({ data: responses[body.operationName]?.(body.variables ?? {}) });
    return {
      status: 200,
      ok: true,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      text: async () => payload,
      json: async () => JSON.parse(payload),
    } as unknown as Response;
  }) as unknown as typeof fetch;

  return new Client({
    url: 'http://localhost/graphql',
    exchanges: [chargesCacheExchange(), fetchExchange],
    fetch: scriptedFetch,
    preferGetMethod: false,
  });
}

const LIST_VARIABLES = { page: 0, limit: 100, filters: {} };

/**
 * A network the test answers by hand, in place of `fetch`: a response can then stay open after its
 * first part, as a `@defer` response does while the server is still computing the rest.
 */
function manualNetwork() {
  const sent: Operation[] = [];
  const results = makeSubject<OperationResult>();
  const exchange: Exchange = () => operations$ =>
    merge([
      pipe(
        operations$,
        tap(operation => {
          if (operation.kind !== 'teardown') {
            sent.push(operation);
          }
        }),
        filter((_operation): _operation is never => false),
      ),
      results.source,
    ]);
  return {
    exchange,
    /** The operations that reached the network, in order. */
    sent: () => sent.map(operation => getOperationName(operation.query)),
    /** Answers the latest operation of that name. `hasNext` leaves its response open. */
    answer(name: string, data: unknown, hasNext = false) {
      const operation = [...sent].reverse().find(op => getOperationName(op.query) === name);
      if (!operation) {
        throw new Error(`${name} was not sent`);
      }
      results.next(makeResult(operation, { data: data as Record<string, unknown>, hasNext }));
    },
  };
}

function listOf(...charges: unknown[]): Responder {
  return () => ({
    allCharges: {
      __typename: 'PaginatedCharges',
      nodes: charges,
      pageInfo: { __typename: 'PageInfo', totalPages: 1 },
    },
  });
}

/** The fields of a charge as a query result holds them, without the fragment-masking types. */
type LooseCharge = Record<string, unknown> & { __typename: string };

/**
 * Subscribes to the All Charges list as the screen does (always from the network) and keeps the
 * subscription open, so the cache can hand it the list again when a charge in it changes.
 */
async function followList(client: Client): Promise<{ latest: () => LooseCharge[] }> {
  let latest: OperationResult<AllChargesQuery> | undefined;
  client
    .query(AllChargesDocument, LIST_VARIABLES, { requestPolicy: 'network-only' })
    .subscribe(result => {
      latest = result;
    });
  await settle();
  return {
    latest: () => (latest?.data?.allCharges.nodes ?? []) as unknown as LooseCharge[],
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

describe('charges cache', () => {
  it("updates a listed charge from a mutation's result, without a request", async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(withDeferredParts(makeCharge())),
      UpdateCharge: () => ({
        updateCharge: {
          __typename: 'UpdateChargeSuccessfulResult',
          charge: makeCharge({
            userDescription: 'Rent',
            validationData: { __typename: 'ValidationData', missingInfo: [] },
          }),
        },
      }),
    });
    const list = await followList(client);
    expect(list.latest()[0].userDescription).toBeNull();

    await client
      .mutation(UpdateChargeDocument, {
        chargeId: 'charge-1',
        fields: { userDescription: 'Rent' },
      })
      .toPromise();
    await settle();

    expect(list.latest()[0].userDescription).toBe('Rent');
    expect(list.latest()[0].validationData).toMatchObject({ missingInfo: [] });
    // The deferred parts were not in the mutation's result and keep what the list loaded.
    expect(list.latest()[0].metadata).toMatchObject({ invalidLedger: 'VALID' });
    expect(operations).toEqual(['AllCharges', 'UpdateCharge']);
  });

  it('writes a new accountant status onto the charge, from the arguments and the result', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(withDeferredParts(makeCharge())),
      UpdateChargeAccountantApproval: () => ({ updateChargeAccountantApproval: 'APPROVED' }),
    });
    const list = await followList(client);

    await client
      .mutation(UpdateChargeAccountantApprovalDocument, {
        chargeId: 'charge-1',
        status: 'APPROVED',
      })
      .toPromise();
    await settle();

    expect(list.latest()[0].accountantApproval).toBe('APPROVED');
    expect(operations).toEqual(['AllCharges', 'UpdateChargeAccountantApproval']);
  });

  it('answers a row read with a charge the list already loaded', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(withDeferredParts(makeCharge())),
      RefetchChargeForChargesTable: () => ({ charge: withDeferredParts(makeCharge()) }),
    });
    await followList(client);

    const read = await client
      .query(
        RefetchChargeForChargesTableDocument,
        { chargeId: 'charge-1' },
        { requestPolicy: 'cache-first' },
      )
      .toPromise();

    expect(read.data?.charge.id).toBe('charge-1');
    expect(operations).toEqual(['AllCharges']);

    // A refetch still goes to the server when asked to.
    await client
      .query(
        RefetchChargeForChargesTableDocument,
        { chargeId: 'charge-1' },
        { requestPolicy: 'network-only' },
      )
      .toPromise();
    expect(operations).toEqual(['AllCharges', 'RefetchChargeForChargesTable']);
  });

  it('asks the server for a row whose deferred parts it does not hold', async () => {
    // A charges table whose list did not go through the cache: all the cache has of the charge
    // is what a mutation returned.
    const operations: string[] = [];
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: makeCharge() },
      }),
      RefetchChargeForChargesTable: () => ({ charge: withDeferredParts(makeCharge()) }),
    });
    await client
      .mutation(UpdateChargeDocument, { chargeId: 'charge-1', fields: { userDescription: '' } })
      .toPromise();

    const results: OperationResult[] = [];
    client
      .query(
        RefetchChargeForChargesTableDocument,
        { chargeId: 'charge-1' },
        { requestPolicy: 'cache-first' },
      )
      .subscribe(result => results.push(result));
    await settle();

    expect(operations).toEqual(['UpdateCharge', 'RefetchChargeForChargesTable']);
    expect(
      (results.at(-1)?.data as { charge: LooseCharge } | undefined)?.charge.metadata,
    ).toMatchObject({ invalidLedger: 'VALID' });
  });

  it('keeps a charge in its list when an edit changes its concrete type', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(
        withDeferredParts(makeCharge()),
        withDeferredParts(makeCharge({ id: 'charge-2' })),
      ),
      // Setting a business trip turns the common charge into a business-trip charge.
      UpdateCharge: () => ({
        updateCharge: {
          __typename: 'UpdateChargeSuccessfulResult',
          charge: makeCharge({
            __typename: 'BusinessTripCharge',
            userDescription: 'Conference',
            businessTrip: { __typename: 'BusinessTrip', id: 'trip-1', name: 'Berlin' },
          }),
        },
      }),
      RefetchChargeForChargesTable: () => ({
        charge: withDeferredParts(
          makeCharge({
            __typename: 'BusinessTripCharge',
            userDescription: 'Conference',
            businessTrip: { __typename: 'BusinessTrip', id: 'trip-1', name: 'Berlin' },
          }),
        ),
      }),
    });
    const list = await followList(client);

    await client
      .mutation(UpdateChargeDocument, {
        chargeId: 'charge-1',
        fields: { businessTripID: 'trip-1' },
      })
      .toPromise();
    // The edit form refetches the row afterwards, which brings the deferred parts for the new type.
    await client
      .query(
        RefetchChargeForChargesTableDocument,
        { chargeId: 'charge-1' },
        { requestPolicy: 'network-only' },
      )
      .toPromise();
    await settle();

    expect(list.latest().map(charge => [charge.id, charge.__typename])).toEqual([
      ['charge-1', 'BusinessTripCharge'],
      ['charge-2', 'CommonCharge'],
    ]);
    expect(list.latest()[0].userDescription).toBe('Conference');
    expect(list.latest()[0].businessTrip).toMatchObject({ name: 'Berlin' });
    expect(operations).toEqual(['AllCharges', 'UpdateCharge', 'RefetchChargeForChargesTable']);
  });

  it('takes a deleted charge out of its list, and keeps it out when another charge changes', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(
        withDeferredParts(makeCharge()),
        withDeferredParts(makeCharge({ id: 'charge-2' })),
      ),
      DeleteCharge: () => ({ deleteCharge: true }),
      UpdateChargeAccountantApproval: () => ({ updateChargeAccountantApproval: 'APPROVED' }),
    });
    const list = await followList(client);

    await client.mutation(DeleteChargeDocument, { chargeId: 'charge-2' }).toPromise();
    await settle();
    expect(list.latest().map(charge => charge.id)).toEqual(['charge-1']);

    // Any later change to the list's other charges hands the whole list over again.
    await client
      .mutation(UpdateChargeAccountantApprovalDocument, {
        chargeId: 'charge-1',
        status: 'APPROVED',
      })
      .toPromise();
    await settle();

    expect(list.latest().map(charge => [charge.id, charge.accountantApproval])).toEqual([
      ['charge-1', 'APPROVED'],
    ]);
    expect(operations).toEqual(['AllCharges', 'DeleteCharge', 'UpdateChargeAccountantApproval']);
  });

  it('keeps a charge in its list when deleting it fails', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      AllCharges: listOf(withDeferredParts(makeCharge())),
      DeleteCharge: () => ({ deleteCharge: false }),
    });
    const list = await followList(client);

    await client.mutation(DeleteChargeDocument, { chargeId: 'charge-1' }).toPromise();
    await settle();

    expect(list.latest().map(charge => charge.id)).toEqual(['charge-1']);
  });

  describe('while a list is still arriving', () => {
    // The response is open after its first part, as a `@defer` response is while the server
    // computes the rest. Its last part carries every row as it was when the list was read.
    async function openList() {
      const network = manualNetwork();
      const client = new Client({
        url: 'http://localhost/graphql',
        exchanges: [chargesCacheExchange(), network.exchange],
      });
      let latest: OperationResult<AllChargesQuery> | undefined;
      client
        .query(AllChargesDocument, LIST_VARIABLES, { requestPolicy: 'network-only' })
        .subscribe(result => {
          latest = result;
        });
      await settle();
      network.answer(
        'AllCharges',
        listOf(makeCharge(), makeCharge({ id: 'charge-2' }))({}),
        true,
      );
      await settle();
      return {
        network,
        client,
        result: () => latest,
        shown: () => (latest?.data?.allCharges.nodes ?? []) as unknown as LooseCharge[],
        /** The rest of the response: the same rows, now with their deferred parts. */
        async complete() {
          network.answer(
            'AllCharges',
            listOf(
              withDeferredParts(makeCharge()),
              withDeferredParts(makeCharge({ id: 'charge-2' })),
            )({}),
          );
          await settle();
        },
      };
    }

    it('shows the first part at once', async () => {
      const list = await openList();

      expect(list.shown().map(charge => charge.id)).toEqual(['charge-1', 'charge-2']);
      expect(list.result()?.hasNext).toBe(true);

      await list.complete();
      expect(list.shown()[0].metadata).toMatchObject({ invalidLedger: 'VALID' });
      expect(list.result()?.hasNext).toBe(false);
      expect(list.network.sent()).toEqual(['AllCharges']);
    });

    it('keeps an approval made meanwhile, and does not fetch the list again', async () => {
      const list = await openList();

      const approval = list.client
        .mutation(UpdateChargeAccountantApprovalDocument, {
          chargeId: 'charge-1',
          status: 'APPROVED',
        })
        .toPromise();
      await settle();
      list.network.answer('UpdateChargeAccountantApproval', {
        updateChargeAccountantApproval: 'APPROVED',
      });
      await approval;
      await settle();
      expect(list.network.sent()).toEqual(['AllCharges', 'UpdateChargeAccountantApproval']);

      await list.complete();
      expect(list.shown().map(charge => [charge.id, charge.accountantApproval])).toEqual([
        ['charge-1', 'APPROVED'],
        ['charge-2', 'UNAPPROVED'],
      ]);
      expect(list.shown()[0].metadata).toMatchObject({ invalidLedger: 'VALID' });
      expect(list.network.sent()).toEqual(['AllCharges', 'UpdateChargeAccountantApproval']);
    });

    it('keeps an edit made meanwhile', async () => {
      const list = await openList();

      const edit = list.client
        .mutation(UpdateChargeDocument, {
          chargeId: 'charge-1',
          fields: { userDescription: 'Rent' },
        })
        .toPromise();
      await settle();
      list.network.answer('UpdateCharge', {
        updateCharge: {
          __typename: 'UpdateChargeSuccessfulResult',
          charge: makeCharge({
            userDescription: 'Rent',
            validationData: { __typename: 'ValidationData', missingInfo: [] },
          }),
        },
      });
      await edit;
      await settle();

      await list.complete();
      expect(list.shown()[0].userDescription).toBe('Rent');
      expect(list.shown()[0].validationData).toMatchObject({ missingInfo: [] });
      expect(list.shown()[0].metadata).toMatchObject({ invalidLedger: 'VALID' });
      expect(list.network.sent()).toEqual(['AllCharges', 'UpdateCharge']);
    });

    it('keeps a change of type made meanwhile', async () => {
      const list = await openList();
      const asBusinessTrip = makeCharge({
        __typename: 'BusinessTripCharge',
        userDescription: 'Conference',
        businessTrip: { __typename: 'BusinessTrip', id: 'trip-1', name: 'Berlin' },
      });

      const edit = list.client
        .mutation(UpdateChargeDocument, {
          chargeId: 'charge-1',
          fields: { businessTripID: 'trip-1' },
        })
        .toPromise();
      await settle();
      list.network.answer('UpdateCharge', {
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: asBusinessTrip },
      });
      await edit;
      await settle();

      // The rest of the list still names the charge by the type it had.
      await list.complete();
      expect(list.shown().map(charge => [charge.id, charge.__typename])).toEqual([
        ['charge-1', 'BusinessTripCharge'],
        ['charge-2', 'CommonCharge'],
      ]);
      expect(list.shown()[0].userDescription).toBe('Conference');
      expect(list.shown()[0].businessTrip).toMatchObject({ name: 'Berlin' });
      expect(list.shown()[0].metadata).toMatchObject({ invalidLedger: 'VALID' });
      expect(list.network.sent()).toEqual(['AllCharges', 'UpdateCharge']);
    });

    it('keeps what a row refetched meanwhile', async () => {
      const list = await openList();

      const refetch = list.client
        .query(
          RefetchChargeForChargesTableDocument,
          { chargeId: 'charge-1' },
          { requestPolicy: 'network-only' },
        )
        .toPromise();
      await settle();
      list.network.answer('RefetchChargeForChargesTable', {
        charge: {
          ...withDeferredParts(makeCharge({ userDescription: 'Edited elsewhere' })),
          metadata: { ...makeCharge().metadata, invalidLedger: 'INVALID' },
        },
      });
      await refetch;
      await settle();

      await list.complete();
      expect(list.shown()[0].userDescription).toBe('Edited elsewhere');
      // The row's own answer is newer than the list's, for the deferred parts as well.
      expect(list.shown()[0].metadata).toMatchObject({ invalidLedger: 'INVALID' });
      expect(list.shown()[1].metadata).toMatchObject({ invalidLedger: 'VALID' });
    });

    it('keeps a charge deleted meanwhile out of the list', async () => {
      const list = await openList();

      const deletion = list.client
        .mutation(DeleteChargeDocument, { chargeId: 'charge-2' })
        .toPromise();
      await settle();
      list.network.answer('DeleteCharge', { deleteCharge: true });
      await deletion;
      await settle();

      await list.complete();
      expect(list.shown().map(charge => charge.id)).toEqual(['charge-1']);
      expect(list.network.sent()).toEqual(['AllCharges', 'DeleteCharge']);
    });
  });

  it('does not fetch a list again when another list sharing an entity arrives while it streams', async () => {
    // Two pages of one filter share their counterparty. The second page's answer writes that
    // entity, which makes the cache read the first page again.
    const network = manualNetwork();
    const client = new Client({
      url: 'http://localhost/graphql',
      exchanges: [chargesCacheExchange(), network.exchange],
    });
    const SECOND_PAGE = { ...LIST_VARIABLES, page: 1 };
    client
      .query(AllChargesDocument, LIST_VARIABLES, { requestPolicy: 'network-only' })
      .subscribe(() => {});
    await settle();
    network.answer('AllCharges', listOf(makeCharge())({}), true);
    await settle();

    client
      .query(AllChargesDocument, SECOND_PAGE, { requestPolicy: 'network-only' })
      .subscribe(() => {});
    await settle();
    network.answer('AllCharges', listOf(withDeferredParts(makeCharge({ id: 'charge-2' })))({}));
    await settle();

    expect(network.sent()).toEqual(['AllCharges', 'AllCharges']);
  });

  it('sends each operation once', async () => {
    const operations: string[] = [];
    const client = makeClient(operations, {
      UpdateCharge: () => ({
        updateCharge: { __typename: 'UpdateChargeSuccessfulResult', charge: makeCharge() },
      }),
      UpdateChargeAccountantApproval: () => ({ updateChargeAccountantApproval: 'APPROVED' }),
    });

    await client
      .mutation(UpdateChargeDocument, { chargeId: 'charge-1', fields: { userDescription: '' } })
      .toPromise();
    await client
      .mutation(UpdateChargeAccountantApprovalDocument, {
        chargeId: 'charge-1',
        status: 'APPROVED',
      })
      .toPromise();

    expect(operations).toEqual(['UpdateCharge', 'UpdateChargeAccountantApproval']);
  });

  it('leaves every other operation uncached', async () => {
    const SomeListQuery = gql`
      query SomeList {
        allTags {
          id
          name
        }
      }
    `;
    const SomeMutation = gql`
      mutation SomeMutation {
        addTag(name: "x")
      }
    `;
    const operations: string[] = [];
    const client = makeClient(operations, {
      SomeList: () => ({ allTags: [{ id: 'tag-1', name: 'Office' }] }),
      SomeMutation: () => ({ addTag: true }),
    });

    const first = await client.query(SomeListQuery, {}).toPromise();
    const second = await client.query(SomeListQuery, {}).toPromise();
    const mutated = await client.mutation(SomeMutation, {}).toPromise();

    // Not cached: the same query goes to the network again, as it always has. The response
    // reaches the caller as sent, with no `__typename` asked for on its behalf.
    expect(first.data).toEqual({ allTags: [{ id: 'tag-1', name: 'Office' }] });
    expect(second.data).toEqual(first.data);
    expect(mutated.data).toEqual({ addTag: true });
    expect(operations).toEqual(['SomeList', 'SomeList', 'SomeMutation']);
  });

  it('starts empty for every new client', async () => {
    // What keeps one user's or business scope's charges from reaching the next: a reset builds a
    // new client, and with it a new cache.
    const firstOperations: string[] = [];
    const first = makeClient(firstOperations, {
      AllCharges: listOf(withDeferredParts(makeCharge())),
    });
    await followList(first);

    const secondOperations: string[] = [];
    const second = makeClient(secondOperations, {
      RefetchChargeForChargesTable: () => ({ charge: withDeferredParts(makeCharge()) }),
    });
    await second
      .query(
        RefetchChargeForChargesTableDocument,
        { chargeId: 'charge-1' },
        { requestPolicy: 'cache-first' },
      )
      .toPromise();

    expect(secondOperations).toEqual(['RefetchChargeForChargesTable']);
  });
});
