import { Client, gql, makeResult, type Exchange, type Operation } from 'urql';
import { describe, expect, it } from 'vitest';
import { filter, map, pipe, tap } from 'wonka';
import { lookupCacheExchange } from '../lookup-cache-exchange.js';

const LOOKUP = gql`
  query AllTags {
    allTags {
      id
    }
  }
`;
const OTHER = gql`
  query ChargeScreen {
    charge {
      id
    }
  }
`;
const MUTATION = gql`
  mutation UpdateTag {
    updateTag
  }
`;

/** A client whose network answers every operation at once and records what it was sent. */
function setup(ttlMs = 1000) {
  const sent: Operation[] = [];
  let time = 0;
  const network: Exchange = () => operations$ =>
    pipe(
      operations$,
      filter(operation => operation.kind !== 'teardown'),
      tap(operation => sent.push(operation)),
      map(operation => makeResult(operation, { data: { answer: sent.length } })),
    );
  const client = new Client({
    url: 'http://localhost/graphql',
    exchanges: [lookupCacheExchange(new Set(['AllTags']), ttlMs, () => time), network],
  });
  return {
    client,
    sent: () => sent.length,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const answer = async (promise: Promise<{ data?: unknown }>) =>
  ((await promise).data as { answer: number }).answer;

describe('lookupCacheExchange', () => {
  it('answers a repeated lookup query from the cache', async () => {
    const { client, sent } = setup();

    expect(await answer(client.query(LOOKUP, {}).toPromise())).toBe(1);
    expect(await answer(client.query(LOOKUP, {}).toPromise())).toBe(1);
    expect(sent()).toBe(1);
  });

  it('sends every other query to the network each time', async () => {
    const { client, sent } = setup();

    await client.query(OTHER, {}).toPromise();
    await client.query(OTHER, {}).toPromise();
    expect(sent()).toBe(2);
  });

  it('asks again once the answer is older than the time to live', async () => {
    const { client, sent, advance } = setup(1000);

    await client.query(LOOKUP, {}).toPromise();
    advance(999);
    await client.query(LOOKUP, {}).toPromise();
    expect(sent()).toBe(1);
    advance(1);
    expect(await answer(client.query(LOOKUP, {}).toPromise())).toBe(2);
  });

  it('sends a network-only request and keeps its answer', async () => {
    const { client, sent } = setup();

    await client.query(LOOKUP, {}).toPromise();
    expect(
      await answer(client.query(LOOKUP, {}, { requestPolicy: 'network-only' }).toPromise()),
    ).toBe(2);
    expect(await answer(client.query(LOOKUP, {}).toPromise())).toBe(2);
    expect(sent()).toBe(2);
  });

  it('forgets every answer after a mutation', async () => {
    const { client, sent } = setup();

    await client.query(LOOKUP, {}).toPromise();
    await client.mutation(MUTATION, {}).toPromise();
    expect(await answer(client.query(LOOKUP, {}).toPromise())).toBe(3);
    expect(sent()).toBe(3);
  });

  it('keeps no answer that carried an error', async () => {
    const sent: Operation[] = [];
    const failing: Exchange = () => operations$ =>
      pipe(
        operations$,
        filter(operation => operation.kind !== 'teardown'),
        tap(operation => sent.push(operation)),
        map(operation => makeResult(operation, { errors: [{ message: 'nope' }] })),
      );
    const client = new Client({
      url: 'http://localhost/graphql',
      exchanges: [lookupCacheExchange(new Set(['AllTags'])), failing],
    });

    await client.query(LOOKUP, {}).toPromise();
    await client.query(LOOKUP, {}).toPromise();
    expect(sent).toHaveLength(2);
  });
});
