import {
  Kind,
  parse,
  print,
  type DocumentNode,
  type FieldNode,
  type OperationDefinitionNode,
} from 'graphql';
import { describe, expect, it } from 'vitest';
import { ToolInputError } from '../../errors/taxonomy.js';
import {
  combineEach,
  DEFAULT_SERVER_LIMITS,
  entriesPerRequest,
  printWithDirectives,
  readOperation,
  weighOperation,
  type OperationKind,
} from '../document.js';

/**
 * The documents an agent sends are read for which tool they came through, and rewritten for
 * `dryRun` / `atomic` and for `each`. The rewritten document is what the server runs, so these
 * tests parse what comes out and check it as GraphQL, not as text.
 */

/** A document as graphql-js prints it, so two documents compare whatever their whitespace. */
const canonical = (source: string) => print(parse(source));

const errorOf = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

describe('readOperation', () => {
  it('reads a named query: its kind, its name and its root fields', () => {
    const read = readOperation(
      'query Charges($id: UUID!) { charge(id: $id) { id } allTags { name } }',
      'query',
    );

    expect(read).toMatchObject({
      kind: 'query',
      name: 'Charges',
      rootFields: ['charge', 'allTags'],
    });
    expect(read.operation.kind).toBe(Kind.OPERATION_DEFINITION);
    expect(read.document.definitions).toContain(read.operation);
  });

  it('reads the shorthand { … } as a query without a name', () => {
    expect(readOperation('{ me { id } }', 'query')).toMatchObject({
      kind: 'query',
      name: null,
      rootFields: ['me'],
    });
  });

  it('reads a mutation for the mutation tool', () => {
    expect(
      readOperation('mutation Tag($id: UUID!) { updateCharge(chargeId: $id) { id } }', 'mutation'),
    ).toMatchObject({ kind: 'mutation', name: 'Tag', rootFields: ['updateCharge'] });
  });

  it('names root fields by the field, not the alias, following fragments in document order', () => {
    const read = readOperation(
      `query Q {
        first: charge(id: "1") { id }
        ...Rest
        ... on Query { second: charge(id: "2") { id } }
      }
      fragment Rest on Query { me { id } ...More }
      fragment More on Query { allTags { name } ...Rest }`,
      'query',
    );

    // `Rest` spreads `More`, which spreads `Rest` again: the cycle ends, it does not loop.
    expect(read.rootFields).toEqual(['charge', 'me', 'allTags', 'charge']);
  });

  it.each<[string, string, OperationKind, string]>([
    [
      'a mutation sent to the query tool',
      'mutation { deleteTag(id: "1") }',
      'query',
      'This is a mutation, and this tool runs queries only. Use accounter_mutate.',
    ],
    [
      'a query sent to the mutation tool',
      '{ me { id } }',
      'mutation',
      'This is a query, and this tool runs mutations only. Use accounter_query.',
    ],
    [
      'a subscription sent to the query tool',
      'subscription { chargeChanged { id } }',
      'query',
      'Subscriptions are not supported.',
    ],
    [
      'a subscription sent to the mutation tool',
      'subscription { chargeChanged { id } }',
      'mutation',
      'Subscriptions are not supported.',
    ],
    [
      'two operations',
      'query A { me { id } } query B { allTags { name } }',
      'query',
      'The document has 2 operations. Send one per call; to do several things at once, select several root fields in one operation.',
    ],
    [
      'a query next to a mutation',
      'query A { me { id } } mutation B { deleteTag(id: "1") }',
      'mutation',
      'The document has 2 operations. Send one per call; to do several things at once, select several root fields in one operation.',
    ],
    [
      'fragments without an operation',
      'fragment F on Charge { id }',
      'query',
      'The document has no operation. Send one query or mutation, with any fragments it uses.',
    ],
  ])('refuses %s', (_name, source, expected, message) => {
    const error = errorOf(() => readOperation(source, expected));

    expect(error).toBeInstanceOf(ToolInputError);
    expect(error.message).toBe(message);
  });

  it('refuses text that is not GraphQL, saying what is wrong and where', () => {
    const error = errorOf(() => readOperation('query {\n  me { id \n', 'query'));

    expect(error).toBeInstanceOf(ToolInputError);
    expect(error.message).toBe(
      'The operation is not valid GraphQL: Syntax Error: Expected Name, found <EOF>. (line 3, column 1)',
    );
  });

  it.each(['', '   ', 'charges', '{"query": "{ me { id } }"}'])(
    'refuses %j as not GraphQL',
    source => {
      const error = errorOf(() => readOperation(source, 'query'));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toMatch(
        /^The operation is not valid GraphQL: Syntax Error: .+ \(line 1, column \d+\)$/,
      );
    },
  );
});

describe('printWithDirectives', () => {
  const printed = (source: string, kind: OperationKind, directives: string[]) =>
    printWithDirectives(readOperation(source, kind), directives);

  it('prints the document as it is when there is nothing to add', () => {
    const source = 'query Q($id: UUID!) { charge(id: $id) { ...F } } fragment F on Charge { id }';

    expect(printed(source, 'query', [])).toBe(canonical(source));
  });

  it('adds the directives to the operation, in the order given', () => {
    expect(
      printed('mutation M($id: UUID!) { deleteCharge(chargeId: $id) }', 'mutation', [
        'dryRun',
        'atomic',
      ]),
    ).toBe(canonical('mutation M($id: UUID!) @dryRun @atomic { deleteCharge(chargeId: $id) }'));
  });

  it('adds them to an operation without a name', () => {
    expect(printed('mutation { deleteTag(id: "1") }', 'mutation', ['dryRun'])).toBe(
      canonical('mutation @dryRun { deleteTag(id: "1") }'),
    );
  });

  it('does not repeat a directive the operation already has, and keeps the ones it has', () => {
    expect(
      printed('mutation M @atomic @audit(reason: "x") { deleteTag(id: "1") }', 'mutation', [
        'dryRun',
        'atomic',
      ]),
    ).toBe(canonical('mutation M @atomic @audit(reason: "x") @dryRun { deleteTag(id: "1") }'));
  });

  it('adds a directive once when it is given twice', () => {
    expect(printed('mutation M { deleteTag(id: "1") }', 'mutation', ['atomic', 'atomic'])).toBe(
      canonical('mutation M @atomic { deleteTag(id: "1") }'),
    );
  });

  it('adds nothing to fragments or to fields', () => {
    expect(
      printed(
        'mutation M { updateTag(id: "1") @include(if: true) { ...F } } fragment F on Tag @x { name }',
        'mutation',
        ['atomic'],
      ),
    ).toBe(
      canonical(
        'mutation M @atomic { updateTag(id: "1") @include(if: true) { ...F } } fragment F on Tag @x { name }',
      ),
    );
  });

  it('leaves the document it was given unchanged', () => {
    const read = readOperation('mutation M { deleteTag(id: "1") }', 'mutation');
    const before = print(read.document);

    printWithDirectives(read, ['dryRun']);

    expect(print(read.document)).toBe(before);
  });
});

describe('combineEach', () => {
  const combine = (
    source: string,
    entries: Array<Record<string, unknown>>,
    shared: Record<string, unknown> = {},
    kind: OperationKind = 'mutation',
  ) => combineEach(readOperation(source, kind), entries, shared);

  /** What a server would see: the combined document, printed and parsed again. */
  const reparsed = (document: DocumentNode) => {
    const parsed = parse(print(document));
    const operation = parsed.definitions.find(
      (definition): definition is OperationDefinitionNode =>
        definition.kind === Kind.OPERATION_DEFINITION,
    )!;
    return {
      parsed,
      operation,
      variableDefinitions: (operation.variableDefinitions ?? []).map(definition =>
        print(definition),
      ),
      rootFields: (operation.selectionSet.selections as FieldNode[]).map(field => ({
        alias: field.alias?.value,
        name: field.name.value,
        arguments: (field.arguments ?? []).map(argument => print(argument)),
      })),
    };
  };

  const TAG_MUTATION = `mutation Tag($id: UUID!, $tag: String!, $owner: UUID) @atomic {
    updateCharge(chargeId: $id, fields: { tags: [$tag] }, ownerId: $owner) { ...Result }
    touched: touchCharge(id: $id)
  }
  fragment Result on Charge { id tags { name } }`;

  it('runs the root fields once per entry, under the aliases e<n>_<key>, numbered from 1', () => {
    const combined = combine(TAG_MUTATION, [{ id: 'c1' }, { id: 'c2' }], {
      tag: 'rent',
      owner: 'o1',
    });

    expect(reparsed(combined.document).rootFields).toEqual([
      {
        alias: 'e1_updateCharge',
        name: 'updateCharge',
        arguments: ['chargeId: $id_1', 'fields: { tags: [$tag] }', 'ownerId: $owner'],
      },
      { alias: 'e1_touched', name: 'touchCharge', arguments: ['id: $id_1'] },
      {
        alias: 'e2_updateCharge',
        name: 'updateCharge',
        arguments: ['chargeId: $id_2', 'fields: { tags: [$tag] }', 'ownerId: $owner'],
      },
      { alias: 'e2_touched', name: 'touchCharge', arguments: ['id: $id_2'] },
    ]);
  });

  it('declares <name>_<n> for each entry with the type of the original, after the shared ones', () => {
    const combined = combine(TAG_MUTATION, [{ id: 'c1' }, { id: 'c2' }], {
      tag: 'rent',
      owner: 'o1',
    });

    expect(reparsed(combined.document).variableDefinitions).toEqual([
      '$tag: String!',
      '$owner: UUID',
      '$id_1: UUID!',
      '$id_2: UUID!',
    ]);
    expect(combined.variables).toEqual({ tag: 'rent', owner: 'o1', id_1: 'c1', id_2: 'c2' });
  });

  it('gives the whole combined document: the name, the directives and each fragment once', () => {
    const combined = combine(TAG_MUTATION, [{ id: 'c1' }, { id: 'c2' }], { tag: 'rent' });

    expect(print(combined.document)).toBe(
      canonical(`mutation Tag($tag: String!, $owner: UUID, $id_1: UUID!, $id_2: UUID!) @atomic {
        e1_updateCharge: updateCharge(chargeId: $id_1, fields: { tags: [$tag] }, ownerId: $owner) { ...Result }
        e1_touched: touchCharge(id: $id_1)
        e2_updateCharge: updateCharge(chargeId: $id_2, fields: { tags: [$tag] }, ownerId: $owner) { ...Result }
        e2_touched: touchCharge(id: $id_2)
      }
      fragment Result on Charge { id tags { name } }`),
    );
  });

  it('maps each entry to the keys its fields come back under, and the key each had', () => {
    const combined = combine(TAG_MUTATION, [{ id: 'c1' }, { id: 'c2' }], { tag: 'rent' });

    expect(combined.keys).toEqual([
      [
        { key: 'e1_updateCharge', original: 'updateCharge' },
        { key: 'e1_touched', original: 'touched' },
      ],
      [
        { key: 'e2_updateCharge', original: 'updateCharge' },
        { key: 'e2_touched', original: 'touched' },
      ],
    ]);
  });

  it('renames a per-entry variable wherever the field uses it: nested arguments, lists, directives', () => {
    const combined = combine(
      `query Q($id: UUID!, $deep: Boolean!, $first: Int) {
        charge(id: $id) @include(if: $deep) {
          transactions(filter: { chargeIds: [$id], range: { first: $first } }) {
            id @skip(if: $deep)
          }
        }
      }`,
      [
        { id: 'c1', deep: true },
        { id: 'c2', deep: false },
      ],
      { first: 5 },
      'query',
    );

    expect(print(combined.document)).toBe(
      canonical(`query Q($first: Int, $id_1: UUID!, $deep_1: Boolean!, $id_2: UUID!, $deep_2: Boolean!) {
        e1_charge: charge(id: $id_1) @include(if: $deep_1) {
          transactions(filter: { chargeIds: [$id_1], range: { first: $first } }) {
            id @skip(if: $deep_1)
          }
        }
        e2_charge: charge(id: $id_2) @include(if: $deep_2) {
          transactions(filter: { chargeIds: [$id_2], range: { first: $first } }) {
            id @skip(if: $deep_2)
          }
        }
      }`),
    );
    expect(combined.variables).toEqual({
      first: 5,
      id_1: 'c1',
      deep_1: true,
      id_2: 'c2',
      deep_2: false,
    });
  });

  it('declares a variable for an entry that does not set it, and sends no value: the default applies', () => {
    const combined = combine(
      'mutation M($id: ID!, $note: String = "none") { annotate(id: $id, note: $note) }',
      [{ id: 1, note: 'first' }, { id: 2 }, { id: 3, note: null }],
    );

    expect(reparsed(combined.document).variableDefinitions).toEqual([
      '$id_1: ID!',
      '$note_1: String = "none"',
      '$id_2: ID!',
      '$note_2: String = "none"',
      '$id_3: ID!',
      '$note_3: String = "none"',
    ]);
    // An explicit null is a value and is sent; a key that is absent is not.
    expect(combined.variables).toEqual({
      id_1: 1,
      note_1: 'first',
      id_2: 2,
      id_3: 3,
      note_3: null,
    });
    expect(Object.keys(combined.variables)).not.toContain('note_2');
  });

  it('keeps a variable no entry sets shared, also inside a fragment', () => {
    const combined = combine(
      'mutation M($id: ID!, $first: Int) { charge(id: $id) { ...F } } fragment F on Charge { transactions(first: $first) { id } }',
      [{ id: 1 }, { id: 2 }],
      { first: 3 },
    );

    expect(print(combined.document)).toBe(
      canonical(`mutation M($first: Int, $id_1: ID!, $id_2: ID!) {
        e1_charge: charge(id: $id_1) { ...F }
        e2_charge: charge(id: $id_2) { ...F }
      }
      fragment F on Charge { transactions(first: $first) { id } }`),
    );
    expect(combined.variables).toEqual({ first: 3, id_1: 1, id_2: 2 });
  });

  it('keeps entry numbers and names apart past nine entries', () => {
    const combined = combine(
      'mutation M($id: ID!) { remove(id: $id) }',
      Array.from({ length: 12 }, (_, index) => ({ id: `c${index + 1}` })),
    );
    const { rootFields, variableDefinitions } = reparsed(combined.document);

    expect(rootFields.map(field => field.alias)).toEqual(
      Array.from({ length: 12 }, (_, index) => `e${index + 1}_remove`),
    );
    expect(new Set(variableDefinitions).size).toBe(12);
    expect(combined.variables).toMatchObject({ id_1: 'c1', id_10: 'c10', id_12: 'c12' });
    expect(combined.keys[11]).toEqual([{ key: 'e12_remove', original: 'remove' }]);
  });

  it('leaves the operation it was given unchanged, so the next batch starts from the original', () => {
    const read = readOperation(TAG_MUTATION, 'mutation');
    const before = print(read.document);

    combineEach(read, [{ id: 'c1' }], { tag: 'rent' });
    const second = combineEach(read, [{ id: 'c9' }], { tag: 'rent' });

    expect(print(read.document)).toBe(before);
    expect(second.variables).toEqual({ tag: 'rent', id_1: 'c9' });
  });

  describe('refuses', () => {
    it.each<[string, string, Array<Record<string, unknown>>, Record<string, unknown>, string]>([
      [
        'a variable the operation does not declare',
        'mutation M($id: ID!) { remove(id: $id) }',
        [{ id: 1 }, { id: 2, note: 'x' }],
        {},
        '"each" sets "note", which the operation does not declare as a variable ($note).',
      ],
      [
        'a variable set in both places',
        'mutation M($id: ID!, $tag: String) { tag(id: $id, tag: $tag) }',
        [{ id: 1, tag: 'a' }],
        { tag: 'b' },
        '"tag" is set both in "variables" and in "each". Set a variable in one place.',
      ],
      [
        'a fragment spread at the root',
        'mutation M($id: ID!) { ...Root } fragment Root on Mutation { remove(id: $id) }',
        [{ id: 1 }],
        {},
        'With "each", the operation must select fields directly at its root (no fragment there).',
      ],
      [
        'an inline fragment at the root',
        'mutation M($id: ID!) { ... on Mutation { remove(id: $id) } }',
        [{ id: 1 }],
        {},
        'With "each", the operation must select fields directly at its root (no fragment there).',
      ],
      [
        'a fragment that uses a per-entry variable',
        'mutation M($id: ID!, $first: Int) { charge(id: $id) { ...F } } fragment F on Charge { transactions(first: $first) { id } }',
        [{ id: 1, first: 2 }],
        {},
        'With "each", fragment F cannot use $first, because "each" sets it per entry. Use the variable in the operation itself.',
      ],
    ])('%s', (_name, source, entries, shared, message) => {
      const error = errorOf(() => combine(source, entries, shared));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(message);
    });

    it('does not take a variable named like an Object method for one that is set twice', () => {
      const combined = combine('mutation M($toString: ID!) { remove(id: $toString) }', [
        { toString: 'c1' },
      ]);

      expect(combined.variables).toEqual({ toString_1: 'c1' });
    });

    it.todo(
      'an operation that already declares $id_1 while "each" sets "id" (today: two $id_1, the shared value lost)',
    );
  });
});

describe('weighOperation', () => {
  const weigh = (source: string, kind: OperationKind = 'query') =>
    weighOperation(readOperation(source, kind));

  it('counts root fields, aliases anywhere and every field selection', () => {
    expect(weigh('{ me { id name } tags: allTags { name short: shortName } }')).toEqual({
      rootFields: 2,
      aliases: 2,
      fields: 6,
    });
  });

  it('follows fragments, counting one each time it is spread', () => {
    expect(
      weigh(`{
        a { ...F }
        b { ...F ... on B { z: y } }
      }
      fragment F on A { c d: e { ...G } }
      fragment G on E { f }`),
    ).toEqual({ rootFields: 2, aliases: 3, fields: 9 });
  });

  it('leaves __typename out of the fields and the aliases', () => {
    expect(weigh('{ me { __typename id kind: __typename } }')).toMatchObject({
      aliases: 0,
      fields: 2,
    });
  });

  it('ends on fragments that spread each other, and on a spread of a fragment that is not there', () => {
    expect(
      weigh('{ a { ...F } } fragment F on A { b { ...G } } fragment G on B { c { ...F } }'),
    ).toEqual({ rootFields: 1, aliases: 0, fields: 3 });
    expect(weigh('{ a { ...Missing } }')).toEqual({ rootFields: 1, aliases: 0, fields: 1 });
  });
});

describe('entriesPerRequest', () => {
  it('has the limits of a server that sets none', () => {
    expect(DEFAULT_SERVER_LIMITS).toEqual({ rootFields: 20, aliases: 30, fields: 1500 });
  });

  it.each<[string, { rootFields: number; aliases: number; fields: number }, number]>([
    ['one root field: the root field limit', { rootFields: 1, aliases: 0, fields: 5 }, 20],
    ['two root fields: half of it', { rootFields: 2, aliases: 0, fields: 10 }, 10],
    // Every root field gets an alias in the combined operation: 30 / (1 + 2).
    ['aliases inside the operation', { rootFields: 1, aliases: 2, fields: 5 }, 10],
    ['a large selection: the field limit', { rootFields: 1, aliases: 0, fields: 400 }, 3],
    [
      'an operation over a limit on its own: still one',
      { rootFields: 1, aliases: 0, fields: 4000 },
      1,
    ],
    ['more root fields than the limit: still one', { rootFields: 21, aliases: 0, fields: 21 }, 1],
    ['an empty weight', { rootFields: 0, aliases: 0, fields: 0 }, 20],
  ])('%s', (_name, weight, expected) => {
    expect(entriesPerRequest(weight)).toBe(expected);
  });

  it('goes by the limits it is given', () => {
    const weight = { rootFields: 2, aliases: 1, fields: 10 };

    expect(entriesPerRequest(weight, { rootFields: 100, aliases: 100, fields: 1000 })).toBe(33);
    expect(entriesPerRequest(weight, { rootFields: 100, aliases: 9, fields: 1000 })).toBe(3);
    expect(entriesPerRequest(weight, { rootFields: 100, aliases: 100, fields: 45 })).toBe(4);
  });

  it.each([
    'mutation M($id: ID!) { remove(id: $id) }',
    'mutation M($id: ID!) { updateCharge(id: $id) { id tags { name } } touched: touch(id: $id) }',
    'mutation M($id: ID!) { a: update(id: $id) { ...F } } fragment F on Charge { id amount { raw currency } short: name }',
    `query Q($id: ID!) { charge(id: $id) { ${Array.from({ length: 120 }, (_, index) => `f${index}`).join(' ')} } }`,
  ])('sizes a batch so that the combined operation stays within the limits: %s', source => {
    const kind: OperationKind = source.startsWith('query') ? 'query' : 'mutation';
    const read = readOperation(source, kind);
    const perRequest = entriesPerRequest(weighOperation(read));
    const combinedWeight = (entries: number) => {
      const combined = combineEach(
        read,
        Array.from({ length: entries }, (_, index) => ({ id: `c${index}` })),
        {},
      );
      return weighOperation(readOperation(print(combined.document), kind));
    };

    const full = combinedWeight(perRequest);
    expect(full.rootFields).toBeLessThanOrEqual(DEFAULT_SERVER_LIMITS.rootFields);
    expect(full.aliases).toBeLessThanOrEqual(DEFAULT_SERVER_LIMITS.aliases);
    expect(full.fields).toBeLessThanOrEqual(DEFAULT_SERVER_LIMITS.fields);

    // And it is not sized needlessly small: twice as many entries would be over a limit.
    const doubled = combinedWeight(perRequest * 2);
    expect(
      doubled.rootFields > DEFAULT_SERVER_LIMITS.rootFields ||
        doubled.aliases > DEFAULT_SERVER_LIMITS.aliases ||
        doubled.fields > DEFAULT_SERVER_LIMITS.fields,
    ).toBe(true);
  });
});
