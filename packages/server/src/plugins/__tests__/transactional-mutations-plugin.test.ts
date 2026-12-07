import { GraphQLError, type GraphQLSchema } from 'graphql';
import { createYoga, type Plugin } from 'graphql-yoga';
import { describe, expect, it, vi } from 'vitest';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import { AGENT_CLIENT_HEADER, agentDirectiveOfMutation } from '../../agent/agent-directive.js';
import { buildExecutableFixtureSchema } from '../../agent/schema-search/__tests__/fixture-schema.js';
import { agentSurfacePlugin } from '../agent-surface-plugin.js';
import {
  transactionalMutationsPlugin,
  type TransactionalMutationsOptions,
  type TransactionDecisionInput,
  type TransactionReport,
} from '../transactional-mutations-plugin.js';

interface Context {
  request: Request;
}
interface ResponseError {
  message: string;
  path?: Array<string | number>;
  locations?: Array<{ line: number; column: number }>;
  extensions?: Record<string, unknown>;
}
interface ResponseBody {
  data?: Record<string, unknown> | null;
  errors?: ResponseError[];
  extensions?: Record<string, unknown> & { transaction?: TransactionReport };
}
interface State {
  tags: Record<string, string[]>;
  descriptions: Record<string, string>;
  deleted: string[];
  uploads: string[];
  merged: string[];
}

const INITIAL: State = {
  tags: { c1: ['food'], c2: [] },
  descriptions: {},
  deleted: [],
  uploads: [],
  merged: [],
};
const PROBE = '__transactionResultType';

/**
 * A stand-in for the database and its transactions. Outside a transaction a write is saved at
 * once, as `TenantAwareDBClient` commits each statement on its own. Inside one, writes go to a
 * copy that replaces the saved state on commit and is thrown away on rollback.
 */
function createDb() {
  let saved = structuredClone(INITIAL);
  let open: State | null = null;
  /** `begin`, `commit`, `rollback`, and the name of each mutation resolver as it runs. */
  const log: string[] = [];
  const contexts: unknown[] = [];
  return {
    log,
    contexts,
    /** What a statement reads and writes right now. */
    get state(): State {
      return open ?? saved;
    },
    /** What a later request would find. */
    get saved(): State {
      return saved;
    },
    async runInTransaction(context: unknown, fn: () => Promise<void>): Promise<void> {
      contexts.push(context);
      log.push('begin');
      open = structuredClone(saved);
      try {
        await fn();
        saved = open;
        log.push('commit');
      } catch (error) {
        log.push('rollback');
        throw error;
      } finally {
        open = null;
      }
    },
  };
}

/** The rule the application wires in: only reviewed mutations, and none with outside effects. */
const refusal = (schema: GraphQLSchema, fieldName: string) => {
  const agent = agentDirectiveOfMutation(schema, fieldName);
  if (!agent) {
    return `Mutation.${fieldName} is not marked @agent.`;
  }
  return agent.external ? `Mutation.${fieldName} has effects a rollback cannot undo.` : null;
};

function setup(
  overrides: Partial<TransactionalMutationsOptions<Context>> = {},
  { before = [], after = [] }: { before?: Plugin[]; after?: Plugin[] } = {},
) {
  const db = createDb();
  const chargeOf = (id: string) => ({
    __typename: 'Charge',
    id,
    status: 'PENDING',
    userDescription: db.state.descriptions[id] ?? null,
    tags: (db.state.tags[id] ?? []).map(name => ({ name })),
  });
  const schema = buildExecutableFixtureSchema({
    Query: {
      charge: args => chargeOf(args['chargeId'] as string),
    },
    Mutation: {
      updateChargeTags: args => {
        const id = args['chargeId'] as string;
        db.log.push('updateChargeTags');
        if (id === 'missing') {
          throw new GraphQLError('Charge not found', { extensions: { code: 'NOT_FOUND' } });
        }
        db.state.tags[id] = args['tags'] as string[];
        if (id === 'half') {
          // Saved, but one nullable field of the result cannot be read.
          return {
            ...chargeOf(id),
            userDescription: () => {
              throw new GraphQLError('Description unavailable');
            },
          };
        }
        return chargeOf(id);
      },
      updateCharge: args => {
        const id = args['chargeId'] as string;
        const description = (args['fields'] as { userDescription?: string }).userDescription ?? '';
        db.log.push('updateCharge');
        // Writes first, then finds out: what an error returned as data leaves behind.
        db.state.descriptions[id] = description;
        return description === 'reject'
          ? { __typename: 'CommonError', message: 'Rejected by the bookkeeping rules' }
          : chargeOf(id);
      },
      deleteCharge: args => {
        db.log.push('deleteCharge');
        db.state.deleted.push(args['chargeId'] as string);
        return true;
      },
      uploadDocument: args => {
        db.log.push('uploadDocument');
        db.state.uploads.push((args['file'] as { name: string }).name);
        return { __typename: 'Invoice', id: 'd1', documentType: 'INVOICE' };
      },
      mergeBusinesses: args => {
        db.log.push('mergeBusinesses');
        db.state.merged.push(args['targetId'] as string);
        return { id: args['targetId'], name: 'Acme', charges: [], emails: [] };
      },
    },
  });
  const onSettled = vi.fn<NonNullable<TransactionalMutationsOptions<Context>['onSettled']>>();
  const yoga = createYoga({
    schema,
    plugins: [
      ...before,
      transactionalMutationsPlugin<Context>({
        runInTransaction: (context, fn) => db.runInTransaction(context, fn),
        refusal,
        errorTypeNames: ['CommonError'],
        onSettled,
        ...overrides,
      }),
      ...after,
    ],
    maskedErrors: false,
    logging: false,
  });
  const run = async (
    query: string,
    {
      variables,
      operationName,
      headers = {},
    }: {
      variables?: Record<string, unknown>;
      operationName?: string;
      headers?: Record<string, string>;
    } = {},
  ): Promise<ResponseBody> => {
    const response = await yoga.fetch('http://test/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ query, variables, operationName }),
    });
    return (await response.json()) as ResponseBody;
  };
  return { run, db, onSettled, yoga };
}

const SET_TAGS = 'updateChargeTags(chargeId: "c1", tags: ["travel"]) { id tags { name } }';
const DESCRIBE = 'updateCharge(chargeId: "c1", fields: { userDescription: "lunch" })';
const SECOND = 'second: updateCharge(chargeId: "c2", fields: { userDescription: "tea" })';
const REJECTED = 'updateCharge(chargeId: "c1", fields: { userDescription: "reject" })';
const MISSING = 'updateChargeTags(chargeId: "missing", tags: ["x"]) { id }';
const MERGE = 'mergeBusinesses(targetId: "b1", sourceIds: ["b2"]) { id }';
const UPLOAD = 'uploadDocument(file: { name: "a.pdf", base64: "AA==" }) { __typename }';

const unsupported = (mode: string, reason: string) =>
  expect.objectContaining({
    message: `@${mode} cannot be used here: ${reason}`,
    extensions: { code: 'TRANSACTION_UNSUPPORTED' },
  });

describe('transactionalMutationsPlugin', () => {
  describe('an operation without @dryRun or @atomic', () => {
    it('is left alone: no transaction, nothing added to the response', async () => {
      const { run, db, onSettled } = setup();
      const body = await run(`mutation { ${SET_TAGS} }`);

      expect(body).toEqual({
        data: { updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] } },
      });
      expect(db.log).toEqual(['updateChargeTags']);
      expect(db.saved.tags['c1']).toEqual(['travel']);
      expect(onSettled).not.toHaveBeenCalled();
    });

    it('keeps the default of GraphQL: each field is saved on its own, a later failure or not', async () => {
      const { run, db } = setup();
      const body = await run(`mutation { ${SET_TAGS} failed: ${MISSING} }`);

      expect(body.errors).toHaveLength(1);
      expect(body.extensions).toBeUndefined();
      expect(db.log).toEqual(['updateChargeTags', 'updateChargeTags']);
      expect(db.saved.tags['c1']).toEqual(['travel']);
    });

    it('does not ask whether its mutations could run in a transaction', async () => {
      const refuse = vi.fn(refusal);
      const { run, db } = setup({ refusal: refuse });
      const body = await run(`mutation { ${MERGE} ${UPLOAD} }`);

      expect(body.errors).toBeUndefined();
      expect(db.log).toEqual(['mergeBusinesses', 'uploadDocument']);
      expect(refuse).not.toHaveBeenCalled();
    });

    it('does not add a type probe to its result unions', async () => {
      const { run } = setup();
      const body = await run(`mutation { ${REJECTED} { ... on Charge { id } } }`);

      expect(body).toEqual({ data: { updateCharge: {} } });
    });
  });

  describe('a query', () => {
    it('is left alone', async () => {
      const decide = vi.fn(() => null);
      const { run, db, onSettled } = setup({ decide });
      const body = await run('{ charge(chargeId: "c1") { id tags { name } } }');

      expect(body).toEqual({ data: { charge: { id: 'c1', tags: [{ name: 'food' }] } } });
      expect(db.log).toEqual([]);
      expect(decide).not.toHaveBeenCalled();
      expect(onSettled).not.toHaveBeenCalled();
    });

    it('cannot carry the directives: they are for mutations', async () => {
      const { run, db } = setup();
      const dryRun = await run('query @dryRun { charge(chargeId: "c1") { id } }');
      const atomic = await run('query @atomic { charge(chargeId: "c1") { id } }');

      expect(dryRun.errors![0]!.message).toBe('Directive "@dryRun" may not be used on QUERY.');
      expect(atomic.errors![0]!.message).toBe('Directive "@atomic" may not be used on QUERY.');
      expect(db.log).toEqual([]);
    });
  });

  describe('@dryRun', () => {
    it('runs the resolvers, returns the result as it would be, and rolls back', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @dryRun { ${SET_TAGS} }`);

      expect(body).toEqual({
        data: { updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] } },
        extensions: { transaction: { mode: 'dryRun', committed: false } },
      });
      expect(db.log).toEqual(['begin', 'updateChargeTags', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });

    it('leaves nothing behind for the next request', async () => {
      const { run } = setup();
      await run(`mutation @dryRun { ${SET_TAGS} deleteCharge(chargeId: "c2") }`);
      const after = await run('{ charge(chargeId: "c1") { tags { name } } }');

      expect(after.data).toEqual({ charge: { tags: [{ name: 'food' }] } });
    });

    it('runs all fields in one transaction, in order, each seeing what the one before did', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @dryRun {
        first: updateChargeTags(chargeId: "c1", tags: ["one"]) { tags { name } }
        ${DESCRIBE} { ... on Charge { userDescription tags { name } } }
        deleteCharge(chargeId: "c2")
      }`);

      expect(body.data).toEqual({
        first: { tags: [{ name: 'one' }] },
        updateCharge: { userDescription: 'lunch', tags: [{ name: 'one' }] },
        deleteCharge: true,
      });
      expect(db.log).toEqual([
        'begin',
        'updateChargeTags',
        'updateCharge',
        'deleteCharge',
        'rollback',
      ]);
      expect(db.saved).toEqual(INITIAL);
    });

    it('reports the errors of a failing field as usual, and still rolls back', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @dryRun { deleteCharge(chargeId: "c2") ${MISSING} }`);

      expect(body.data).toBeNull();
      expect(body.errors).toEqual([
        expect.objectContaining({
          message: 'Charge not found',
          path: ['updateChargeTags'],
          extensions: { code: 'NOT_FOUND' },
        }),
      ]);
      // Which field failed is in `errors`; `failed` is what an atomic operation reports.
      expect(body.extensions).toEqual({ transaction: { mode: 'dryRun', committed: false } });
      expect(db.log).toEqual(['begin', 'deleteCharge', 'updateChargeTags', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });

    it('returns an error object as the data it is, without a type probe', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @dryRun { ${REJECTED} { ... on CommonError { message } } }`);

      expect(body).toEqual({
        data: { updateCharge: { message: 'Rejected by the bookkeeping rules' } },
        extensions: { transaction: { mode: 'dryRun', committed: false } },
      });
      expect(db.saved).toEqual(INITIAL);
    });

    it('passes the context of the operation to the transaction', async () => {
      const { run, db } = setup();
      await run(`mutation @dryRun { ${SET_TAGS} }`, { headers: { 'x-test': 'one' } });

      expect(db.contexts).toHaveLength(1);
      expect((db.contexts[0] as Context).request.headers.get('x-test')).toBe('one');
    });

    it('wins over @atomic when an operation carries both', async () => {
      const { run, db } = setup();
      const either = [
        await run(`mutation @atomic @dryRun { ${SET_TAGS} }`),
        await run(`mutation @dryRun @atomic { ${SET_TAGS} }`),
      ];

      for (const body of either) {
        expect(body.extensions).toEqual({ transaction: { mode: 'dryRun', committed: false } });
      }
      expect(db.saved).toEqual(INITIAL);
    });

    it('applies to the operation that runs, not to the others in the document', async () => {
      const { run, db } = setup();
      const document = `mutation Preview @dryRun { ${SET_TAGS} } mutation Apply { ${SET_TAGS} }`;

      const preview = await run(document, { operationName: 'Preview' });
      expect(preview.extensions?.transaction).toEqual({ mode: 'dryRun', committed: false });
      expect(db.saved).toEqual(INITIAL);

      const apply = await run(document, { operationName: 'Apply' });
      expect(apply.extensions).toBeUndefined();
      expect(db.saved.tags['c1']).toEqual(['travel']);
    });

    it('takes variables like any operation', async () => {
      const { run, db } = setup();
      const body = await run(
        'mutation Tag($id: UUID!, $tags: [String!]!) @dryRun { updateChargeTags(chargeId: $id, tags: $tags) { tags { name } } }',
        { variables: { id: 'c2', tags: ['a', 'b'] } },
      );

      expect(body.data).toEqual({ updateChargeTags: { tags: [{ name: 'a' }, { name: 'b' }] } });
      expect(db.saved).toEqual(INITIAL);
    });

    it('runs a mutation that selects only __typename, in a transaction like any other', async () => {
      const { run, db } = setup();
      const body = await run('mutation @dryRun { __typename }');

      expect(body).toEqual({
        data: { __typename: 'Mutation' },
        extensions: { transaction: { mode: 'dryRun', committed: false } },
      });
      expect(db.log).toEqual(['begin', 'rollback']);
    });

    it('does not open a transaction for an operation that fails before it runs', async () => {
      const { run, db, onSettled } = setup();
      const invalid = await run('mutation @dryRun { updateChargeTags(chargeId: "c1") { id } }');
      const badVariable = await run(
        'mutation ($tags: [String!]!) @dryRun { updateChargeTags(chargeId: "c1", tags: $tags) { id } }',
        { variables: { tags: 3 } },
      );

      expect(invalid.errors).toHaveLength(1);
      expect(badVariable.errors).toHaveLength(1);
      expect(db.log.filter(entry => entry !== 'begin' && entry !== 'rollback')).toEqual([]);
      expect(db.saved).toEqual(INITIAL);
      expect(onSettled.mock.calls.every(([, report]) => !report.committed)).toBe(true);
    });
  });

  describe('@atomic', () => {
    it('commits when every field succeeds', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic {
        ${SET_TAGS}
        ${DESCRIBE} { ... on Charge { userDescription } }
        deleteCharge(chargeId: "c2")
      }`);

      expect(body).toEqual({
        data: {
          updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] },
          updateCharge: { userDescription: 'lunch' },
          deleteCharge: true,
        },
        extensions: { transaction: { mode: 'atomic', committed: true } },
      });
      expect(db.log).toEqual([
        'begin',
        'updateChargeTags',
        'updateCharge',
        'deleteCharge',
        'commit',
      ]);
      expect(db.saved).toEqual({
        ...INITIAL,
        tags: { c1: ['travel'], c2: [] },
        descriptions: { c1: 'lunch' },
        deleted: ['c2'],
      });
    });

    it('rolls everything back when a field throws, the fields before it included', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic { deleteCharge(chargeId: "c2") ${MISSING} }`);

      expect(body.data).toBeNull();
      expect(body.errors).toEqual([
        expect.objectContaining({ message: 'Charge not found', path: ['updateChargeTags'] }),
      ]);
      expect(body.extensions).toEqual({
        transaction: {
          mode: 'atomic',
          committed: false,
          failed: ['updateChargeTags: Charge not found'],
        },
      });
      expect(db.log).toEqual(['begin', 'deleteCharge', 'updateChargeTags', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });

    it('still runs the fields after the one that failed, as GraphQL does, and rolls them back too', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic {
        ${REJECTED} { __typename }
        deleteCharge(chargeId: "c2")
      }`);

      expect(body.data).toEqual({
        updateCharge: { __typename: 'CommonError' },
        deleteCharge: true,
      });
      expect(db.log).toEqual(['begin', 'updateCharge', 'deleteCharge', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });

    it('rolls back when a field returns an error object as data', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic {
        deleteCharge(chargeId: "c2")
        ${REJECTED} { __typename ... on CommonError { message } }
      }`);

      expect(body).toEqual({
        data: {
          deleteCharge: true,
          updateCharge: { __typename: 'CommonError', message: 'Rejected by the bookkeeping rules' },
        },
        extensions: {
          transaction: {
            mode: 'atomic',
            committed: false,
            failed: ['updateCharge: returned CommonError'],
          },
        },
      });
      expect(db.log).toEqual(['begin', 'deleteCharge', 'updateCharge', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });

    it.each([
      ['selects only the success type', '{ ... on Charge { id } }', {}],
      [
        'selects only a field of the error',
        '{ ... on CommonError { message } }',
        {
          message: 'Rejected by the bookkeeping rules',
        },
      ],
      [
        'selects through the Error interface',
        '{ ... on Error { message } }',
        {
          message: 'Rejected by the bookkeeping rules',
        },
      ],
      ['aliases __typename', '{ kind: __typename }', { kind: 'CommonError' }],
      [
        // The probe is resolved first under its key, so the caller's field cannot stand in for
        // the type name. It is removed from the result with the probe.
        'puts a field of its own under the response key of the probe',
        `{ ... on CommonError { ${PROBE}: message } }`,
        {},
      ],
    ])(
      'rolls back just the same when the caller %s, and does not leak its probe',
      async (_label, selection, expected) => {
        const { run, db } = setup();
        const body = await run(
          `mutation @atomic { deleteCharge(chargeId: "c2") ${REJECTED} ${selection} }`,
        );

        expect(body.data).toEqual({ deleteCharge: true, updateCharge: expected });
        expect(body.extensions?.transaction).toEqual({
          mode: 'atomic',
          committed: false,
          failed: ['updateCharge: returned CommonError'],
        });
        expect(JSON.stringify(body)).not.toContain(PROBE);
        expect(db.saved).toEqual(INITIAL);
      },
    );

    it('does not leak its probe into a result that succeeded either', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic {
        ${DESCRIBE} { ... on Charge { id } }
        ${SECOND} { ... on Charge { userDescription } }
      }`);

      expect(body.data).toEqual({ updateCharge: { id: 'c1' }, second: { userDescription: 'tea' } });
      expect(JSON.stringify(body)).not.toContain(PROBE);
      expect(body.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
      expect(db.saved.descriptions).toEqual({ c1: 'lunch', c2: 'tea' });
    });

    it('names a failed field by its alias, and tells two uses of one mutation apart', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @atomic {
        good: ${DESCRIBE} { ... on Charge { id } }
        bad: ${REJECTED} { ... on Charge { id } }
        partial: updateChargeTags(chargeId: "half", tags: []) { userDescription }
      }`);

      expect(body.data).toEqual({
        good: { id: 'c1' },
        bad: {},
        partial: { userDescription: null },
      });
      expect(body.extensions?.transaction).toEqual({
        mode: 'atomic',
        committed: false,
        failed: ['partial.userDescription: Description unavailable', 'bad: returned CommonError'],
      });
      expect(JSON.stringify(body)).not.toContain(PROBE);
      expect(db.saved).toEqual(INITIAL);
    });

    it('reports only the error when it took the whole data with it', async () => {
      const { run, db } = setup();
      // `updateChargeTags` returns `Charge!`: its error empties `data`, and with it the error
      // object the field before it returned.
      const body = await run(`mutation @atomic {
        bad: ${REJECTED} { ... on Charge { id } }
        gone: ${MISSING}
      }`);

      expect(body.data).toBeNull();
      expect(body.extensions?.transaction).toEqual({
        mode: 'atomic',
        committed: false,
        failed: ['gone: Charge not found'],
      });
      expect(db.saved).toEqual(INITIAL);
    });

    it('rolls back when an error leaves the data partly there', async () => {
      const { run, db } = setup();
      const body = await run(
        'mutation @atomic { updateChargeTags(chargeId: "half", tags: ["x"]) { id userDescription } }',
      );

      expect(body.data).toEqual({ updateChargeTags: { id: 'half', userDescription: null } });
      expect(body.extensions?.transaction).toEqual({
        mode: 'atomic',
        committed: false,
        failed: ['updateChargeTags.userDescription: Description unavailable'],
      });
      expect(db.saved).toEqual(INITIAL);
    });

    it.each([
      [
        'a named fragment',
        `mutation @atomic { ...Changes } fragment Changes on Mutation { deleteCharge(chargeId: "c2") ${REJECTED} { ... on Charge { id } } }`,
      ],
      [
        'an inline fragment',
        `mutation @atomic { ... on Mutation { deleteCharge(chargeId: "c2") ${REJECTED} { ... on Charge { id } } } }`,
      ],
      [
        'fragments inside fragments',
        `mutation @atomic { ...Outer }
         fragment Outer on Mutation { deleteCharge(chargeId: "c2") ... { ...Inner } }
         fragment Inner on Mutation { ${REJECTED} { ... on Charge { id } } }`,
      ],
    ])('finds a field that returned an error object behind %s', async (_label, document) => {
      const { run, db } = setup();
      const body = await run(document);

      expect(body.data).toEqual({ deleteCharge: true, updateCharge: {} });
      expect(body.extensions?.transaction).toEqual({
        mode: 'atomic',
        committed: false,
        failed: ['updateCharge: returned CommonError'],
      });
      expect(JSON.stringify(body)).not.toContain(PROBE);
      expect(db.saved).toEqual(INITIAL);
    });

    it('commits a field reached through a fragment when it succeeds', async () => {
      const { run, db } = setup();
      const body = await run(
        `mutation @atomic { ...Changes } fragment Changes on Mutation { ${DESCRIBE} { ... on Charge { id } } }`,
      );

      expect(body).toEqual({
        data: { updateCharge: { id: 'c1' } },
        extensions: { transaction: { mode: 'atomic', committed: true } },
      });
      expect(db.saved.descriptions).toEqual({ c1: 'lunch' });
    });

    it('treats only the types it was told about as errors', async () => {
      const { run, db } = setup({ errorTypeNames: ['SomeOtherError'] });
      const body = await run(`mutation @atomic { ${REJECTED} { __typename } }`);

      expect(body.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
      expect(JSON.stringify(body)).not.toContain(PROBE);
      expect(db.saved.descriptions).toEqual({ c1: 'reject' });
    });

    it('commits an error object when it was told about no error types at all', async () => {
      const { run, db } = setup({ errorTypeNames: undefined });
      const body = await run(`mutation @atomic { ${REJECTED} { __typename } }`);

      expect(body).toEqual({
        data: { updateCharge: { __typename: 'CommonError' } },
        extensions: { transaction: { mode: 'atomic', committed: true } },
      });
      expect(db.log).toEqual(['begin', 'updateCharge', 'commit']);
    });

    it('starts each operation from what the one before left', async () => {
      const { run, db } = setup();
      await run(`mutation @atomic { deleteCharge(chargeId: "c1") ${MISSING} }`);
      await run('mutation @atomic { deleteCharge(chargeId: "c2") }');
      await run('mutation { deleteCharge(chargeId: "c3") }');

      expect(db.saved.deleted).toEqual(['c2', 'c3']);
      expect(db.log).toEqual([
        'begin',
        'deleteCharge',
        'updateChargeTags',
        'rollback',
        'begin',
        'deleteCharge',
        'commit',
        'deleteCharge',
      ]);
    });

    it('reports a commit that failed as a failure, not as a saved operation', async () => {
      const { run, onSettled } = setup({
        runInTransaction: async (_context, fn) => {
          await fn();
          throw new Error('could not serialize access');
        },
      });
      const body = await run(`mutation @atomic { ${SET_TAGS} }`);

      expect(body.errors).toHaveLength(1);
      expect(body.errors![0]!.message).toContain('could not serialize access');
      expect(body.data ?? null).toBeNull();
      expect(body.extensions?.transaction).toBeUndefined();
      expect(onSettled).not.toHaveBeenCalled();
    });
  });

  describe('mutations that cannot run in a transaction', () => {
    it.each([
      ['dryRun', MERGE, 'Mutation.mergeBusinesses is not marked @agent.'],
      ['atomic', MERGE, 'Mutation.mergeBusinesses is not marked @agent.'],
      ['dryRun', UPLOAD, 'Mutation.uploadDocument has effects a rollback cannot undo.'],
      ['atomic', UPLOAD, 'Mutation.uploadDocument has effects a rollback cannot undo.'],
    ])('refuses @%s for %s, and runs nothing', async (mode, selection, reason) => {
      const { run, db, onSettled } = setup();
      const body = await run(`mutation @${mode} { ${selection} }`);

      expect(body.errors).toEqual([unsupported(mode, reason)]);
      expect(body.data ?? null).toBeNull();
      expect(body.extensions).toBeUndefined();
      expect(db.log).toEqual([]);
      expect(db.saved).toEqual(INITIAL);
      expect(onSettled).not.toHaveBeenCalled();
    });

    it('points the error at the operation', async () => {
      const { run } = setup();
      const body = await run(`mutation @dryRun { ${MERGE} }`);

      expect(body.errors![0]!.locations).toEqual([{ line: 1, column: 1 }]);
    });

    it('runs none of an operation when one of its mutations is refused', async () => {
      const { run, db } = setup();
      const body = await run(
        `mutation @atomic { ${SET_TAGS} ${MERGE} deleteCharge(chargeId: "c2") }`,
      );

      expect(body.errors).toEqual([
        unsupported('atomic', 'Mutation.mergeBusinesses is not marked @agent.'),
      ]);
      expect(db.log).toEqual([]);
      expect(db.saved).toEqual(INITIAL);
    });

    it('gives one reason per refused mutation, however often it is selected', async () => {
      const { run, db } = setup();
      const body = await run(`mutation @dryRun {
        one: ${MERGE}
        ${UPLOAD}
        two: ${MERGE}
      }`);

      expect(body.errors).toEqual([
        unsupported('dryRun', 'Mutation.mergeBusinesses is not marked @agent.'),
        unsupported('dryRun', 'Mutation.uploadDocument has effects a rollback cannot undo.'),
      ]);
      expect(db.log).toEqual([]);
    });

    it.each([
      ['an alias', `mutation @dryRun { updateChargeTags: ${MERGE} }`],
      [
        'a named fragment',
        `mutation @dryRun { ...Hidden } fragment Hidden on Mutation { ${MERGE} }`,
      ],
      ['an inline fragment', `mutation @dryRun { ... on Mutation { ${MERGE} } }`],
      [
        'fragments inside fragments',
        `mutation @dryRun { ...Outer }
         fragment Outer on Mutation { ${SET_TAGS} ... { ...Inner } }
         fragment Inner on Mutation { ${MERGE} }`,
      ],
    ])('finds a refused mutation behind %s', async (_label, document) => {
      const { run, db } = setup();
      const body = await run(document);

      expect(body.errors).toEqual([
        unsupported('dryRun', 'Mutation.mergeBusinesses is not marked @agent.'),
      ]);
      expect(db.log).toEqual([]);
    });

    it('asks about each mutation by its name in the schema', async () => {
      const refuse = vi.fn<TransactionalMutationsOptions<Context>['refusal']>(() => null);
      const { run } = setup({ refusal: refuse });
      await run(
        `mutation @dryRun { a: ${SET_TAGS} b: ${SET_TAGS} deleteCharge(chargeId: "c2") __typename }`,
      );

      expect(refuse.mock.calls.map(([, fieldName]) => fieldName)).toEqual([
        'updateChargeTags',
        'deleteCharge',
      ]);
    });
  });

  describe('onSettled', () => {
    it.each([
      ['a dry run', `mutation @dryRun { ${SET_TAGS} }`, { mode: 'dryRun', committed: false }],
      [
        'an atomic operation that committed',
        `mutation @atomic { ${SET_TAGS} }`,
        {
          mode: 'atomic',
          committed: true,
        },
      ],
      [
        'an atomic operation that rolled back',
        `mutation @atomic { ${SET_TAGS} gone: ${MISSING} }`,
        {
          mode: 'atomic',
          committed: false,
          failed: ['gone: Charge not found'],
        },
      ],
    ])('is told how %s ended, once', async (_label, document, report) => {
      const { run, onSettled } = setup();
      const body = await run(document);

      expect(onSettled).toHaveBeenCalledTimes(1);
      const [context, settled, rootFields] = onSettled.mock.calls[0]!;
      expect(context.request.url).toBe('http://test/graphql');
      expect(settled).toEqual(report);
      expect(settled).toEqual(body.extensions?.transaction);
      expect(rootFields).toEqual(['updateChargeTags']);
    });

    it('is given the mutations of the operation by name, each once, fragments followed', async () => {
      const { run, onSettled } = setup();
      await run(`mutation @dryRun {
        a: ${SET_TAGS}
        ...More
        __typename
      }
      fragment More on Mutation { b: ${SET_TAGS} gone: deleteCharge(chargeId: "c2") }`);

      expect(onSettled.mock.calls[0]![2]).toEqual(['updateChargeTags', 'deleteCharge']);
    });

    it('is optional', async () => {
      const { run } = setup({ onSettled: undefined });
      const body = await run(`mutation @atomic { ${SET_TAGS} }`);

      expect(body.extensions?.transaction).toEqual({ mode: 'atomic', committed: true });
    });
  });

  describe('decide', () => {
    type Decide = NonNullable<TransactionalMutationsOptions<Context>['decide']>;

    it('is asked about every mutation operation, directives or not, with what it needs to decide', async () => {
      const inputs: Array<TransactionDecisionInput<Context>> = [];
      const { run } = setup({
        decide: input => {
          inputs.push(input);
          return null;
        },
      });
      await run(
        `mutation Tag($id: UUID!) { a: updateChargeTags(chargeId: $id, tags: []) { id } ...More }
         fragment More on Mutation { b: updateChargeTags(chargeId: $id, tags: []) { id } deleteCharge(chargeId: $id) }
         mutation Other { ${MERGE} }`,
        { variables: { id: 'c1' }, operationName: 'Tag', headers: { 'x-test': 'one' } },
      );
      await run(`mutation @dryRun { ${SET_TAGS} }`);
      await run(`mutation @atomic { ${SET_TAGS} }`);

      expect(inputs).toHaveLength(3);
      expect(inputs.map(input => input.requested)).toEqual([null, 'dryRun', 'atomic']);
      const [first] = inputs;
      expect(first!.rootFields).toEqual(['updateChargeTags', 'deleteCharge']);
      expect(first!.operationName).toBe('Tag');
      expect(first!.variables).toEqual({ id: 'c1' });
      expect(first!.context.request.headers.get('x-test')).toBe('one');
      expect(first!.document.definitions).toHaveLength(3);
      expect(first!.schema.getMutationType()?.getFields()).toHaveProperty('updateChargeTags');
    });

    it.each<[string, Decide]>([
      ['null', () => null],
      ['a promise of null', async () => null],
    ])('leaves an operation as written when it answers %s', async (_label, decide) => {
      const { run, db } = setup({ decide });
      const plain = await run(`mutation { ${SET_TAGS} }`);
      const dryRun = await run(`mutation @dryRun { deleteCharge(chargeId: "c2") }`);
      const atomic = await run(`mutation @atomic { deleteCharge(chargeId: "c3") }`);

      expect(plain).toEqual({
        data: { updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] } },
      });
      expect(dryRun.extensions).toEqual({ transaction: { mode: 'dryRun', committed: false } });
      expect(atomic.extensions).toEqual({ transaction: { mode: 'atomic', committed: true } });
      expect(db.log).toEqual([
        'updateChargeTags',
        'begin',
        'deleteCharge',
        'rollback',
        'begin',
        'deleteCharge',
        'commit',
      ]);
      expect(db.saved.deleted).toEqual(['c3']);
    });

    it('can force a dry run on an operation that did not ask for one', async () => {
      const { run, db, onSettled } = setup({ decide: () => ({ mode: 'dryRun' }) });
      const body = await run(`mutation { ${SET_TAGS} }`);

      expect(body).toEqual({
        data: { updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] } },
        extensions: { transaction: { mode: 'dryRun', committed: false } },
      });
      expect(db.log).toEqual(['begin', 'updateChargeTags', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    it('can turn an atomic operation into a dry run', async () => {
      const { run, db } = setup({ decide: async () => ({ mode: 'dryRun' }) });
      const body = await run(`mutation @atomic { ${SET_TAGS} }`);

      expect(body.extensions).toEqual({ transaction: { mode: 'dryRun', committed: false } });
      expect(db.saved).toEqual(INITIAL);
    });

    it('can make an operation atomic', async () => {
      const { run, db } = setup({ decide: () => ({ mode: 'atomic' }) });
      const body = await run(
        `mutation { deleteCharge(chargeId: "c2") ${REJECTED} { ... on Charge { id } } }`,
      );

      expect(body.data).toEqual({ deleteCharge: true, updateCharge: {} });
      expect(body.extensions).toEqual({
        transaction: {
          mode: 'atomic',
          committed: false,
          failed: ['updateCharge: returned CommonError'],
        },
      });
      expect(db.saved).toEqual(INITIAL);
    });

    it('can keep an operation from running at all: its errors are the response', async () => {
      const { run, db, onSettled } = setup({
        decide: () => ({
          mode: 'skip',
          errors: [new GraphQLError('Needs confirmation', { extensions: { code: 'CONFIRM' } })],
          extensions: { confirmation: { token: 't1' } },
        }),
      });
      const body = await run(`mutation @atomic { ${SET_TAGS} }`);

      expect(body).toEqual({
        errors: [{ message: 'Needs confirmation', extensions: { code: 'CONFIRM' } }],
        extensions: { confirmation: { token: 't1' } },
      });
      expect(db.log).toEqual([]);
      expect(db.saved).toEqual(INITIAL);
      expect(onSettled).not.toHaveBeenCalled();
    });

    it('puts its errors in front of the errors of the operation, and adds its extensions', async () => {
      const { run, db } = setup({
        decide: () => ({
          mode: 'dryRun',
          errors: [new GraphQLError('Not applied: this is a preview')],
          extensions: { confirmation: { token: 't1' } },
        }),
      });
      const body = await run(`mutation { deleteCharge(chargeId: "c2") ${MISSING} }`);

      expect(body.errors!.map(error => error.message)).toEqual([
        'Not applied: this is a preview',
        'Charge not found',
      ]);
      expect(body.extensions).toEqual({
        confirmation: { token: 't1' },
        transaction: { mode: 'dryRun', committed: false },
      });
      expect(db.saved).toEqual(INITIAL);
    });

    it('adds its errors and extensions to an operation it lets run as written', async () => {
      const { run, db } = setup({
        decide: () => ({
          mode: null,
          errors: [new GraphQLError('Heads up')],
          extensions: { note: 'seen' },
        }),
      });
      const body = await run(`mutation { ${SET_TAGS} }`);

      expect(body).toEqual({
        data: { updateChargeTags: { id: 'c1', tags: [{ name: 'travel' }] } },
        errors: [{ message: 'Heads up' }],
        extensions: { note: 'seen' },
      });
      expect(db.log).toEqual(['updateChargeTags']);
    });

    it.each([
      ['@dryRun', { mode: 'dryRun', committed: false }, INITIAL.deleted],
      ['@atomic', { mode: 'atomic', committed: true }, ['c2']],
    ])(
      'keeps %s when it answers with a null mode: null means as written',
      async (directive, report, deleted) => {
        const { run, db } = setup({ decide: () => ({ mode: null, extensions: { note: 'seen' } }) });
        const body = await run(`mutation ${directive} { deleteCharge(chargeId: "c2") }`);

        expect(body.extensions).toEqual({ note: 'seen', transaction: report });
        expect(db.log[0]).toBe('begin');
        expect(db.saved.deleted).toEqual(deleted);
      },
    );

    it('is held to the same rule as a directive: no transaction around a mutation that cannot be undone', async () => {
      const { run, db } = setup({
        decide: () => ({
          mode: 'dryRun',
          errors: [new GraphQLError('Needs confirmation')],
          extensions: { confirmation: { token: 't1' } },
        }),
      });
      const body = await run(`mutation { ${UPLOAD} ${SET_TAGS} }`);

      expect(body.errors).toEqual([
        expect.objectContaining({ message: 'Needs confirmation' }),
        unsupported('dryRun', 'Mutation.uploadDocument has effects a rollback cannot undo.'),
      ]);
      expect(body.data ?? null).toBeNull();
      expect(body.extensions).toEqual({ confirmation: { token: 't1' } });
      expect(db.log).toEqual([]);
      expect(db.saved).toEqual(INITIAL);
    });

    it('is not asked about an operation its own directive already rules out', async () => {
      const decide = vi.fn<Decide>(() => null);
      const { run, db } = setup({ decide });
      const body = await run(`mutation @dryRun { ${MERGE} }`);

      expect(body.errors).toEqual([
        unsupported('dryRun', 'Mutation.mergeBusinesses is not marked @agent.'),
      ]);
      expect(decide).not.toHaveBeenCalled();
      expect(db.log).toEqual([]);
    });

    it('fails the operation, running nothing, when it throws', async () => {
      const { run, db } = setup({
        decide: () => {
          throw new GraphQLError('Cannot tell who is asking');
        },
      });
      const body = await run(`mutation { ${SET_TAGS} }`);

      expect(body.errors).toEqual([
        expect.objectContaining({ message: 'Cannot tell who is asking' }),
      ]);
      expect(body.data ?? null).toBeNull();
      expect(db.log).toEqual([]);
    });
  });

  describe('together with the agent surface plugin, registered before it as the application does', () => {
    const agent = { [AGENT_CLIENT_HEADER]: 'accounter-mcp/1.0' };

    it('lets the @agent rule answer first: a refused mutation is not looked at twice', async () => {
      const decide = vi.fn(() => null);
      const { run, db } = setup({ decide }, { before: [agentSurfacePlugin()] });
      const body = await run(`mutation @dryRun { ${MERGE} }`, { headers: agent });

      expect(body.errors).toHaveLength(1);
      expect(body.errors![0]!.extensions).toEqual({
        code: 'AGENT_FORBIDDEN',
        coordinate: 'Mutation.mergeBusinesses',
      });
      expect(decide).not.toHaveBeenCalled();
      expect(db.log).toEqual([]);
    });

    it('previews and applies a mutation an agent may use', async () => {
      const { run, db } = setup({}, { before: [agentSurfacePlugin()] });
      const preview = await run(`mutation @dryRun { ${SET_TAGS} }`, { headers: agent });
      const applied = await run(`mutation @atomic { ${SET_TAGS} }`, { headers: agent });

      expect(preview.extensions).toEqual({ transaction: { mode: 'dryRun', committed: false } });
      expect(applied.extensions).toEqual({ transaction: { mode: 'atomic', committed: true } });
      expect(db.saved.tags['c1']).toEqual(['travel']);
    });

    it('tells an ordinary request why it cannot preview a mutation that is not marked', async () => {
      const { run, db } = setup({}, { before: [agentSurfacePlugin()] });
      const body = await run(`mutation @dryRun { ${MERGE} }`);

      expect(body.errors).toEqual([
        unsupported('dryRun', 'Mutation.mergeBusinesses is not marked @agent.'),
      ]);
      expect(db.log).toEqual([]);
    });
  });

  describe('a response that would be streamed', () => {
    it('is refused inside a transaction, and what its mutation did is rolled back', async () => {
      const { run, db } = setup({}, { after: [useDeferStream()] });
      const body = await run(
        'mutation @atomic { updateChargeTags(chargeId: "c1", tags: ["travel"]) { id ... @defer { tags { name } } } }',
      );

      expect(body.errors).toEqual([
        expect.objectContaining({
          message: '@defer and @stream cannot be combined with @atomic.',
          extensions: expect.objectContaining({ code: 'TRANSACTION_UNSUPPORTED' }),
        }),
      ]);
      expect(body.extensions?.transaction).toBeUndefined();
      expect(db.log).toEqual(['begin', 'updateChargeTags', 'rollback']);
      expect(db.saved).toEqual(INITIAL);
    });
  });
});
