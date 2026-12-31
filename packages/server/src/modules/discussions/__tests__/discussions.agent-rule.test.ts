import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSchema, type GraphQLSchema } from 'graphql';
import { createYoga } from 'graphql-yoga';
import { describe, expect, it } from 'vitest';
import { useAgentRules } from '@accounter/yoga-plugin-agent-api';
import { hasSchema, needsSchema } from '../../../agent/catalog/__tests__/catalog-search.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../../../../../schema.graphql', import.meta.url));
const DISCUSSION_ID = '01900000-0000-7000-8000-000000000002';
const MESSAGE_ID = '01900000-0000-7000-8000-000000000003';

type Response = {
  data?: Record<string, unknown> | null;
  errors?: Array<{ message: string; extensions?: { code?: string } }>;
};

/**
 * The served schema with the agent rule, and resolvers that only record that they ran. What is
 * open to an assistant is decided by `@agent` on the field (design §7): only starting and replying.
 */
function setup() {
  const schema: GraphQLSchema = buildSchema(readFileSync(SCHEMA_PATH, 'utf8'), {
    assumeValid: true,
  });
  const ran: string[] = [];
  const fields = schema.getMutationType()!.getFields();
  for (const name of [
    'startDiscussion',
    'replyToDiscussion',
    'resolveDiscussion',
    'reopenDiscussion',
    'setDiscussionKind',
    'editDiscussionMessage',
    'removeDiscussionMessage',
  ]) {
    fields[name]!.resolve = () => {
      ran.push(name);
      return { id: DISCUSSION_ID };
    };
  }
  const yoga = createYoga({ schema, plugins: [useAgentRules()], logging: false });
  const run = async (query: string, headers: Record<string, string> = {}): Promise<Response> => {
    const response = await yoga.fetch('http://localhost/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ query }),
    });
    return (await response.json()) as Response;
  };
  return { run, ran };
}

const VIA_ASSISTANT = { 'x-agent-client': 'accounter-mcp/test' };

describe.skipIf(!hasSchema)(needsSchema('discussion mutations an assistant may not run (A3, A4)'), () => {
  it.each([
    ['resolveDiscussion', `resolveDiscussion(discussionId: "${DISCUSSION_ID}") { id }`],
    ['reopenDiscussion', `reopenDiscussion(discussionId: "${DISCUSSION_ID}") { id }`],
    ['setDiscussionKind', `setDiscussionKind(discussionId: "${DISCUSSION_ID}", kind: NOTE) { id }`],
    // A4: the member edits or removes what an assistant wrote for them, in Accounter
    [
      'editDiscussionMessage',
      `editDiscussionMessage(messageId: "${MESSAGE_ID}", content: "Fixed") { id }`,
    ],
    ['removeDiscussionMessage', `removeDiscussionMessage(messageId: "${MESSAGE_ID}") { id }`],
  ])('refuses %s with AGENT_FORBIDDEN before it runs, and runs it for a person', async (name, field) => {
    const { run, ran } = setup();

    const refused = await run(`mutation { ${field} }`, VIA_ASSISTANT);
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors?.[0]?.extensions?.code).toBe('AGENT_FORBIDDEN');
    expect(refused.errors?.[0]?.message).toContain(`Mutation.${name}`);
    expect(ran).toEqual([]);

    const forPerson = await run(`mutation { ${field} }`);
    expect(forPerson.errors).toBeUndefined();
    expect(ran).toEqual([name]);
  });

  it('lets an assistant start and reply (A2)', async () => {
    const { run, ran } = setup();

    const started = await run(
      `mutation {
        startDiscussion(
          input: { item: { chargeId: "${DISCUSSION_ID}" }, kind: ISSUE, content: "Why?" }
        ) { id }
      }`,
      VIA_ASSISTANT,
    );
    expect(started.errors).toBeUndefined();
    const replied = await run(
      `mutation {
        replyToDiscussion(input: { discussionId: "${DISCUSSION_ID}", content: "Because" }) { id }
      }`,
      VIA_ASSISTANT,
    );
    expect(replied.errors).toBeUndefined();
    expect(ran).toEqual(['startDiscussion', 'replyToDiscussion']);
  });
});
