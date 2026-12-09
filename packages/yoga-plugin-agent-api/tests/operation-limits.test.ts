import {
  buildSchema,
  getIntrospectionQuery,
  parse,
  specifiedRules,
  validate,
  type GraphQLError,
} from 'graphql';
import { createSchema, createYoga } from 'graphql-yoga';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_OPERATION_LIMITS,
  measureOperation,
  OPERATION_TOO_COMPLEX,
  operationLimitsRule,
  useOperationLimits,
  type OperationLimits,
} from '../src/operation-limits.js';

const measure = (source: string, operationName?: string) =>
  measureOperation(parse(source), operationName);

describe('measureOperation', () => {
  it('measures a flat operation', () => {
    expect(measure('{ a b c }')).toEqual({ depth: 1, aliases: 0, rootFields: 3, fields: 3 });
  });

  it('takes the deepest branch as the depth', () => {
    expect(measure('{ a { b { c } } d { e } }')).toEqual({
      depth: 3,
      aliases: 0,
      rootFields: 2,
      fields: 5,
    });
  });

  it('follows named and inline fragments, which add no level of their own', () => {
    const measurement = measure(`
      query {
        node {
          ... on Node {
            ...Children
          }
        }
      }
      fragment Children on Node {
        children {
          ...Leaf
        }
      }
      fragment Leaf on Node {
        id
        child {
          name
        }
      }
    `);

    // node > children > child > name
    expect(measurement).toEqual({ depth: 4, aliases: 0, rootFields: 1, fields: 5 });
  });

  it('counts aliased fields wherever they are', () => {
    const measurement = measure(`
      {
        first: node { id }
        second: node { label: name ...Aliased }
        node { id }
      }
      fragment Aliased on Node { other: id }
    `);

    expect(measurement.aliases).toBe(4);
  });

  it('counts the root fields a fragment on the root type brings', () => {
    const measurement = measure(`
      query {
        a
        ...Roots
        ... on Query { d }
      }
      fragment Roots on Query { b c { id } }
    `);

    expect(measurement.rootFields).toBe(4);
    expect(measurement.fields).toBe(5);
  });

  it('counts a fragment once for each time it is spread', () => {
    const measurement = measure(`
      {
        one: node { ...Fields }
        two: node { ...Fields }
      }
      fragment Fields on Node { id alias: name child { id } }
    `);

    // Two root fields, and the fragment's four fields twice.
    expect(measurement).toEqual({ depth: 3, aliases: 4, rootFields: 2, fields: 10 });
  });

  it('counts two selections of the same field as two', () => {
    expect(measure('{ node { id } node { name } }')).toEqual({
      depth: 2,
      aliases: 0,
      rootFields: 2,
      fields: 4,
    });
  });

  it('does not evaluate @skip and @include', () => {
    expect(measure('{ a @skip(if: true) b @include(if: false) { c } }').fields).toBe(3);
  });

  it('stops at a fragment that spreads itself', () => {
    const measurement = measure(`
      { node { ...Loop } }
      fragment Loop on Node { id child { ...Loop } }
    `);

    // node > child, then Loop again: not followed.
    expect(measurement).toEqual({ depth: 2, aliases: 0, rootFields: 1, fields: 3 });
  });

  it('stops at fragments that spread each other', () => {
    const measurement = measure(`
      { node { ...Ping } }
      fragment Ping on Node { id child { ...Pong } }
      fragment Pong on Node { name child { ...Ping } }
    `);

    // node > child (Ping) > child (Pong), then Ping again: not followed.
    expect(measurement).toEqual({ depth: 3, aliases: 0, rootFields: 1, fields: 5 });
  });

  it('counts nothing for a spread of an unknown fragment', () => {
    expect(measure('{ node { id ...Missing } }')).toEqual({
      depth: 2,
      aliases: 0,
      rootFields: 1,
      fields: 2,
    });
  });

  it('measures fragments that multiply each other without expanding them', () => {
    // Each fragment spreads the next one twice: 2^79 selections of `id`, from 80 short lines.
    const fragments = Array.from({ length: 80 }, (_, index) =>
      index === 79
        ? `fragment F79 on Node { id }`
        : `fragment F${index} on Node { ...F${index + 1} ...F${index + 1} }`,
    );
    const startedAt = performance.now();

    const measurement = measure(`{ node { ...F0 } } ${fragments.join(' ')}`);

    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(measurement.depth).toBe(2);
    // Past what a double counts exactly, the number stays one JSON can carry.
    expect(measurement.fields).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('measures a chain of fragments far longer than the call stack is deep', () => {
    const length = 20_000;
    const chain = Array.from(
      { length },
      (_, index) => `fragment F${index} on Node { ...F${index + 1} }`,
    );

    const measurement = measure(
      `{ node { ...F0 } } ${chain.join(' ')} fragment F${length} on Node { id }`,
    );

    expect(measurement).toEqual({ depth: 2, aliases: 0, rootFields: 1, fields: 2 });
  });

  describe('introspection', () => {
    it('leaves __typename out of every number', () => {
      expect(measure('{ __typename a { __typename kind: __typename b } }')).toEqual({
        depth: 2,
        aliases: 0,
        rootFields: 1,
        fields: 2,
      });
    });

    it('counts __schema and __type as one field each, and nothing under them', () => {
      const measurement = measure(`
        {
          __schema { types { name fields { name type { name ofType { name } } } } }
          queryType: __type(name: "Query") { fields { name } }
          a
        }
      `);

      expect(measurement).toEqual({ depth: 1, aliases: 1, rootFields: 3, fields: 3 });
    });

    it('measures the introspection query GraphiQL and codegen send as one root field', () => {
      expect(measure(getIntrospectionQuery())).toEqual({
        depth: 1,
        aliases: 0,
        rootFields: 1,
        fields: 1,
      });
    });

    it('counts every repeat of __schema, so an operation cannot serialise the schema at will', () => {
      const repeats = Array.from(
        { length: 40 },
        (_, index) => `s${index}: __schema { types { name } }`,
      );

      expect(measure(`{ ${repeats.join(' ')} }`)).toEqual({
        depth: 1,
        aliases: 40,
        rootFields: 40,
        fields: 40,
      });
    });
  });

  describe('choosing the operation', () => {
    const document = 'query Small { a } query Large { a { b { c } } }';

    it('measures the named operation of a document with several', () => {
      expect(measure(document, 'Small').depth).toBe(1);
      expect(measure(document, 'Large').depth).toBe(3);
    });

    it('throws when the document has several operations and none is named', () => {
      expect(() => measure(document)).toThrow(/several and no operation name/);
    });

    it('throws when no operation has the name', () => {
      expect(() => measure(document, 'Other')).toThrow('no operation named "Other"');
    });
  });
});

const schema = buildSchema(/* GraphQL */ `
  type Query {
    a: String
    b: String
    c: String
    node: Node
  }

  type Node {
    id: ID
    name: String
    child: Node
    children: [Node]
  }
`);

const NO_LIMITS: OperationLimits = { depth: 0, aliases: 0, rootFields: 0, fields: 0 };

/** Validates with the limits rule alone, so the errors are only its own. */
const violations = (limits: Partial<OperationLimits>, source: string): readonly GraphQLError[] =>
  validate(schema, parse(source), [operationLimitsRule({ ...NO_LIMITS, ...limits })]);

describe('operationLimitsRule', () => {
  it('accepts an operation exactly at every limit', () => {
    const limits = { depth: 3, aliases: 1, rootFields: 2, fields: 4 };

    expect(violations(limits, '{ first: node { child { id } } a }')).toEqual([]);
  });

  it.each([
    {
      limit: { depth: 2 },
      source: '{ node { child { id } } }',
      message:
        'Operation is 3 levels deep; the limit is 2. Select fewer nested levels, or fetch the ' +
        'nested objects in a separate operation.',
      detail: { name: 'depth', max: 2, actual: 3 },
    },
    {
      limit: { aliases: 1 },
      source: '{ first: a second: b }',
      message:
        'Operation uses 2 aliases; the limit is 1. Use fewer aliases or split it into several ' +
        'operations.',
      detail: { name: 'aliases', max: 1, actual: 2 },
    },
    {
      limit: { rootFields: 2 },
      source: '{ a b c }',
      message:
        'Operation selects 3 root fields; the limit is 2. Select fewer root fields or split it ' +
        'into several operations.',
      detail: { name: 'rootFields', max: 2, actual: 3 },
    },
    {
      limit: { fields: 3 },
      source: '{ a node { id name } }',
      message:
        'Operation selects 4 fields; the limit is 3. Ask for fewer fields or split it into ' +
        'several operations.',
      detail: { name: 'fields', max: 3, actual: 4 },
    },
  ])('reports an operation over the $detail.name limit', ({ limit, source, message, detail }) => {
    const errors = violations(limit, source);

    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe(message);
    expect(errors[0].extensions).toEqual({ code: OPERATION_TOO_COMPLEX, limit: detail });
    // Points at the operation, not at one of its fields.
    expect(errors[0].locations).toEqual([{ line: 1, column: 1 }]);
  });

  it('writes large numbers the way people read them', () => {
    const fields = Array.from({ length: 1200 }, (_, index) => `f${index}: a`).join(' ');

    const [error] = violations({ fields: 1000 }, `{ ${fields} }`);

    expect(error.message).toContain('selects 1,200 fields; the limit is 1,000.');
  });

  it('reports one error per limit exceeded, however many fields are over it', () => {
    const errors = violations(
      { depth: 1, aliases: 1, rootFields: 1, fields: 1 },
      '{ first: node { id name } second: node { id name } third: node { id name } }',
    );

    expect(errors.map(error => error.extensions['limit'])).toEqual([
      { name: 'depth', max: 1, actual: 2 },
      { name: 'aliases', max: 1, actual: 3 },
      { name: 'rootFields', max: 1, actual: 3 },
      { name: 'fields', max: 1, actual: 9 },
    ]);
  });

  it('does not enforce a limit set to 0', () => {
    const source = '{ first: node { child { child { id } } } second: a b c }';

    expect(violations({ depth: 2 }, source).map(error => error.extensions['limit'])).toEqual([
      { name: 'depth', max: 2, actual: 4 },
    ]);
    expect(violations({}, source)).toEqual([]);
  });

  it('checks every operation of the document and names the one over a limit', () => {
    const errors = violations(
      { depth: 2 },
      `
        query Small { node { id } }
        query Large { node { ...Deep } }
        fragment Deep on Node { child { id } }
      `,
    );

    expect(errors.map(error => error.message)).toEqual([
      expect.stringContaining('Operation "Large" is 3 levels deep; the limit is 2.'),
    ]);
  });

  it('lets the introspection query through the tightest limits', () => {
    expect(
      violations({ depth: 1, aliases: 1, rootFields: 1, fields: 1 }, getIntrospectionQuery()),
    ).toEqual([]);
  });

  it('holds repeated introspection to the root field and alias limits', () => {
    const repeats = Array.from(
      { length: 5 },
      (_, index) => `s${index}: __schema { types { name } }`,
    );

    const messages = violations(
      { depth: 0, aliases: 3, rootFields: 4, fields: 0 },
      `{ ${repeats.join(' ')} }`,
    ).map(error => error.message);

    expect(messages).toHaveLength(2);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('uses 5 aliases; the limit is 3.'),
        expect.stringContaining('selects 5 root fields; the limit is 4.'),
      ]),
    );
  });

  it('ends on a fragment cycle, leaving it for the rule that reports cycles', () => {
    const errors = validate(
      schema,
      parse('{ node { ...Loop } } fragment Loop on Node { child { ...Loop } }'),
      [...specifiedRules, operationLimitsRule(DEFAULT_OPERATION_LIMITS)],
    );

    expect(errors.map(error => error.message)).toEqual([
      'Cannot spread fragment "Loop" within itself.',
    ]);
  });
});

describe('useOperationLimits', () => {
  function server(limits: Partial<OperationLimits>) {
    const resolved = vi.fn(() => ({ id: '1', name: 'one', child: { id: '2' } }));
    const yoga = createYoga({
      schema: createSchema({
        typeDefs: /* GraphQL */ `
          type Query {
            node: Node
          }

          type Node {
            id: ID
            name: String
            child: Node
          }
        `,
        resolvers: { Query: { node: resolved } },
      }),
      logging: false,
      plugins: [useOperationLimits({ ...NO_LIMITS, ...limits })],
    });
    const post = async (query: string, accept = 'application/json') => {
      const response = await yoga.fetch('http://localhost/graphql', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept },
        body: JSON.stringify({ query }),
      });
      return { status: response.status, body: await response.json() };
    };
    return { post, resolved };
  }

  it('executes an operation within the limits', async () => {
    const { post, resolved } = server({ depth: 2 });

    const { status, body } = await post('{ node { id name } }');

    expect(status).toBe(200);
    expect(body).toEqual({ data: { node: { id: '1', name: 'one' } } });
    expect(resolved).toHaveBeenCalledTimes(1);
  });

  it('rejects an operation over a limit before it executes, with HTTP 200', async () => {
    const { post, resolved } = server({ depth: 2 });

    const { status, body } = await post('query Deep { node { child { id } } }');

    expect(status).toBe(200);
    expect(body).toEqual({
      errors: [
        {
          message:
            'Operation "Deep" is 3 levels deep; the limit is 2. Select fewer nested levels, or ' +
            'fetch the nested objects in a separate operation.',
          locations: [{ line: 1, column: 1 }],
          extensions: {
            code: OPERATION_TOO_COMPLEX,
            limit: { name: 'depth', max: 2, actual: 3 },
          },
        },
      ],
    });
    expect(resolved).not.toHaveBeenCalled();
  });

  it('rejects it again when Yoga answers from its validation cache', async () => {
    const { post, resolved } = server({ fields: 2 });
    const query = '{ node { id name } }';

    const first = await post(query);
    const second = await post(query);

    expect(first.body.errors[0].extensions.code).toBe(OPERATION_TOO_COMPLEX);
    expect(second.body).toEqual(first.body);
    expect(resolved).not.toHaveBeenCalled();
  });

  it('answers 400 to a client that asked for the GraphQL-over-HTTP media type', async () => {
    const { post } = server({ depth: 2 });

    const { status, body } = await post(
      '{ node { child { id } } }',
      'application/graphql-response+json',
    );

    expect(status).toBe(400);
    expect(body.errors[0].extensions.code).toBe(OPERATION_TOO_COMPLEX);
  });

  it('adds to the standard validation rules, not in place of them', async () => {
    const { post, resolved } = server({ depth: 2 });

    const { body } = await post('{ node { nope } }');

    expect(body.errors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Cannot query field "nope" on type "Node".'),
        extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
      }),
    ]);
    expect(resolved).not.toHaveBeenCalled();
  });

  it('lets the introspection query through whatever the limits', async () => {
    const { post } = server({ depth: 1, aliases: 1, rootFields: 1, fields: 1 });

    const { body } = await post(getIntrospectionQuery());

    expect(body.errors).toBeUndefined();
    expect(body.data.__schema.queryType.name).toBe('Query');
  });

  it('enforces nothing when every limit is 0', async () => {
    const { post, resolved } = server({});

    const { body } = await post('{ a: node { child { child { child { id } } } } b: node { id } }');

    expect(body.errors).toBeUndefined();
    expect(resolved).toHaveBeenCalledTimes(2);
  });
});
