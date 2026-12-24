// @vitest-environment node

import { createSchema, createYoga } from 'graphql-yoga';
import type { RequestParameters } from 'relay-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGraphQL } from '../network.js';
import { toSentVariables } from '../use-mutation.js';

vi.mock('../../providers/urql.js', () => ({
  getAuthHeaders: async () => ({}),
  onGraphqlClientReset: () => () => undefined,
  refreshAuth: async () => undefined,
  resolveGraphQLUrl: () => 'http://api.test/graphql',
  hasUnauthenticatedError: () => false,
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

/** The server the app runs on, with one mutation that reads the files it is sent. */
const yoga = createYoga({
  logging: false,
  schema: createSchema({
    typeDefs: /* GraphQL */ `
      scalar FileScalar
      type Query {
        ok: Boolean
      }
      type Mutation {
        upload(documents: [FileScalar!]!, chargeId: ID): [String!]!
      }
    `,
    resolvers: {
      Mutation: {
        upload: async (_, { documents, chargeId }: { documents: File[]; chargeId: string }) =>
          Promise.all(
            documents.map(async file => `${chargeId}/${file.name}: ${await file.text()}`),
          ),
      },
    },
  }),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('files sent with a mutation', () => {
  it('reach the resolver, each in its own variable', async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const answer = await yoga.fetch(url, init);
      // Yoga hands back a response class of its own; the browser would have built this one.
      const type = answer.headers.get('content-type') ?? '';
      return new Response(await answer.text(), { headers: { 'content-type': type } });
    });
    const { variables, uploadables } = toSentVariables({
      documents: [new File(['one'], 'a.pdf'), new File(['two'], 'b.pdf')],
      chargeId: 'charge-1',
    });

    const response = await new Promise((resolve, reject) => {
      const answer = fetchGraphQL(
        {
          name: 'Upload',
          operationKind: 'mutation',
          text: 'mutation Upload($documents: [FileScalar!]!, $chargeId: ID) { upload(documents: $documents, chargeId: $chargeId) }',
        } as RequestParameters,
        variables,
        {},
        uploadables,
      ) as unknown as { subscribe(observer: object): unknown };
      answer.subscribe({ next: resolve, error: reject });
    });

    expect(response).toMatchObject({
      data: { upload: ['charge-1/a.pdf: one', 'charge-1/b.pdf: two'] },
    });
  });
});
