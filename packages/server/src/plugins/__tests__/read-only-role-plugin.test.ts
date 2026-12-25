import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSchema, createYoga } from 'graphql-yoga';
import { describe, expect, it, vi } from 'vitest';
import { READ_ONLY_ROLE_CODE } from '../../shared/helpers/read-only-role.js';
import { useReadOnlyRoles } from '../read-only-role-plugin.js';

/**
 * The plugin on a schema of its own, where every resolver is a spy: what is held here is that a
 * refused mutation runs nothing. The real schema, the real roles and the real database are in
 * `src/__tests__/read-only-role.integration.test.ts`.
 */

type Response = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: { code?: string; coordinate?: string } }>;
};

function setup(readOnly: boolean) {
  const resolvers = {
    hello: vi.fn(() => 'world'),
    rename: vi.fn(() => true),
    remove: vi.fn(() => true),
  };
  const isReadOnly = vi.fn(async () => readOnly);
  const yoga = createYoga({
    logging: false,
    maskedErrors: false,
    schema: createSchema({
      typeDefs: /* GraphQL */ `
        type Query {
          hello: String!
        }
        type Mutation {
          rename(name: String!): Boolean!
          remove: Boolean!
        }
      `,
      resolvers: {
        Query: { hello: resolvers.hello },
        Mutation: { rename: resolvers.rename, remove: resolvers.remove },
      },
    }),
    plugins: [useReadOnlyRoles({ isReadOnly })],
  });
  const run = async (query: string, operationName?: string): Promise<Response> => {
    const response = await yoga.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query, operationName }),
    });
    return (await response.json()) as Response;
  };
  return { run, resolvers, isReadOnly };
}

describe('useReadOnlyRoles', () => {
  it('refuses a mutation of a read-only member before any resolver runs', async () => {
    const { run, resolvers } = setup(true);

    const result = await run('mutation { rename(name: "x") }');

    expect(resolvers.rename).not.toHaveBeenCalled();
    expect('data' in result).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors![0]!.extensions).toEqual({
      code: READ_ONLY_ROLE_CODE,
      coordinate: 'Mutation.rename',
    });
  });

  it('refuses before the variables are read', async () => {
    const { run, resolvers } = setup(true);

    // `$name` is required and missing: execution would fail on it first.
    const result = await run('mutation ($name: String!) { rename(name: $name) }');

    expect(result.errors?.map(error => error.extensions?.code)).toEqual([READ_ONLY_ROLE_CODE]);
    expect(resolvers.rename).not.toHaveBeenCalled();
  });

  it('refuses every root field of the operation, through aliases and fragments', async () => {
    const { run, resolvers } = setup(true);

    const result = await run(/* GraphQL */ `
      mutation Many {
        first: rename(name: "a")
        second: rename(name: "b")
        ... on Mutation {
          ...Rest
        }
      }
      fragment Rest on Mutation {
        remove
      }
    `);

    expect(result.errors?.map(error => error.extensions?.coordinate)).toEqual([
      'Mutation.rename',
      'Mutation.remove',
    ]);
    expect(resolvers.rename).not.toHaveBeenCalled();
    expect(resolvers.remove).not.toHaveBeenCalled();
  });

  it('picks the operation that was asked for out of a document with several', async () => {
    const { run, resolvers } = setup(true);
    const document = 'query Read { hello } mutation Write { remove }';

    const read = await run(document, 'Read');
    expect(read.data).toEqual({ hello: 'world' });

    const write = await run(document, 'Write');
    expect(write.errors?.map(error => error.extensions?.code)).toEqual([READ_ONLY_ROLE_CODE]);
    expect(resolvers.remove).not.toHaveBeenCalled();
  });

  it('leaves a query of a read-only member alone, without asking who it is', async () => {
    const { run, resolvers, isReadOnly } = setup(true);

    const result = await run('{ hello }');

    expect(result).toEqual({ data: { hello: 'world' } });
    expect(resolvers.hello).toHaveBeenCalledTimes(1);
    expect(isReadOnly).not.toHaveBeenCalled();
  });

  it('runs the mutation of any other member', async () => {
    const { run, resolvers } = setup(false);

    const result = await run('mutation { rename(name: "x") remove }');

    expect(result).toEqual({ data: { rename: true, remove: true } });
    expect(resolvers.rename).toHaveBeenCalledTimes(1);
    expect(resolvers.remove).toHaveBeenCalledTimes(1);
  });
});

describe('the server', () => {
  it('registers the plugin after the agent plugins and before the modules plugin', () => {
    // The order is what makes the rule work: before `useGraphQLModules`, or the caller's role is
    // not known yet; after the agent plugins, or a dry run opens its transaction first.
    const source = readFileSync(resolve(import.meta.dirname, '../../index.ts'), 'utf8');
    const agent = source.indexOf('...agentPlugins(');
    const readOnly = source.indexOf('useReadOnlyRoles()');
    const modules = source.indexOf('useGraphQLModules(application)');

    expect(agent).toBeGreaterThan(-1);
    expect(readOnly).toBeGreaterThan(agent);
    expect(modules).toBeGreaterThan(readOnly);
  });
});
