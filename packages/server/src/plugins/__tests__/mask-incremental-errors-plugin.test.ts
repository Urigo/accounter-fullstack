import { GraphQLError } from 'graphql';
import { createSchema, createYoga } from 'graphql-yoga';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import { describe, expect, it } from 'vitest';
import { maskIncrementalErrorsPlugin } from '../mask-incremental-errors-plugin.js';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const schema = createSchema({
  typeDefs: /* GraphQL */ `
    type Query {
      hello: String
      boom: String
      deferredBoom: String
      deferredForbidden: String
      streamBoom: [String]
      streamForbidden: [String]
    }
  `,
  resolvers: {
    Query: {
      hello: () => 'w',
      boom: () => {
        throw new Error('sync internal detail');
      },
      deferredBoom: async () => {
        await wait(5);
        throw new Error('deferred internal detail');
      },
      deferredForbidden: async () => {
        await wait(5);
        throw new GraphQLError('Deferred not allowed', { extensions: { code: 'FORBIDDEN' } });
      },
      streamBoom: async function* () {
        yield 'a';
        throw new Error('stream internal detail');
      },
      streamForbidden: async function* () {
        yield 'a';
        throw new GraphQLError('Stream not allowed', { extensions: { code: 'FORBIDDEN' } });
      },
    },
  },
});

function createTestYoga() {
  return createYoga({
    schema,
    logging: false,
    plugins: [useDeferStream(), maskIncrementalErrorsPlugin()],
  });
}

async function post(query: string, accept = 'multipart/mixed'): Promise<string> {
  const response = await createTestYoga().fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept },
    body: JSON.stringify({ query }),
  });
  return response.text();
}

describe('maskIncrementalErrorsPlugin', () => {
  it('still masks a regular (non-incremental) unexpected error', async () => {
    const body = await post('{ boom }', 'application/json');
    expect(body).toContain('Unexpected error.');
    expect(body).not.toContain('sync internal detail');
  });

  it('masks an unexpected error from a @defer fragment', async () => {
    const body = await post('{ hello ... @defer { deferredBoom } }');
    expect(body).toContain('w');
    expect(body).toContain('incremental');
    expect(body).toContain('Unexpected error.');
    expect(body).not.toContain('deferred internal detail');
  });

  it('passes a deliberate GraphQLError from a @defer fragment through', async () => {
    const body = await post('{ hello ... @defer { deferredForbidden } }');
    expect(body).toContain('Deferred not allowed');
    expect(body).not.toContain('Unexpected error.');
  });

  it('masks an unexpected error from a @stream item', async () => {
    const body = await post('{ streamBoom @stream(initialCount: 1) }');
    expect(body).toContain('incremental');
    expect(body).toContain('Unexpected error.');
    expect(body).not.toContain('stream internal detail');
  });

  it('passes a deliberate GraphQLError from a @stream item through', async () => {
    const body = await post('{ streamForbidden @stream(initialCount: 1) }');
    expect(body).toContain('Stream not allowed');
    expect(body).not.toContain('Unexpected error.');
  });
});
