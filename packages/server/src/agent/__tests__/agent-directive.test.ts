import { buildSchema, GraphQLObjectType, GraphQLSchema, GraphQLString } from 'graphql';
import { describe, expect, it } from 'vitest';
import {
  AGENT_CLIENT_HEADER,
  agentDirectiveOf,
  agentDirectiveOfMutation,
} from '../agent-directive.js';
import {
  AGENT_MUTATIONS,
  buildFixtureSchema,
  HIDDEN_MUTATIONS,
} from '../schema-search/__tests__/fixture-schema.js';

const DIRECTIVE = /* GraphQL */ `
  directive @agent(destructive: Boolean! = false, external: Boolean! = false) on FIELD_DEFINITION
  directive @other on FIELD_DEFINITION
`;

const schemaOf = (mutationFields: string, rest = '') =>
  buildSchema(/* GraphQL */ `
    ${DIRECTIVE}
    type Query {
      ping: String
    }
    type Mutation {
      ${mutationFields}
    }
    ${rest}
  `);

describe('AGENT_CLIENT_HEADER', () => {
  it('is the lower-case header name, as Headers.get reports it', () => {
    expect(AGENT_CLIENT_HEADER).toBe('x-agent-client');
    const request = new Request('http://test/graphql', { headers: { 'X-Agent-Client': 'mcp' } });
    expect(request.headers.get(AGENT_CLIENT_HEADER)).toBe('mcp');
  });
});

describe('agentDirectiveOf', () => {
  const fieldOf = (schema: GraphQLSchema, name: string) =>
    schema.getMutationType()!.getFields()[name]!;

  it('is null for a field without @agent', () => {
    const schema = schemaOf('plain: Boolean');
    expect(agentDirectiveOf(fieldOf(schema, 'plain'))).toBeNull();
  });

  it('is null for a field that carries only other directives', () => {
    const schema = schemaOf('plain: Boolean @other @deprecated(reason: "old")');
    expect(agentDirectiveOf(fieldOf(schema, 'plain'))).toBeNull();
  });

  it('reads a bare @agent as neither destructive nor external', () => {
    const schema = schemaOf('safe: Boolean @agent');
    expect(agentDirectiveOf(fieldOf(schema, 'safe'))).toEqual({
      destructive: false,
      external: false,
    });
  });

  it.each([
    ['@agent(destructive: true)', { destructive: true, external: false }],
    ['@agent(external: true)', { destructive: false, external: true }],
    ['@agent(destructive: true, external: true)', { destructive: true, external: true }],
    ['@agent(external: true, destructive: true)', { destructive: true, external: true }],
    ['@agent(destructive: false)', { destructive: false, external: false }],
    ['@agent(destructive: false, external: false)', { destructive: false, external: false }],
    ['@agent(destructive: true, external: false)', { destructive: true, external: false }],
  ])('reads %s', (directive, expected) => {
    const schema = schemaOf(`field: Boolean ${directive}`);
    expect(agentDirectiveOf(fieldOf(schema, 'field'))).toEqual(expected);
  });

  it('always answers with booleans', () => {
    const schema = schemaOf('field: Boolean @agent(external: true)');
    const directive = agentDirectiveOf(fieldOf(schema, 'field'))!;
    expect(directive.destructive).toBe(false);
    expect(directive.external).toBe(true);
  });

  it('finds @agent among other directives, wherever it stands', () => {
    const schema = schemaOf(`
      first: Boolean @agent(destructive: true) @other
      last: Boolean @other @deprecated(reason: "old") @agent(external: true)
    `);
    expect(agentDirectiveOf(fieldOf(schema, 'first'))).toEqual({
      destructive: true,
      external: false,
    });
    expect(agentDirectiveOf(fieldOf(schema, 'last'))).toEqual({
      destructive: false,
      external: true,
    });
  });

  it('reads the directive off any field, not only a mutation', () => {
    const schema = buildSchema(/* GraphQL */ `
      ${DIRECTIVE}
      type Query {
        marked: String @agent(destructive: true)
        plain: String
      }
    `);
    const fields = schema.getQueryType()!.getFields();
    expect(agentDirectiveOf(fields['marked']!)).toEqual({ destructive: true, external: false });
    expect(agentDirectiveOf(fields['plain']!)).toBeNull();
  });

  it('is null for a field built in code, which has no definition to read', () => {
    const schema = new GraphQLSchema({
      query: new GraphQLObjectType({ name: 'Query', fields: { ping: { type: GraphQLString } } }),
      mutation: new GraphQLObjectType({
        name: 'Mutation',
        fields: { coded: { type: GraphQLString } },
      }),
    });
    expect(agentDirectiveOf(fieldOf(schema, 'coded'))).toBeNull();
    expect(agentDirectiveOfMutation(schema, 'coded')).toBeNull();
  });

  it('does not treat a non-boolean argument as set', () => {
    // Not valid SDL for `Boolean!`, but a schema built with `assumeValid` gets this far.
    const schema = buildSchema(
      /* GraphQL */ `
        ${DIRECTIVE}
        type Query {
          ping: String
        }
        type Mutation {
          odd: Boolean @agent(destructive: "true", external: 1)
          nulled: Boolean @agent(destructive: null)
        }
      `,
      { assumeValid: true },
    );
    expect(agentDirectiveOf(fieldOf(schema, 'odd'))).toEqual({
      destructive: false,
      external: false,
    });
    expect(agentDirectiveOf(fieldOf(schema, 'nulled'))).toEqual({
      destructive: false,
      external: false,
    });
  });
});

describe('agentDirectiveOfMutation', () => {
  it('reads every mutation of the fixture schema', () => {
    const schema = buildFixtureSchema();
    expect(agentDirectiveOfMutation(schema, 'updateCharge')).toEqual({
      destructive: false,
      external: false,
    });
    expect(agentDirectiveOfMutation(schema, 'updateChargeTags')).toEqual({
      destructive: false,
      external: false,
    });
    expect(agentDirectiveOfMutation(schema, 'deleteCharge')).toEqual({
      destructive: true,
      external: false,
    });
    expect(agentDirectiveOfMutation(schema, 'uploadDocument')).toEqual({
      destructive: false,
      external: true,
    });
    for (const name of AGENT_MUTATIONS) {
      expect(agentDirectiveOfMutation(schema, name), name).not.toBeNull();
    }
    for (const name of HIDDEN_MUTATIONS) {
      expect(agentDirectiveOfMutation(schema, name), name).toBeNull();
    }
  });

  it('is null for a field the Mutation type does not have', () => {
    const schema = buildFixtureSchema();
    expect(agentDirectiveOfMutation(schema, 'nope')).toBeNull();
    expect(agentDirectiveOfMutation(schema, '')).toBeNull();
    expect(agentDirectiveOfMutation(schema, '__typename')).toBeNull();
  });

  it('is null for names an object inherits, which are not fields', () => {
    const schema = buildFixtureSchema();
    for (const name of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
      expect(agentDirectiveOfMutation(schema, name), name).toBeNull();
    }
  });

  it('does not look at query fields of the same name', () => {
    const schema = buildSchema(/* GraphQL */ `
      ${DIRECTIVE}
      type Query {
        charge: String @agent
      }
      type Mutation {
        charge: String
      }
    `);
    expect(agentDirectiveOfMutation(schema, 'charge')).toBeNull();
  });

  it('is null in a schema without mutations', () => {
    const schema = buildSchema(/* GraphQL */ `
      ${DIRECTIVE}
      type Query {
        ping: String @agent
      }
    `);
    expect(agentDirectiveOfMutation(schema, 'ping')).toBeNull();
  });

  it('follows a mutation root type under another name', () => {
    const schema = buildSchema(/* GraphQL */ `
      ${DIRECTIVE}
      schema {
        query: RootQuery
        mutation: RootMutation
      }
      type RootQuery {
        ping: String
      }
      type RootMutation {
        act: Boolean @agent(destructive: true)
        plain: Boolean
      }
    `);
    expect(agentDirectiveOfMutation(schema, 'act')).toEqual({ destructive: true, external: false });
    expect(agentDirectiveOfMutation(schema, 'plain')).toBeNull();
  });

  it('reads a mutation added by a type extension, as graphql-modules merges them', () => {
    const schema = schemaOf(
      'base: Boolean @agent',
      /* GraphQL */ `
        extend type Mutation {
          extended: Boolean @agent(destructive: true)
          extendedPlain: Boolean
        }
      `,
    );
    expect(agentDirectiveOfMutation(schema, 'base')).toEqual({
      destructive: false,
      external: false,
    });
    expect(agentDirectiveOfMutation(schema, 'extended')).toEqual({
      destructive: true,
      external: false,
    });
    expect(agentDirectiveOfMutation(schema, 'extendedPlain')).toBeNull();
  });
});
