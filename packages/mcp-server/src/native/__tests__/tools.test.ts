import { describe, expect, it } from 'vitest';
import {
  distinguishingParts,
  sharedParts,
  feedbackTool,
  mutateTool,
  nativeToolRegistry,
  queryTool,
  RESULT_BUDGET,
  searchTool,
} from '../tools.js';
import type { CatalogOperation } from '../upstream.js';
import {
  call,
  fakeServer,
  GUILD,
  HANG,
  HOLDINGS,
  oneBusiness,
  twoBusinesses,
} from './native-harness.js';

const TAGS_QUERY = /* GraphQL */ `
  query Tags {
    allTags {
      id
      name
    }
  }
`;

const ADD_TAG = /* GraphQL */ `
  mutation AddTag($name: String!) {
    addTag(name: $name)
  }
`;

const DELETE_TAG = /* GraphQL */ `
  mutation DeleteTag($id: UUID!) {
    deleteTag(id: $id)
  }
`;

const CATALOG: CatalogOperation[] = [
  {
    name: 'chargesMissingDocuments',
    kind: 'query',
    description: 'Charges of a period that have no invoice or receipt.',
    variables: '$fromDate: TimelessDate!, $toDate: TimelessDate!',
    rootFields: ['allCharges'],
    document: 'query chargesMissingDocuments { allCharges { nodes { id } } }',
  },
  {
    name: 'tagCharges',
    kind: 'mutation',
    description: 'Add a tag to a charge.',
    variables: '$chargeId: UUID!, $tagId: UUID!',
    rootFields: ['updateCharge'],
    document:
      'mutation tagCharges($chargeId: UUID!) { updateCharge(chargeId: $chargeId, fields: {}) { __typename } }',
  },
];

describe('the schema-native registry', () => {
  it('lists the tools in the order a model should meet them', () => {
    expect(nativeToolRegistry.list().map(tool => tool.name)).toEqual([
      'accounter_search',
      'accounter_query',
      'accounter_mutate',
      'accounter_feedback',
    ]);
  });

  it('marks only the mutate tool as changing the books', () => {
    expect(nativeToolRegistry.list().filter(tool => tool.policy.mutating)).toEqual([mutateTool]);
  });

  it('holds no list of roles: which role may run what is the server’s rule', () => {
    for (const tool of nativeToolRegistry.list()) {
      expect(tool.policy.requiredRoles).toBeUndefined();
    }
  });
});

describe('accounter_search', () => {
  it('asks the server and lays out operations, notes and schema', async () => {
    const server = fakeServer({
      search: () => ({
        sdl: 'type Tag {\n  id: UUID!\n  name: String!\n}',
        operations: [CATALOG[0]!],
        notes: [{ id: 'charges', title: 'What a charge is', body: 'A charge groups…' }],
        unknown: ['Query.nope'],
      }),
    });

    const { result, text } = await call(
      searchTool,
      { intents: ['  charges missing an invoice '], coordinates: ['Query.nope'], budget: 12_000 },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0]).toMatchObject({
      url: 'http://accounter.test/graphql/schema',
      method: 'POST',
      body: { q: ['charges missing an invoice'], coordinates: ['Query.nope'], budget: 12_000 },
    });
    expect(server.sent[0]!.headers['x-agent-client']).toBe('accounter-mcp/test');
    expect(server.sent[0]!.headers['authorization']).toBe('Bearer token-1');

    expect(text).toContain('# Ready-made operations');
    expect(text).toContain('## chargesMissingDocuments (query)');
    expect(text).toContain('variables: $fromDate: TimelessDate!, $toDate: TimelessDate!');
    expect(text).toContain('query chargesMissingDocuments {');
    expect(text).toContain('# Notes\n\n## What a charge is\nA charge groups…');
    expect(text).toContain('# Schema\ntype Tag {');
    expect(text).toContain('Not in the schema: Query.nope.');
    // The sections come in the order they are useful: what to run, what to know, what exists.
    expect(text.indexOf('# Ready-made operations')).toBeLessThan(text.indexOf('# Notes'));
    expect(text.indexOf('# Notes')).toBeLessThan(text.indexOf('# Schema'));
  });

  it.each<['inputs' | 'names', string]>([
    ['inputs', 'the schema above describes arguments and input fields only'],
    ['names', 'the schema above is names and types: a description is kept only for what matched'],
  ])('says so when the schema was tightened to fit: %s', async (detail, sentence) => {
    const server = fakeServer({
      search: () => ({ sdl: 'type Tag {\n  id: UUID!\n}', operations: [], notes: [], unknown: [], detail }),
    });

    const { text } = await call(searchTool, { intents: ['tags'] }, server);

    expect(text).toContain(sentence);
    expect(text).toContain('look it up with "coordinates", or raise "budget"');
    expect(text.indexOf('# Schema')).toBeLessThan(text.indexOf(sentence));
  });

  it('says nothing about fitting when the schema came in full', async () => {
    const server = fakeServer({
      search: () => ({ sdl: 'type Tag {\n  id: UUID!\n}', operations: [], notes: [], unknown: [] }),
    });

    expect((await call(searchTool, { intents: ['tags'] }, server)).text).not.toContain('To fit');
  });

  it('returns text only: the result is for a model to read', async () => {
    const { result } = await call(searchTool, { intents: ['tags'] }, fakeServer());

    expect(result.structuredContent).toBeUndefined();
    expect(Object.keys(result)).toEqual(['content']);
  });

  it('says what to try when nothing matched', async () => {
    const { result, text } = await call(searchTool, { intents: ['zzz'] }, fakeServer());

    expect(result.isError).toBeUndefined();
    expect(text).toContain('Nothing matched.');
    expect(text).toContain('accounter_feedback');
  });

  it('points at a long operation instead of printing every document', async () => {
    const long = (name: string): CatalogOperation => ({
      ...CATALOG[0]!,
      name,
      document: `query ${name} { ${'field '.repeat(900)} }`,
    });
    const server = fakeServer({ search: () => ({ operations: [long('first'), long('second')] }) });

    const { text } = await call(searchTool, { intents: ['anything'] }, server);

    expect(text).toContain('query first {');
    expect(text).not.toContain('query second {');
    expect(text).toContain('document: look it up with coordinates ["operation:second"]');
  });

  it('needs something to look for', async () => {
    const server = fakeServer();

    const { result, text } = await call(searchTool, { intents: ['  '] }, server);

    expect(result.isError).toBe(true);
    expect(text).toContain('"intents"');
    expect(server.sent).toHaveLength(0);
  });

  it('works for a user with no business: the schema is not tenant data', async () => {
    const server = fakeServer({ search: () => ({ sdl: 'type Tag' }) });

    const { result } = await call(searchTool, { intents: ['tags'] }, server, {
      ...oneBusiness(),
      memberships: [],
      defaultReadScope: { memberBusinessIds: [] },
    });

    expect(result.isError).toBeUndefined();
    expect(server.sent[0]!.headers['x-business-scope']).toBeUndefined();
  });

  it('names further operations in brief, after the ones shown in full', async () => {
    const server = fakeServer({
      search: () => ({
        operations: [CATALOG[0]!],
        related: [
          {
            name: 'updateTransactions',
            kind: 'mutation',
            variables: '$transactionIds: [UUID!]!, $fields: UpdateTransactionInput!',
            summary: 'Assign a counterparty to one or many transactions at once.',
          },
        ],
      }),
    });

    const { text } = await call(searchTool, { intents: ['set the counterparty'] }, server);

    expect(text).toContain('# Other operations that may fit');
    expect(text).toContain(
      '- updateTransactions($transactionIds: [UUID!]!, $fields: UpdateTransactionInput!) (mutation): Assign a counterparty to one or many transactions at once.',
    );
    expect(text.indexOf('# Other operations')).toBeGreaterThan(text.indexOf(`## ${CATALOG[0]!.name}`));
  });
});

describe('accounter_query', () => {
  it('runs the query as written and returns the result as compact text', async () => {
    const server = fakeServer({
      execute: () => ({
        data: {
          allTags: [
            { id: 't1', name: 'travel' },
            { id: 't2', name: 'software' },
          ],
        },
      }),
    });

    const { result, text } = await call(queryTool, { query: TAGS_QUERY }, server);

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toBeUndefined();
    expect(server.executed).toHaveLength(1);
    const [request] = server.executed;
    expect(request!.body.query).toContain('query Tags');
    expect(request!.body.query).not.toContain('@');
    expect(request!.headers).toMatchObject({
      'x-agent-client': 'accounter-mcp/test',
      authorization: 'Bearer token-1',
      'x-business-scope': GUILD,
      'x-correlation-id': 'corr-1',
    });
    expect(request!.headers['x-agent-confirm']).toBeUndefined();
    expect(text).toContain('travel');
    expect(text).toContain('software');
    // Column names are written once, not once per row.
    expect(text.match(/name/g)).toHaveLength(1);
    expect(text).not.toContain('Businesses covered');
  });

  it('passes variables through', async () => {
    const server = fakeServer();

    await call(
      queryTool,
      {
        query: 'query One($id: UUID!) { charge(chargeId: $id) { id } }',
        variables: { id: 'c1' },
      },
      server,
    );

    expect(server.executed[0]!.body.variables).toEqual({ id: 'c1' });
  });

  describe('for a user with several businesses', () => {
    it('asks which one, by name', async () => {
      const server = fakeServer();

      const { result, text } = await call(queryTool, { query: TAGS_QUERY }, server, twoBusinesses());

      expect(result.isError).toBe(true);
      expect(text).toContain('"The Guild"');
      expect(text).toContain('"Guild Holdings"');
      expect(text).toContain('"all"');
      expect(server.sent).toHaveLength(0);
    });

    it('says a refusal once, as text: no JSON copy of it', async () => {
      const { result, text } = await call(
        queryTool,
        { query: TAGS_QUERY },
        fakeServer(),
        twoBusinesses(),
      );

      expect(result.content).toHaveLength(1);
      expect(text.split('\n')).toEqual([
        expect.stringMatching(/^VALIDATION_ERROR: You act for 2 businesses/),
        '(ref corr-1)',
      ]);
      expect(text).not.toContain('{"code"');
    });

    it('lists the arguments it refused, one per line', async () => {
      const { text } = await call(queryTool, { query: TAGS_QUERY, offset: -1, nope: true }, fakeServer());

      expect(text).toMatch(/^VALIDATION_ERROR: /);
      expect(text).toMatch(/\n- offset: /);
      expect(text).not.toContain('"issues"');
      expect(text.trimEnd().endsWith('(ref corr-1)')).toBe(true);
    });

    it('scopes the request to the business named', async () => {
      const server = fakeServer();

      await call(queryTool, { query: TAGS_QUERY, business: 'guild holdings' }, server, twoBusinesses());

      expect(server.executed[0]!.headers['x-business-scope']).toBe(HOLDINGS);
    });

    it('reads across all of them when asked, and says so in the result', async () => {
      const server = fakeServer({ execute: () => ({ data: { allTags: [] } }) });

      const { text } = await call(
        queryTool,
        { query: TAGS_QUERY, business: 'all' },
        server,
        twoBusinesses(),
      );

      expect(server.executed[0]!.headers['x-business-scope']).toBe(`${GUILD},${HOLDINGS}`);
      expect(text.startsWith('Businesses covered: The Guild, Guild Holdings.')).toBe(true);
    });

    it('refuses a business the user does not act for', async () => {
      const server = fakeServer();

      const { result, text } = await call(
        queryTool,
        { query: TAGS_QUERY, business: 'Someone Else Ltd' },
        server,
        twoBusinesses(),
      );

      expect(result.isError).toBe(true);
      expect(text).toContain('is not a business you act for');
      expect(server.sent).toHaveLength(0);
    });
  });

  it('relays an error in the server’s words, with the definition it is about', async () => {
    const server = fakeServer({
      execute: () => ({
        status: 400,
        body: {
          errors: [
            {
              message: 'Cannot query field "colour" on type "Tag".',
              extensions: {
                code: 'GRAPHQL_VALIDATION_FAILED',
                hint: { coordinate: 'Tag', sdl: 'type Tag {\n  id: UUID!\n  name: String!\n}' },
              },
            },
          ],
        },
      }),
    });

    const { result, text } = await call(
      queryTool,
      { query: 'query { allTags { colour } }' },
      server,
    );

    expect(result.isError).toBe(true);
    expect(text).toContain('Cannot query field "colour" on type "Tag". [GRAPHQL_VALIDATION_FAILED]');
    expect(text).toContain('Definition of Tag:\ntype Tag {');
    // A validation error is not retried: the same query would fail the same way.
    expect(server.executed).toHaveLength(1);
  });

  it('keeps the data that did come back when part of the query failed', async () => {
    const server = fakeServer({
      execute: () => ({
        data: { allTags: [{ id: 't1', name: 'travel' }], adminContext: null },
        errors: [{ message: 'Not allowed', path: ['adminContext'], extensions: { code: 'FORBIDDEN' } }],
      }),
    });

    const { result, text } = await call(
      queryTool,
      { query: 'query { allTags { id name } adminContext { id } }' },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(text).toContain('Errors (the rest of the result follows):');
    expect(text).toContain('Not allowed (at adminContext) [FORBIDDEN]');
    expect(text).toContain('travel');
  });

  it('computes totals with "reduce" instead of returning the rows', async () => {
    const server = fakeServer({
      execute: () => ({
        data: {
          allCharges: {
            nodes: [
              { id: 'c1', type: 'Common', total: { raw: 100, currency: 'ILS' } },
              { id: 'c2', type: 'Common', total: { raw: 50, currency: 'ILS' } },
              { id: 'c3', type: 'Salary', total: { raw: 7, currency: 'USD' } },
            ],
          },
        },
      }),
    });

    const { text } = await call(
      queryTool,
      {
        query: 'query { allCharges { nodes { id type total { raw currency } } } }',
        reduce: { from: 'allCharges.nodes', groupBy: ['type'], sum: ['total.raw'] },
      },
      server,
    );

    expect(text).toContain('Common');
    expect(text).toContain('150');
    expect(text).toContain('Salary');
    expect(text).not.toContain('c1');
  });

  it('keeps what the query selected next to the reduced list', async () => {
    const server = fakeServer({
      execute: () => ({
        data: {
          allCharges: {
            totalCount: 3,
            pageInfo: { hasNextPage: false },
            nodes: [
              { id: 'c1', total: { raw: 100 } },
              { id: 'c2', total: { raw: 50 } },
              { id: 'c3', total: { raw: 7 } },
            ],
          },
          allTags: [{ name: 'rent' }, { name: 'office' }],
        },
      }),
    });

    const { text } = await call(
      queryTool,
      {
        query:
          'query { allCharges { totalCount pageInfo { hasNextPage } nodes { id total { raw } } } allTags { name } }',
        reduce: { from: 'allCharges.nodes', sum: ['total.raw'] },
      },
      server,
    );

    expect(text).toBe(
      [
        'allCharges.nodes: 3 rows; totalled into one row.',
        '',
        'allCharges.totalCount: 3',
        'allCharges.pageInfo.hasNextPage: false',
        'allTags (2 rows)',
        'name',
        'rent',
        'office',
        'allCharges.nodes (1 row)',
        'count|sum(total.raw)',
        '3|157',
      ].join('\n'),
    );
  });

  it('warns, before the totals, when the reduced list is one page of more', async () => {
    const server = fakeServer({
      execute: () => ({
        data: {
          allCharges: {
            totalCount: 40,
            pageInfo: { hasNextPage: true },
            nodes: [{ id: 'c1', total: { raw: 100 } }],
          },
        },
      }),
    });

    const { result, text } = await call(
      queryTool,
      {
        query:
          'query { allCharges(first: 1) { totalCount pageInfo { hasNextPage } nodes { id total { raw } } } }',
        reduce: { from: 'allCharges.nodes', sum: ['total.raw'] },
      },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(text.startsWith('INCOMPLETE: allCharges.nodes holds 1 of 40 rows, one page of more')).toBe(
      true,
    );
    expect(text.indexOf('INCOMPLETE')).toBeLessThan(text.indexOf('sum(total.raw)'));
  });

  it('cuts a list that does not fit and says how to get the rest', async () => {
    const rows = Array.from({ length: 3000 }, (_, index) => ({
      id: `charge-${String(index).padStart(5, '0')}`,
      description: 'a description that makes the row a little longer than an id',
    }));
    const server = fakeServer({ execute: () => ({ data: { allCharges: { nodes: rows } } }) });
    const query = 'query { allCharges { nodes { id description } } }';

    const first = await call(queryTool, { query }, server);

    expect(first.text.length).toBeLessThanOrEqual(RESULT_BUDGET);
    const shown = /Rows 1-(\d+) of 3000 of allCharges\.nodes are shown/.exec(first.text);
    expect(shown).not.toBeNull();
    const to = Number(shown![1]);
    expect(first.text).toContain(`repeat this call with "offset": ${to}`);
    expect(first.text).toContain('charge-00000');
    expect(first.text).not.toContain(`charge-${String(to).padStart(5, '0')}`);

    const second = await call(queryTool, { query, offset: to }, server);

    expect(second.text).toContain(`charge-${String(to).padStart(5, '0')}`);
    expect(second.text).not.toContain('charge-00000');
    expect(second.text).toMatch(new RegExp(`Rows ${to + 1}-\\d+ of 3000`));
  });

  it('says of the last rows that they are the last, not that more did not fit', async () => {
    const rows = Array.from({ length: 40 }, (_, index) => ({ id: `charge-${index}` }));
    const server = fakeServer({ execute: () => ({ data: { allCharges: { nodes: rows } } }) });

    const { text } = await call(
      queryTool,
      { query: 'query { allCharges { nodes { id } } }', offset: 30 },
      server,
    );

    expect(text).toContain('Rows 31-40 of 40 of allCharges.nodes are shown: these are the last.');
    expect(text).not.toContain('did not fit');
    expect(text).not.toContain('"offset"');
  });

  it('returns JSON when asked', async () => {
    const server = fakeServer({ execute: () => ({ data: { allTags: [{ id: 't1' }] } }) });

    const { text } = await call(queryTool, { query: TAGS_QUERY, format: 'json' }, server);

    expect(JSON.parse(text)).toEqual({ allTags: [{ id: 't1' }] });
  });

  describe('a ready-made operation', () => {
    it('is run by name', async () => {
      const server = fakeServer({ operations: CATALOG });

      await call(
        queryTool,
        { operation: 'chargesMissingDocuments', variables: { fromDate: '2026-11-01' } },
        server,
      );

      expect(server.sent[0]!.url).toBe('http://accounter.test/graphql/schema/operations');
      expect(server.executed[0]!.body.query).toContain('query chargesMissingDocuments');
      expect(server.executed[0]!.body.variables).toEqual({ fromDate: '2026-11-01' });
    });

    it('is fetched once and reused', async () => {
      const server = fakeServer({ operations: CATALOG });

      await call(queryTool, { operation: 'chargesMissingDocuments' }, server);
      await call(queryTool, { operation: 'chargesMissingDocuments' }, server);

      expect(server.sent.filter(request => request.url.endsWith('/operations'))).toHaveLength(1);
    });

    it('that does not exist is answered with the ones that do', async () => {
      const server = fakeServer({ operations: CATALOG });

      const { result, text } = await call(queryTool, { operation: 'nope' }, server);

      expect(result.isError).toBe(true);
      expect(text).toContain('There is no ready-made operation named "nope"');
      expect(text).toContain('chargesMissingDocuments, tagCharges');
      expect(server.executed).toHaveLength(0);
    });

    it('of the other kind is sent to the other tool', async () => {
      const server = fakeServer({ operations: CATALOG });

      const { result, text } = await call(queryTool, { operation: 'tagCharges' }, server);

      expect(result.isError).toBe(true);
      expect(text).toContain('"tagCharges" is a mutation. Run it with accounter_mutate.');
      expect(server.executed).toHaveLength(0);
    });
  });

  it('takes a query or an operation name, not both and not neither', async () => {
    const server = fakeServer({ operations: CATALOG });

    const both = await call(
      queryTool,
      { query: TAGS_QUERY, operation: 'chargesMissingDocuments' },
      server,
    );
    const neither = await call(queryTool, {}, server);

    expect(both.result.isError).toBe(true);
    expect(both.text).toContain('not both');
    expect(neither.result.isError).toBe(true);
    expect(neither.text).toContain('accounter_search');
    expect(server.executed).toHaveLength(0);
  });

  it('does not run a mutation', async () => {
    const server = fakeServer();

    const { result, text } = await call(queryTool, { query: ADD_TAG }, server);

    expect(result.isError).toBe(true);
    expect(text).toContain('accounter_mutate');
    expect(server.sent).toHaveLength(0);
  });

  it('repeats a read the server could not answer, then gives up', async () => {
    const server = fakeServer({ execute: () => ({ status: 503 }) });

    const { result } = await call(queryTool, { query: TAGS_QUERY }, server);

    expect(result.isError).toBe(true);
    expect(server.executed).toHaveLength(3);
  });

  describe('with "each"', () => {
    const ONE = 'query One($id: UUID!) { charge(chargeId: $id) { id total } }';

    it('runs the operation for every entry in one request', async () => {
      const server = fakeServer({
        execute: () => ({
          data: {
            e1_charge: { id: 'c1', total: 10 },
            e2_charge: { id: 'c2', total: 20 },
          },
        }),
      });

      const { result, text } = await call(
        queryTool,
        { query: ONE, each: [{ id: 'c1' }, { id: 'c2' }] },
        server,
      );

      expect(result.isError).toBeUndefined();
      expect(server.executed).toHaveLength(1);
      const { query, variables } = server.executed[0]!.body;
      expect(query).toContain('e1_charge: charge(chargeId: $id_1)');
      expect(query).toContain('e2_charge: charge(chargeId: $id_2)');
      expect(variables).toEqual({ id_1: 'c1', id_2: 'c2' });
      expect(text).toContain('c1');
      expect(text).toContain('20');
      // The combined operation's names stay inside: the result is in the caller's own terms.
      expect(text).not.toContain('e1_');
    });

    it('labels each row with what its entry set, also when that is a list or an object', async () => {
      const LIST =
        'query Some($ids: [UUID!]!, $filters: ChargeFilter) { chargesByIDs(chargeIDs: $ids, filters: $filters) { id } }';
      const server = fakeServer({
        execute: () => ({
          data: { e1_chargesByIDs: [{ id: 'c1' }], e2_chargesByIDs: [{ id: 'c2' }, { id: 'c3' }] },
        }),
      });
      const long = Array.from({ length: 12 }, (_, index) => `charge-${index}`);

      const { text } = await call(
        queryTool,
        {
          query: LIST,
          each: [
            { ids: ['c1'], filters: { fromDate: '2026-01-01', toDate: '2026-01-31' } },
            { ids: long, filters: null },
          ],
        },
        server,
      );

      expect(text).toContain('$.ids|$.filters');
      expect(text).toContain('["c1"]|{"fromDate":"2026-01-01","toDate":"2026-01-31"}');
      // A long value is cut: enough to tell the rows apart, and the caller has the whole of it.
      const cut = `${JSON.stringify(long).slice(0, 79)}…`;
      expect(cut).toHaveLength(80);
      expect(text).toContain(`${cut}|`);
    });

    it('labels a row with what tells its entry apart: not with what every entry sets alike', async () => {
      const PAGE =
        'query Page($id: UUID!, $first: Int, $filters: ChargeFilter) { business(id: $id) { charges(first: $first, filters: $filters) { id } } }';
      const server = fakeServer({
        execute: () => ({
          data: { e1_business: { charges: [{ id: 'c1' }] }, e2_business: { charges: [] } },
        }),
      });
      // Long enough that a label of the whole filter would be cut before the part that differs.
      const filters = (toDate: string) => ({
        byTags: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
        fromDate: '2026-01-01',
        toDate,
      });

      const { text } = await call(
        queryTool,
        {
          query: PAGE,
          each: [
            { id: 'b1', first: 50, filters: filters('2026-01-31') },
            { id: 'b2', first: 50, filters: filters('2026-02-28') },
          ],
        },
        server,
      );

      expect(text).toContain('$.id|$.filters');
      expect(text).toContain('b1|{"toDate":"2026-01-31"}');
      expect(text).toContain('b2|{"toDate":"2026-02-28"}');
      expect(text).not.toContain('$.first|');
      // What they share is said once, above the rows, so nothing an entry set goes unsaid.
      expect(text).toContain('Same in every entry, so not repeated in the rows: $.first=50, ');
      expect(text).toContain('$.filters.byTags=["11111111-1111-4111-8111-111111111111",');
      expect(text).toContain('$.filters.fromDate=2026-01-01');
    });

    it('says what every entry set alike, so a row whose entry set nothing else is not read as unfiltered', async () => {
      const COUNT =
        'query Count($filters: ChargeFilter) { charges(filters: $filters, first: 0) { totalCount } }';
      const server = fakeServer({
        execute: () => ({
          data: { e1_charges: { totalCount: 4 }, e2_charges: { totalCount: 9 } },
        }),
      });

      const { text } = await call(
        queryTool,
        {
          query: COUNT,
          each: [
            { filters: { byBusinesses: ['b1'], accountantStatus: ['APPROVED'] } },
            { filters: { byBusinesses: ['b1'] } },
          ],
        },
        server,
      );

      expect(text).toContain(
        'Same in every entry, so not repeated in the rows: $.filters.byBusinesses=["b1"]',
      );
      expect(text).toContain('{"accountantStatus":["APPROVED"]}|4');
      expect(text).toContain('{}|9');
    });

    it('says nothing of the kind when the rows carry everything their entries set', async () => {
      const server = fakeServer({
        execute: () => ({
          data: { e1_charge: { id: 'c1', total: 10 }, e2_charge: { id: 'c2', total: 20 } },
        }),
      });

      const { text } = await call(
        queryTool,
        { query: ONE, each: [{ id: 'c1' }, { id: 'c2' }] },
        server,
      );

      expect(text).not.toContain('Same in every entry');
    });

    it('names the entry an error belongs to', async () => {
      const server = fakeServer({
        execute: () => ({
          data: { e1_charge: { id: 'c1', total: 10 }, e2_charge: null },
          errors: [{ message: 'Charge not found', path: ['e2_charge'] }],
        }),
      });

      const { text } = await call(
        queryTool,
        { query: ONE, each: [{ id: 'c1' }, { id: 'missing' }] },
        server,
      );

      expect(text).toContain('Charge not found (at entry 2: charge)');
    });

    it('splits a long batch into as many requests as the server’s limits need', async () => {
      const server = fakeServer({
        execute: request => ({
          data: Object.fromEntries(
            [...request.body.query!.matchAll(/(e\d+_charge):/g)].map(match => [
              match[1]!,
              { id: 'x', total: 1 },
            ]),
          ),
        }),
      });

      const { result } = await call(
        queryTool,
        { query: ONE, each: Array.from({ length: 45 }, (_, index) => ({ id: `c${index}` })) },
        server,
      );

      expect(result.isError).toBeUndefined();
      expect(server.executed.length).toBeGreaterThan(1);
      const perRequest = server.executed.map(
        request => Object.keys(request.body.variables!).length,
      );
      expect(perRequest.reduce((total, count) => total + count, 0)).toBe(45);
      expect(Math.max(...perRequest)).toBeLessThanOrEqual(20);
    });

    it('refuses an entry that sets a variable the operation does not declare', async () => {
      const server = fakeServer();

      const { result, text } = await call(
        queryTool,
        { query: ONE, each: [{ chargeId: 'c1' }] },
        server,
      );

      expect(result.isError).toBe(true);
      expect(text).toContain('$chargeId');
      expect(server.sent).toHaveLength(0);
    });
  });
});

describe('distinguishingParts', () => {
  it('keeps the variables that are not the same in every entry', () => {
    expect(
      distinguishingParts([
        { id: 'a', first: 10 },
        { id: 'b', first: 10 },
      ]),
    ).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('keeps, of a variable that is an object in every entry, the fields that differ', () => {
    expect(
      distinguishingParts([
        { fields: { description: 'Rent', tags: ['x'] } },
        { fields: { description: 'Rent', tags: ['y'] } },
        { fields: { description: 'Rent' } },
      ]),
    ).toEqual([{ fields: { tags: ['x'] } }, { fields: { tags: ['y'] } }, { fields: {} }]);
  });

  it('keeps a variable whole when it is not an object in every entry, or holds a file', () => {
    const file = (name: string) => ({ $file: { name, type: 'application/pdf', base64: 'AA==' } });

    expect(distinguishingParts([{ filters: { a: 1 } }, { filters: null }])).toEqual([
      { filters: { a: 1 } },
      { filters: null },
    ]);
    expect(distinguishingParts([{ file: file('a.pdf') }, { file: file('b.pdf') }])).toEqual([
      { file: file('a.pdf') },
      { file: file('b.pdf') },
    ]);
  });

  it('leaves out of an entry the variable it does not set', () => {
    expect(distinguishingParts([{ id: 'a', note: 'x' }, { id: 'b' }])).toEqual([
      { id: 'a', note: 'x' },
      { id: 'b' },
    ]);
  });

  it('keeps everything for one entry, and for entries that are all alike', () => {
    expect(distinguishingParts([{ id: 'a', first: 10 }])).toEqual([{ id: 'a', first: 10 }]);
    expect(distinguishingParts([{ id: 'a' }, { id: 'a' }])).toEqual([{ id: 'a' }, { id: 'a' }]);
  });
});

describe('sharedParts', () => {
  it('names the variables, and the fields of an object variable, that every entry sets alike', () => {
    expect(
      sharedParts([
        { id: 'a', first: 10, filters: { owner: 'o', tags: ['x'] } },
        { id: 'b', first: 10, filters: { owner: 'o' } },
      ]),
    ).toEqual([
      ['first', 10],
      ['filters.owner', 'o'],
    ]);
  });

  it('is empty when the rows keep everything: one entry, or entries that are all alike', () => {
    expect(sharedParts([{ id: 'a', first: 10 }])).toEqual([]);
    expect(sharedParts([{ id: 'a' }, { id: 'a' }])).toEqual([]);
  });

  it('does not look inside a variable that holds a file or is not an object in every entry', () => {
    const file = (name: string) => ({ $file: { name, type: 'application/pdf', base64: 'AA==' } });

    expect(sharedParts([{ file: file('a.pdf') }, { file: file('b.pdf') }])).toEqual([]);
    expect(sharedParts([{ filters: { a: 1 } }, { filters: null }])).toEqual([]);
  });
});

describe('accounter_mutate', () => {
  it('runs a mutation and says first that it was applied', async () => {
    const server = fakeServer({ execute: () => ({ data: { addTag: true } }) });

    const { result, text } = await call(
      mutateTool,
      { mutation: ADD_TAG, variables: { name: 'travel' } },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(text.startsWith('APPLIED.')).toBe(true);
    expect(text).toContain('addTag: true');
    expect(server.executed[0]!.body).toMatchObject({ variables: { name: 'travel' } });
    expect(server.executed[0]!.body.query).not.toContain('@');
    expect(server.executed[0]!.headers['x-business-scope']).toBe(GUILD);
  });

  it('does not run a query', async () => {
    const server = fakeServer();

    const { result, text } = await call(mutateTool, { mutation: TAGS_QUERY }, server);

    expect(result.isError).toBe(true);
    expect(text).toContain('accounter_query');
    expect(server.sent).toHaveLength(0);
  });

  it('previews with "dryRun": the server rolls it back and the result says so', async () => {
    const server = fakeServer({
      execute: () => ({
        data: { addTag: true },
        extensions: { transaction: { mode: 'dryRun', committed: false } },
      }),
    });

    const { result, text } = await call(
      mutateTool,
      { mutation: ADD_TAG, variables: { name: 'travel' }, dryRun: true },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(server.executed[0]!.body.query).toMatch(/mutation AddTag\(\$name: String!\) @dryRun/);
    expect(text.startsWith('PREVIEW ONLY (dry run): nothing was saved.')).toBe(true);
    expect(text).toContain('addTag: true');
  });

  describe('with "atomic"', () => {
    it('says the changes were saved together', async () => {
      const server = fakeServer({
        execute: () => ({
          data: { a: true, b: true },
          extensions: { transaction: { mode: 'atomic', committed: true } },
        }),
      });

      const { text } = await call(
        mutateTool,
        { mutation: 'mutation { a: addTag(name: "a") b: addTag(name: "b") }', atomic: true },
        server,
      );

      expect(server.executed[0]!.body.query).toContain('@atomic');
      expect(text.startsWith('APPLIED: every change of this call was saved together.')).toBe(true);
    });

    it('says nothing was saved when the server rolled back, and why', async () => {
      const server = fakeServer({
        execute: () => ({
          data: { a: true, b: null },
          errors: [{ message: 'Error adding tag "b"', path: ['b'] }],
          extensions: {
            transaction: { mode: 'atomic', committed: false, failed: ['b: Error adding tag "b"'] },
          },
        }),
      });

      const { result, text } = await call(
        mutateTool,
        { mutation: 'mutation { a: addTag(name: "a") b: addTag(name: "b") }', atomic: true },
        server,
      );

      expect(result.isError).toBe(true);
      expect(text.startsWith('ROLLED BACK: nothing was saved, because this failed:')).toBe(true);
      expect(text).toContain('Error adding tag "b" (at b)');
    });
  });

  describe('a destructive mutation', () => {
    const previewAnswer = {
      data: { deleteTag: true },
      errors: [
        {
          message: 'Not applied: Mutation.deleteTag is destructive and needs confirmation.',
          extensions: { code: 'AGENT_CONFIRMATION_REQUIRED' },
        },
      ],
      extensions: {
        transaction: { mode: 'dryRun' as const, committed: false },
        confirmation: {
          token: 'c1.abc.def',
          expiresAt: '2026-12-07T18:00:00.000Z',
          header: 'x-agent-confirm',
          fields: ['Mutation.deleteTag'],
        },
      },
    };

    it('comes back as a preview with the steps to confirm it, not as an error', async () => {
      const server = fakeServer({ execute: () => previewAnswer });

      const { result, text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' } },
        server,
      );

      expect(result.isError).toBeUndefined();
      expect(text.startsWith('NOT APPLIED YET.')).toBe(true);
      expect(text).toContain('Mutation.deleteTag');
      expect(text).toContain('Nothing was saved.');
      expect(text).toContain('"confirm": "c1.abc.def"');
      expect(text).toContain('2026-12-07T18:00:00.000Z');
      expect(text).toContain('tell the user');
      // The preview itself, and that it says nothing about what would go.
      expect(text).toContain('deleteTag: true');
      expect(text).toContain(
        'The preview says only that the change would go through: to tell the user what it removes or changes, read the record itself first.',
      );
      // The server's refusal is the status line above, not a second error to puzzle over.
      expect(text).not.toContain('Errors');
    });

    it.each([
      ['an object that says it worked', { deleteDocument: { success: true } }],
      ['the id of what it removes', { deleteDocument: { id: 'd1', __typename: 'Invoice' } }],
      ['ids in a list', { mergeCharges: { deletedChargeIds: ['c2', 'c3'] } }],
    ])('says the same of a preview that is %s', async (_name, data) => {
      const server = fakeServer({ execute: () => ({ ...previewAnswer, data }) });

      const { text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' } },
        server,
      );

      expect(text).toContain('The preview says only that the change would go through');
    });

    it('does not say it of a preview that shows the record', async () => {
      const server = fakeServer({
        execute: () => ({ ...previewAnswer, data: { deleteTag: { id: 't1', name: 'rent' } } }),
      });

      const { text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' } },
        server,
      );

      expect(text).not.toContain('The preview says only that the change would go through');
    });

    it('is applied when the call is repeated with the token', async () => {
      const server = fakeServer({ execute: () => ({ data: { deleteTag: true } }) });

      const { text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' }, confirm: 'c1.abc.def' },
        server,
      );

      expect(server.executed[0]!.headers['x-agent-confirm']).toBe('c1.abc.def');
      expect(text.startsWith('APPLIED.')).toBe(true);
    });

    it('says when it could not even be previewed', async () => {
      const server = fakeServer({
        execute: () => ({
          errors: previewAnswer.errors,
          extensions: { confirmation: previewAnswer.extensions.confirmation },
        }),
      });

      const { result, text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' } },
        server,
      );

      expect(result.isError).toBeUndefined();
      expect(text.startsWith('NOT APPLIED YET.')).toBe(true);
      expect(text).toContain('It cannot be previewed');
      expect(text).toContain('Nothing has run.');
    });

    it('hands the token over with an explicit dry run too', async () => {
      const server = fakeServer({
        execute: () => ({ data: previewAnswer.data, extensions: previewAnswer.extensions }),
      });

      const { text } = await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' }, dryRun: true },
        server,
      );

      expect(text.startsWith('PREVIEW ONLY (dry run): nothing was saved.')).toBe(true);
      expect(text).toContain('"confirm": "c1.abc.def"');
    });

    it('never sends a token together with a dry run', async () => {
      const server = fakeServer();

      await call(
        mutateTool,
        { mutation: DELETE_TAG, variables: { id: 't1' }, dryRun: true, confirm: 'c1.abc.def' },
        server,
      );

      expect(server.executed[0]!.headers['x-agent-confirm']).toBeUndefined();
    });
  });

  it('says the operation did not run when the server refused it whole', async () => {
    const server = fakeServer({
      execute: () => ({
        errors: [
          {
            message: 'Mutation.flagForeignFeeTransactions is not available to agents.',
            extensions: { code: 'AGENT_FORBIDDEN' },
          },
        ],
      }),
    });

    const { result, text } = await call(
      mutateTool,
      { mutation: 'mutation { flagForeignFeeTransactions { success } }' },
      server,
    );

    expect(result.isError).toBe(true);
    expect(text.startsWith('NOT APPLIED: the operation did not run.')).toBe(true);
    expect(text).toContain('[AGENT_FORBIDDEN]');
  });

  it('warns that earlier fields may be saved when one failed without data', async () => {
    const server = fakeServer({
      execute: () => ({
        data: null,
        errors: [{ message: 'boom', path: ['b'] }],
      }),
    });

    const { result, text } = await call(
      mutateTool,
      { mutation: 'mutation { a: addTag(name: "a") b: addTag(name: "b") }' },
      server,
    );

    expect(result.isError).toBe(true);
    expect(text.startsWith('FAILED PART-WAY.')).toBe(true);
    expect(text).toContain('"atomic"');
  });

  it('says which part was not saved when some fields failed', async () => {
    const server = fakeServer({
      execute: () => ({
        data: { a: true, b: null },
        errors: [{ message: 'Error adding tag "b"', path: ['b'] }],
      }),
    });

    const { result, text } = await call(
      mutateTool,
      { mutation: 'mutation { a: addTag(name: "a") b: addTag(name: "b") }' },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(text.startsWith('PARTLY APPLIED:')).toBe(true);
    expect(text).toContain('Error adding tag "b" (at b)');
  });

  describe('for a user with several businesses', () => {
    it('needs exactly one business', async () => {
      const server = fakeServer();
      const args = { mutation: ADD_TAG, variables: { name: 'x' } };

      const unnamed = await call(mutateTool, args, server, twoBusinesses());
      const all = await call(mutateTool, { ...args, business: 'all' }, server, twoBusinesses());

      expect(unnamed.result.isError).toBe(true);
      expect(unnamed.text).toContain('"The Guild", "Guild Holdings"');
      expect(unnamed.text).not.toContain('"all"');
      expect(all.result.isError).toBe(true);
      expect(all.text).toContain('A change is made in one business');
      expect(server.sent).toHaveLength(0);
    });

    it('writes in the one named', async () => {
      const server = fakeServer({ execute: () => ({ data: { addTag: true } }) });

      await call(
        mutateTool,
        { mutation: ADD_TAG, variables: { name: 'x' }, business: HOLDINGS },
        server,
        twoBusinesses(),
      );

      expect(server.executed[0]!.headers['x-business-scope']).toBe(HOLDINGS);
    });
  });

  it('sends a file as a multipart upload, with null in its place', async () => {
    const server = fakeServer({ execute: () => ({ data: { uploadDocument: { id: 'd1' } } }) });

    const { result } = await call(
      mutateTool,
      {
        mutation:
          'mutation Upload($file: FileScalar!, $chargeId: UUID) { uploadDocument(file: $file, chargeId: $chargeId) { id } }',
        variables: {
          chargeId: 'c1',
          file: {
            $file: {
              name: 'invoice.txt',
              type: 'text/plain',
              base64: Buffer.from('hello').toString('base64'),
            },
          },
        },
      },
      server,
    );

    expect(result.isError).toBeUndefined();
    const [request] = server.executed;
    expect(request!.headers['content-type']).toBeUndefined();
    expect(request!.body.variables).toEqual({ chargeId: 'c1', file: null });
    expect(request!.map).toEqual({ '0': ['variables.file'] });
    expect(request!.files).toEqual({
      '0': { name: 'invoice.txt', type: 'text/plain', text: 'hello' },
    });
  });

  describe('when no answer comes back', () => {
    it('is never sent twice', async () => {
      const server = fakeServer({ execute: () => new Error('socket hang up') });

      const { result, text } = await call(
        mutateTool,
        { mutation: ADD_TAG, variables: { name: 'x' } },
        server,
      );

      expect(result.isError).toBe(true);
      expect(server.executed).toHaveLength(1);
      expect(text).toContain('Whether the change was applied is not known');
    });

    it('says a write that timed out may still succeed', async () => {
      const server = fakeServer({ execute: () => HANG, timeoutMs: 20, longRunningTimeoutMs: 30 });

      const { result, text } = await call(
        mutateTool,
        { mutation: ADD_TAG, variables: { name: 'x' } },
        server,
      );

      expect(result.isError).toBe(true);
      expect(server.executed).toHaveLength(1);
      expect(text).toContain('may still be running');
      expect(text).toContain('read the data back');
    });

    it('does not cast doubt on a request the server turned away', async () => {
      const server = fakeServer({ execute: () => ({ status: 401 }) });

      const { result, text } = await call(
        mutateTool,
        { mutation: ADD_TAG, variables: { name: 'x' } },
        server,
      );

      expect(result.isError).toBe(true);
      expect(text).toContain('refused the request (401)');
      expect(text).not.toContain('is not known');
    });
  });

  describe('with "each"', () => {
    const entries = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ name: `tag-${index + 1}` }));
    const answerAll = (request: { body: { query?: string } }) => ({
      data: Object.fromEntries(
        [...request.body.query!.matchAll(/(e\d+_addTag):/g)].map(match => [match[1]!, true]),
      ),
    });

    it('applies every entry and counts them', async () => {
      const server = fakeServer({ execute: answerAll });

      const { text } = await call(mutateTool, { mutation: ADD_TAG, each: entries(3) }, server);

      expect(server.executed).toHaveLength(1);
      expect(server.executed[0]!.body.variables).toEqual({
        name_1: 'tag-1',
        name_2: 'tag-2',
        name_3: 'tag-3',
      });
      expect(text.startsWith('APPLIED: 3 entries.')).toBe(true);
    });

    it('refuses "atomic" for a batch that needs more than one request, before sending any', async () => {
      const server = fakeServer({ execute: answerAll });

      const { result, text } = await call(
        mutateTool,
        { mutation: ADD_TAG, each: entries(45), atomic: true },
        server,
      );

      expect(result.isError).toBe(true);
      expect(text).toContain('"atomic" needs every entry in one request');
      expect(server.sent).toHaveLength(0);
    });

    it('says exactly how far it got when a later request fails', async () => {
      const server = fakeServer({
        execute: (request, index) => (index === 0 ? answerAll(request) : new Error('reset')),
      });

      const { result, text } = await call(mutateTool, { mutation: ADD_TAG, each: entries(45) }, server);

      const first = Object.keys(server.executed[0]!.body.variables!).length;
      expect(server.executed).toHaveLength(2);
      expect(result.isError).toBeUndefined();
      expect(text.startsWith('PARTLY APPLIED:')).toBe(true);
      expect(text).toContain(`Entries ${first + 1}-45 were not applied`);
      expect(text).toContain('Read the data back before sending them again');
    });

    it('does not half-confirm a destructive batch that needs several requests', async () => {
      const server = fakeServer({
        execute: () => ({
          data: { e1_deleteTag: true },
          extensions: {
            transaction: { mode: 'dryRun', committed: false },
            confirmation: { token: 'c1.abc.def', expiresAt: '2026-12-07T18:00:00.000Z' },
          },
        }),
      });

      const { result, text } = await call(
        mutateTool,
        {
          mutation: DELETE_TAG,
          each: Array.from({ length: 45 }, (_, index) => ({ id: `t${index}` })),
        },
        server,
      );

      expect(result.isError).toBe(true);
      expect(text).toContain('Nothing was applied');
      expect(server.executed).toHaveLength(1);
    });
  });
});

describe('accounter_feedback', () => {
  it('saves the note through the API and thanks the agent', async () => {
    const server = fakeServer({
      execute: () => ({ data: { submitAgentFeedback: { id: 'f1', status: 'NEW' } } }),
    });

    const { result, text } = await call(
      feedbackTool,
      {
        kind: 'MISSING_CAPABILITY',
        summary: 'No filter for charges without a counterparty',
        subject: 'ChargeFilter',
      },
      server,
    );

    expect(result.isError).toBeUndefined();
    expect(text).toContain('Saved as feedback f1');
    expect(server.executed[0]!.body.query).toContain('submitAgentFeedback(input: $input)');
    expect(server.executed[0]!.body.variables).toEqual({
      input: {
        kind: 'MISSING_CAPABILITY',
        summary: 'No filter for charges without a counterparty',
        subject: 'ChargeFilter',
      },
    });
  });

  it('says so when the note was not saved', async () => {
    const server = fakeServer({
      execute: () => ({
        data: null,
        errors: [{ message: 'Not authenticated', extensions: { code: 'UNAUTHENTICATED' } }],
      }),
    });

    const { result, text } = await call(feedbackTool, { kind: 'BUG', summary: 'x' }, server);

    expect(result.isError).toBe(true);
    expect(text).toContain('The feedback was not saved.');
    expect(text).toContain('Not authenticated');
  });

  it('is offered to every role, because it changes no accounting data', () => {
    expect(feedbackTool.policy.mutating).toBeUndefined();
    expect(feedbackTool.policy.requiredRoles).toBeUndefined();
  });

  it('accepts only the kinds the server knows', async () => {
    const server = fakeServer();

    const { result } = await call(feedbackTool, { kind: 'RANT', summary: 'x' }, server);

    expect(result.isError).toBe(true);
    expect(server.sent).toHaveLength(0);
  });
});
