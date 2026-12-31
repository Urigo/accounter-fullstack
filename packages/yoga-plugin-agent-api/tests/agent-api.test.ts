import { buildSchema, DirectiveLocation, parse, print } from 'graphql';
import { createYoga } from 'graphql-yoga';
import { describe, expect, it, vi } from 'vitest';
import {
  AGENT_CONFIRMATION_REQUIRED,
  useAgentApi,
  type AgentApiOptions,
} from '../src/agent-api.js';
import {
  AGENT_CLIENT_HEADER,
  AGENT_CONFIRM_HEADER,
  agentApiDirectives,
  agentDirectiveOfMutation,
} from '../src/agent-directive.js';
import { defaultLiteralOf } from '../src/schema-search/slice.js';
import { buildExecutableFixtureSchema } from './schema-search/fixture-schema.js';

/**
 * `useAgentApi` as an application uses it: one plugin on a Yoga server, with a stand-in for the
 * database. The four plugins it adds have suites of their own; what is checked here is that they
 * arrive wired together, and what each option of the composition changes.
 */

interface Context {
  request: Request;
}
interface ResponseBody {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
  extensions?: {
    transaction?: { mode: string; committed: boolean };
    confirmation?: { token: string; expiresAt: string; header: string; fields: string[] };
  };
}
interface State {
  tags: Record<string, string[]>;
  deleted: string[];
}

const AGENT = { [AGENT_CLIENT_HEADER]: 'test-agent/1.0' };
const DELETE = 'mutation { deleteCharge(chargeId: "c1") }';
const SET_TAGS = 'mutation { updateChargeTags(chargeId: "c1", tags: ["travel"]) { id } }';
const MERGE = 'mutation { mergeBusinesses(targetId: "b1", sourceIds: ["b2"]) { id } }';

type Options = Omit<AgentApiOptions<Context>, 'schema'>;

function setup(options: (db: ReturnType<typeof createDb>) => Options) {
  const db = createDb();
  const schema = buildExecutableFixtureSchema({
    Query: {
      charge: args => ({ __typename: 'Charge', id: args['chargeId'], status: 'PENDING', tags: [] }),
      allBusinesses: () => ({ nodes: [] }),
    },
    Mutation: {
      updateChargeTags: args => {
        const id = args['chargeId'] as string;
        db.state.tags[id] = args['tags'] as string[];
        return { __typename: 'Charge', id, status: 'PENDING', tags: [] };
      },
      deleteCharge: args => {
        db.state.deleted.push(args['chargeId'] as string);
        return true;
      },
      mergeBusinesses: args => ({ id: args['targetId'], name: 'Acme', charges: [], emails: [] }),
    },
  });
  const yoga = createYoga({
    schema,
    plugins: [useAgentApi<Context>({ schema, ...options(db) })],
    maskedErrors: false,
    logging: false,
  });
  const run = async (query: string, headers: Record<string, string> = {}) => {
    const response = await yoga.fetch('http://test/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ query }),
    });
    return (await response.json()) as ResponseBody;
  };
  const get = (path: string, headers: Record<string, string> = {}) =>
    yoga.fetch(`http://test${path}`, { method: 'GET', headers });
  return { db, run, get };
}

/** A stand-in for a database: writes inside a transaction are kept only when it commits. */
function createDb() {
  let saved: State = { tags: {}, deleted: [] };
  let open: State | null = null;
  return {
    get state(): State {
      return open ?? saved;
    },
    get saved(): State {
      return saved;
    },
    async transaction(fn: () => Promise<void>): Promise<void> {
      open = structuredClone(saved);
      try {
        await fn();
        saved = open;
      } finally {
        open = null;
      }
    },
  };
}

const withEverything =
  (extra: Partial<Options> = {}) =>
  (db: ReturnType<typeof createDb>): Options => ({
    transactions: { run: (_context, fn) => db.transaction(fn) },
    confirmation: {
      secret: 'a secret that every instance of the server shares',
      principalOf: context => context.request.headers.get('x-user') ?? 'anonymous',
    },
    ...extra,
  });

describe('agentApiDirectives', () => {
  const schema = buildSchema(`${agentApiDirectives}\ntype Query { ok: Boolean }`);

  it('declares @agent for mutation fields, with both flags off by default', () => {
    const agent = schema.getDirective('agent')!;

    expect(agent.locations).toEqual([DirectiveLocation.FIELD_DEFINITION]);
    expect(
      agent.args.map(arg => [arg.name, String(arg.type), print(defaultLiteralOf(arg)!)]),
    ).toEqual([
      ['destructive', 'Boolean!', 'false'],
      ['external', 'Boolean!', 'false'],
    ]);
  });

  it('declares @dryRun and @atomic for mutation operations', () => {
    for (const name of ['dryRun', 'atomic']) {
      expect(schema.getDirective(name)!.locations).toEqual([DirectiveLocation.MUTATION]);
      expect(schema.getDirective(name)!.args).toEqual([]);
    }
  });

  it('describes every directive and argument, since agents read the descriptions', () => {
    for (const name of ['agent', 'dryRun', 'atomic']) {
      const directive = schema.getDirective(name)!;
      expect(directive.description?.trim()).toBeTruthy();
      for (const arg of directive.args) {
        expect(arg.description?.trim()).toBeTruthy();
      }
    }
  });

  it('is what a schema that marks its mutations is built from', () => {
    const marked = buildSchema(`
      ${agentApiDirectives}
      type Query { ok: Boolean }
      type Mutation {
        rename(name: String!): Boolean @agent
        remove(id: ID!): Boolean @agent(destructive: true)
        send(id: ID!): Boolean @agent(external: true)
        internal: Boolean
      }
    `);

    expect(agentDirectiveOfMutation(marked, 'rename')).toEqual({
      destructive: false,
      external: false,
    });
    expect(agentDirectiveOfMutation(marked, 'remove')).toEqual({
      destructive: true,
      external: false,
    });
    expect(agentDirectiveOfMutation(marked, 'send')).toEqual({
      destructive: false,
      external: true,
    });
    expect(agentDirectiveOfMutation(marked, 'internal')).toBeNull();
  });
});

describe('useAgentApi', () => {
  describe('schema search', () => {
    it('is served next to the GraphQL endpoint by the one plugin', async () => {
      const { get } = setup(withEverything());
      const response = await get('/graphql/schema?q=delete%20a%20charge');

      expect(response.status).toBe(200);
      const sdl = await response.text();
      expect(() => parse(sdl)).not.toThrow();
      expect(sdl).toContain('deleteCharge');
      expect(sdl).toContain('@agent(destructive: true)');
    });

    it('moves with searchPath', async () => {
      const { get } = setup(withEverything({ searchPath: '/api/schema-search' }));

      expect((await get('/api/schema-search?q=charge')).status).toBe(200);
      expect((await get('/graphql/schema?q=charge')).status).not.toBe(200);
    });

    it('does not offer a mutation that is not marked, or a query closed to agents', async () => {
      const { get } = setup(withEverything({ closedQueries: new Set(['allBusinesses']) }));

      expect((await get('/graphql/schema?coordinate=Mutation.mergeBusinesses')).status).toBe(204);
      expect((await get('/graphql/schema?coordinate=Query.allBusinesses')).status).toBe(204);
      expect((await get('/graphql/schema?coordinate=Query.charge')).status).toBe(200);
    });

    it('does not offer a field closed to agents', async () => {
      const { get } = setup(
        withEverything({ closedFields: new Set(['Transaction.sourceDescription']) }),
      );
      const type = await get('/graphql/schema?coordinate=Transaction');

      expect((await get('/graphql/schema?coordinate=Transaction.sourceDescription')).status).toBe(
        204,
      );
      expect(type.status).toBe(200);
      expect(await type.text()).not.toContain('sourceDescription');
    });

    it('returns the catalog with the schema, and lists it', async () => {
      const onInvalidOperation = vi.fn();
      const { get } = setup(
        withEverything({
          catalog: {
            operations: [
              {
                document: `"Removes one charge for good." mutation RemoveCharge($id: UUID!) { deleteCharge(chargeId: $id) }`,
              },
              { document: `"Asks for a field that is not there." query Broken { noSuchField }` },
            ],
            notes: [{ id: 'charges', title: 'What a charge is', body: 'A charge groups records.' }],
            synonyms: { expense: ['charge'] },
          },
          onInvalidOperation,
        }),
      );

      const found = await get('/graphql/schema?q=remove%20an%20expense', {
        accept: 'application/json',
      });
      const body = (await found.json()) as { operations: Array<{ name: string }> };
      expect(body.operations.map(operation => operation.name)).toContain('RemoveCharge');

      const listed = (await (await get('/graphql/schema/operations')).json()) as {
        operations: Array<{ name: string }>;
        notes: Array<{ id: string; title: string }>;
      };
      expect(listed.operations.map(operation => operation.name)).toEqual(['RemoveCharge']);
      expect(listed.notes).toEqual([{ id: 'charges', title: 'What a charge is' }]);
      expect(onInvalidOperation).toHaveBeenCalledWith('Broken', [
        expect.stringContaining('noSuchField'),
      ]);
    });
  });

  describe('the @agent rule', () => {
    it('refuses an agent a mutation that is not marked, with the application’s advice', async () => {
      const { run } = setup(withEverything({ refusalAdvice: 'Ask the user to do it.' }));
      const body = await run(MERGE, AGENT);

      expect(body.errors).toEqual([
        {
          message: 'Mutation.mergeBusinesses is not available to agents. Ask the user to do it.',
          extensions: { code: 'AGENT_FORBIDDEN', coordinate: 'Mutation.mergeBusinesses' },
        },
      ]);
    });

    it('leaves a request that names no agent client alone', async () => {
      const { run } = setup(withEverything());

      expect((await run(MERGE)).data).toEqual({ mergeBusinesses: { id: 'b1' } });
    });

    it('refuses an agent a closed query, and nobody else', async () => {
      const { run } = setup(withEverything({ closedQueries: new Set(['charge']) }));
      const query = '{ charge(chargeId: "c1") { id } }';

      expect((await run(query, AGENT)).errors?.[0]?.extensions?.['code']).toBe('AGENT_FORBIDDEN');
      expect((await run(query)).errors).toBeUndefined();
    });

    it('refuses an agent a closed field, and nobody else', async () => {
      const { run } = setup(withEverything({ closedFields: new Set(['Charge.status']) }));
      const query = '{ charge(chargeId: "c1") { id status } }';

      expect((await run(query, AGENT)).errors?.[0]?.extensions).toEqual({
        code: 'AGENT_FORBIDDEN',
        coordinate: 'Charge.status',
      });
      expect((await run(query)).data).toEqual({ charge: { id: 'c1', status: 'PENDING' } });
    });

    it('does not start with a closed field that the schema does not have', () => {
      // Left unsaid, a field that was renamed would be open from then on.
      expect(() => setup(withEverything({ closedFields: new Set(['Charge.state']) }))).toThrow(
        'Charge.state',
      );
    });

    it('adds the definition of the type an input error is about', async () => {
      const { run } = setup(withEverything());
      const body = await run('{ charge(chargeId: "c1") { noSuchField } }', AGENT);

      expect(body.errors?.[0]?.extensions?.['hint']).toEqual({
        coordinate: 'Charge',
        sdl: expect.stringContaining('type Charge'),
      });
    });
  });

  describe('@dryRun and @atomic', () => {
    it('runs a dry run in the application’s transaction and saves nothing', async () => {
      const onSettled = vi.fn();
      const { run, db } = setup(db => ({
        ...withEverything()(db),
        transactions: { run: (_context, fn) => db.transaction(fn), onSettled },
      }));
      const body = await run(SET_TAGS.replace('mutation', 'mutation @dryRun'));

      expect(body.data).toEqual({ updateChargeTags: { id: 'c1' } });
      expect(body.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
      expect(db.saved.tags).toEqual({});
      expect(onSettled).toHaveBeenCalledWith(
        expect.objectContaining({ request: expect.anything() }),
        { mode: 'dryRun', committed: false },
        ['updateChargeTags'],
      );
    });

    it('commits an atomic operation that did not fail', async () => {
      const { run, db } = setup(withEverything());
      const body = await run(SET_TAGS.replace('mutation', 'mutation @atomic'));

      expect(body.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
      expect(db.saved.tags).toEqual({ c1: ['travel'] });
    });

    it('refuses both for a mutation that is not marked', async () => {
      const { run } = setup(withEverything());
      const body = await run(MERGE.replace('mutation', 'mutation @dryRun'));

      expect(body.errors).toEqual([
        expect.objectContaining({
          message:
            '@dryRun cannot be used here: Mutation.mergeBusinesses is not marked @agent, so its side effects have not been reviewed.',
          extensions: { code: 'TRANSACTION_UNSUPPORTED' },
        }),
      ]);
    });

    it('refuses both when the application gave no way to open a transaction', async () => {
      const { run, db } = setup(db => ({ confirmation: withEverything()(db).confirmation }));
      const body = await run(SET_TAGS.replace('mutation', 'mutation @dryRun'));

      expect(body.errors).toEqual([
        expect.objectContaining({
          message:
            '@dryRun cannot be used here: Mutation.updateChargeTags: this server cannot run a mutation in a transaction that can be rolled back.',
          extensions: { code: 'TRANSACTION_UNSUPPORTED' },
        }),
      ]);
      expect(db.saved.tags).toEqual({});
    });
  });

  describe('a destructive mutation sent by an agent', () => {
    it('is previewed, not applied, and comes with a token', async () => {
      const { run, db } = setup(withEverything());
      const body = await run(DELETE, AGENT);

      expect(body.data).toEqual({ deleteCharge: true });
      expect(body.errors).toEqual([
        {
          message: expect.stringContaining(
            'Not applied: Mutation.deleteCharge is destructive and needs confirmation. The data in this response is a preview',
          ),
          extensions: { code: AGENT_CONFIRMATION_REQUIRED },
        },
      ]);
      expect(body.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
      expect(body.extensions?.confirmation).toEqual({
        token: expect.any(String),
        expiresAt: expect.any(String),
        header: AGENT_CONFIRM_HEADER,
        fields: ['Mutation.deleteCharge'],
      });
      expect(db.saved.deleted).toEqual([]);
    });

    it('is applied when the same operation comes back with the token', async () => {
      const onConfirmed = vi.fn();
      const { run, db } = setup(db => {
        const options = withEverything()(db);
        return { ...options, confirmation: { ...options.confirmation!, onConfirmed } };
      });
      const { token } = (await run(DELETE, AGENT)).extensions!.confirmation!;
      expect(onConfirmed).not.toHaveBeenCalled();

      const body = await run(DELETE, { ...AGENT, [AGENT_CONFIRM_HEADER]: token });

      expect(body).toEqual({ data: { deleteCharge: true } });
      expect(db.saved.deleted).toEqual(['c1']);
      expect(onConfirmed).toHaveBeenCalledTimes(1);
    });

    it('is not applied by a token issued to someone else, or for another operation', async () => {
      const { run, db } = setup(withEverything());
      const asAlice = { ...AGENT, 'x-user': 'alice' };
      const { token } = (await run(DELETE, asAlice)).extensions!.confirmation!;

      const asBob = await run(DELETE, { ...AGENT, 'x-user': 'bob', [AGENT_CONFIRM_HEADER]: token });
      const other = await run(DELETE.replace('c1', 'c2'), {
        ...asAlice,
        [AGENT_CONFIRM_HEADER]: token,
      });

      for (const body of [asBob, other]) {
        expect(body.errors?.[0]?.extensions?.['code']).toBe(AGENT_CONFIRMATION_REQUIRED);
        expect(body.errors?.[0]?.message).toContain('The token that was sent does not match');
      }
      expect(db.saved.deleted).toEqual([]);
    });

    it('is applied at once for a caller that is not an agent', async () => {
      const { run, db } = setup(withEverything());

      expect(await run(DELETE)).toEqual({ data: { deleteCharge: true } });
      expect(db.saved.deleted).toEqual(['c1']);
    });

    it('is confirmed without a preview when there are no transactions to preview in', async () => {
      const { run, db } = setup(db => ({ confirmation: withEverything()(db).confirmation }));
      const first = await run(DELETE, AGENT);

      expect(first.data ?? null).toBeNull();
      expect(first.errors).toEqual([
        {
          message:
            'Not applied: Mutation.deleteCharge is destructive and needs confirmation. It cannot be previewed. To apply it, send the same operation and variables again with the confirmation token.',
          extensions: { code: AGENT_CONFIRMATION_REQUIRED },
        },
      ]);
      expect(db.saved.deleted).toEqual([]);

      const { token } = first.extensions!.confirmation!;
      const second = await run(DELETE, { ...AGENT, [AGENT_CONFIRM_HEADER]: token });

      expect(second).toEqual({ data: { deleteCharge: true } });
      expect(db.saved.deleted).toEqual(['c1']);
    });

    it('runs like any marked mutation when the application asked for no confirmation', async () => {
      const { run, db } = setup(db => ({ transactions: withEverything()(db).transactions }));

      expect(await run(DELETE, AGENT)).toEqual({ data: { deleteCharge: true } });
      expect(db.saved.deleted).toEqual(['c1']);
    });
  });
});
