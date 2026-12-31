import { fetchQuery } from 'react-relay';
import {
  createOperationDescriptor,
  createReaderSelector,
  Environment,
  getFragment,
  getRequest,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
} from 'relay-runtime';
import { describe, expect, it } from 'vitest';
import type { ChargeRowsRefetchQuery } from '../../__generated__/ChargeRowsRefetchQuery.graphql.js';
import { chargeRowDiscussionsFragment, chargeRowRefetchQuery } from '../charge-rows.js';

/**
 * The counter on a charge's row is a deferred part of its own. After any discussion change the row
 * is read again (`ChargeRowsRefetchQuery`, which the charge's details call through `onChange`), and
 * the new counts reach the store with that part.
 */

type Part = { total: number; open: number } | null;

const ROW = {
  __typename: 'CommonCharge',
  __isCharge: 'CommonCharge',
  id: 'charge-1',
  accountantApproval: 'UNAPPROVED',
  minEventDate: '2025-01-02',
  minDebitDate: '2025-01-03',
  minDocumentsDate: null,
  maxEventDate: '2025-01-02',
  maxDebitDate: '2025-01-03',
  maxDocumentsDate: null,
  totalAmount: { raw: -117, currency: 'ILS' },
  vat: { raw: -17 },
  counterparty: null,
  userDescription: 'Office chairs',
  tags: [],
  taxCategory: null,
  metadata: {
    transactionsCount: 1,
    documentsCount: 1,
    ledgerCount: 0,
    miscExpensesCount: 0,
    depreciationRecordsCount: 0,
  },
  validationData: { missingInfo: [] },
};

/** The counter's deferred part, as the server sends it after the row. */
function discussionsPart(summary: { total: number; open: number }): GraphQLResponse {
  return {
    // `__isCharge` is how the server answers whether the node is a `Charge`: every part has it.
    data: { __isCharge: 'CommonCharge', id: 'charge-1', discussionSummary: summary },
    label: 'ChargeRowsRefetchQuery$defer$ChargeRowsDiscussions_charge',
    path: ['node'],
    extensions: { is_final: true },
  } as unknown as GraphQLResponse;
}

/** An environment whose server answers each fetch with the next summary, as a row then deferred parts. */
function environmentAnswering(summaries: Array<{ total: number; open: number }>): {
  environment: Environment;
  fetches: () => number;
} {
  let fetched = 0;
  const environment = new Environment({
    network: Network.create(() =>
      Observable.create(sink => {
        const summary = summaries[Math.min(fetched, summaries.length - 1)]!;
        fetched += 1;
        sink.next({
          data: { node: ROW },
          extensions: { is_final: false },
        } as unknown as GraphQLResponse);
        sink.next(discussionsPart(summary));
        sink.complete();
      }),
    ),
    store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
  });
  return { environment, fetches: () => fetched };
}

function refetchRow(environment: Environment): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    fetchQuery<ChargeRowsRefetchQuery>(
      environment,
      chargeRowRefetchQuery,
      { id: 'charge-1', withDetails: false },
      { fetchPolicy: 'network-only' },
    ).subscribe({ complete: resolve, error: reject });
  });
}

/** What the store has of the counter's fragment on the charge: what the list reads. */
function counterInStore(environment: Environment): Part {
  const { request } = createOperationDescriptor(getRequest(chargeRowRefetchQuery), {
    id: 'charge-1',
    withDetails: false,
  });
  const selector = createReaderSelector(
    getFragment(chargeRowDiscussionsFragment),
    'charge-1',
    {},
    request,
  );
  const snapshot = environment.lookup(selector);
  if (snapshot.isMissingData) {
    return null;
  }
  return (snapshot.data as { discussionSummary: { total: number; open: number } })
    .discussionSummary;
}

describe('the counter of a charge row', () => {
  it('is a deferred part of the row query, apart from the row and the other deferred part', () => {
    const operation = createOperationDescriptor(getRequest(chargeRowRefetchQuery), {
      id: 'charge-1',
      withDetails: false,
    });
    const text = JSON.stringify(operation.request.node);
    expect(text).toContain('ChargeRowsRefetchQuery$defer$ChargeRowsDiscussions_charge');
    expect(text).toContain('ChargeRowsRefetchQuery$defer$ChargeRowsDeferred_charge');
  });

  it('is in the store once its part arrives, not before the row', async () => {
    const { environment } = environmentAnswering([{ total: 2, open: 1 }]);
    expect(counterInStore(environment)).toBeNull();

    await refetchRow(environment);

    expect(counterInStore(environment)).toEqual({ total: 2, open: 1 });
  });

  it('is read again with the row after a change, and the store takes the new counts', async () => {
    // A discussion was resolved: one open issue became none, and the charge still has two.
    const { environment, fetches } = environmentAnswering([
      { total: 2, open: 1 },
      { total: 2, open: 0 },
    ]);
    await refetchRow(environment);
    expect(counterInStore(environment)).toEqual({ total: 2, open: 1 });

    await refetchRow(environment);

    expect(fetches()).toBe(2);
    expect(counterInStore(environment)).toEqual({ total: 2, open: 0 });
  });
});
