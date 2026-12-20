import { buildAuthContext, type McpAuthContext } from '../../auth/identity.js';
import type { AuthPrincipal } from '../../auth/token.js';
import { executeRegisteredTool } from '../../tools/execute.js';
import type { ToolDefinition, ToolResult } from '../../tools/registry.js';
import { UpstreamGraphQLClient } from '../../upstream/graphql-client.js';
import {
  NativeUpstream,
  type CatalogOperation,
  type GraphQLResponse,
  type SchemaSearchResponse,
} from '../upstream.js';
import type { FetchInput } from '../../upstream/fetch-types.js';

/**
 * A GraphQL server made of functions, for the schema-native tools' tests: it records every
 * request the tools send and answers from what the test hands it.
 */

export const GUILD = 'aa000000-0000-4000-8000-000000000001';
export const HOLDINGS = 'aa000000-0000-4000-8000-000000000002';

export function authFor(
  memberships: Array<{ memberBusinessId: string; businessName?: string | null; roleId?: string }>,
): McpAuthContext {
  const principal: AuthPrincipal = {
    subject: 'user-1',
    issuer: 'https://tenant.auth0.com/',
    audience: 'aud',
    scopes: [],
    email: null,
    expiresAt: undefined,
    claims: { sub: 'user-1' },
  };
  return buildAuthContext(
    principal,
    memberships.map(membership => ({ roleId: 'business_owner', ...membership })),
  );
}

export const oneBusiness = () => authFor([{ memberBusinessId: GUILD, businessName: 'The Guild' }]);
export const twoBusinesses = () =>
  authFor([
    { memberBusinessId: GUILD, businessName: 'The Guild' },
    { memberBusinessId: HOLDINGS, businessName: 'Guild Holdings' },
  ]);

export interface SentRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  /** The JSON body, or the `operations` part of a multipart request. */
  body: { query?: string; variables?: Record<string, unknown>; [key: string]: unknown };
  /** For a multipart request: the `map` part and the uploaded files by their part name. */
  map?: Record<string, string[]>;
  files?: Record<string, { name: string; type: string; text: string }>;
}

/** An answer that never comes: the request hangs until the client gives up. */
export const HANG = Symbol('hang');

type Answer = GraphQLResponse | { status: number; body?: unknown } | Error | typeof HANG;

export interface FakeServerOptions {
  /** Answers a GraphQL request. Default: `{ data: {} }`. */
  execute?: (request: SentRequest, index: number) => Answer | Promise<Answer>;
  search?: (request: SentRequest) => Partial<SchemaSearchResponse>;
  operations?: CatalogOperation[];
  timeoutMs?: number;
  longRunningTimeoutMs?: number;
}

const isStatus = (answer: Answer): answer is { status: number; body?: unknown } =>
  typeof answer === 'object' &&
  !(answer instanceof Error) &&
  typeof (answer as { status?: unknown }).status === 'number';

export function fakeServer(options: FakeServerOptions = {}) {
  const sent: SentRequest[] = [];
  let executed = 0;

  const fetchImpl = async (input: FetchInput, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    );
    const request: SentRequest = { url, method: init.method ?? 'GET', headers, body: {} };
    if (init.body instanceof FormData) {
      request.body = JSON.parse(String(init.body.get('operations')));
      request.map = JSON.parse(String(init.body.get('map')));
      request.files = {};
      for (const [key, value] of init.body.entries()) {
        if (value instanceof File) {
          request.files[key] = { name: value.name, type: value.type, text: await value.text() };
        }
      }
    } else if (typeof init.body === 'string') {
      request.body = JSON.parse(init.body);
    }
    sent.push(request);

    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });

    if (url.endsWith('/schema/operations')) {
      return json({ operations: options.operations ?? [], notes: [] });
    }
    if (url.endsWith('/schema')) {
      return json({
        sdl: null,
        coordinates: [],
        operations: [],
        notes: [],
        unknown: [],
        ...options.search?.(request),
      });
    }
    const answer = (await options.execute?.(request, executed++)) ?? { data: {} };
    if (answer === HANG) {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        );
      });
    }
    if (answer instanceof Error) {
      throw answer;
    }
    if (isStatus(answer)) {
      return answer.body === undefined
        ? new Response(null, { status: answer.status })
        : json(answer.body, answer.status);
    }
    return json(answer);
  };

  const graphql = new NativeUpstream({
    endpoint: 'http://accounter.test/graphql',
    timeoutMs: options.timeoutMs ?? 1000,
    longRunningTimeoutMs: options.longRunningTimeoutMs ?? 2000,
    agentClient: 'accounter-mcp/test',
    fetchImpl: fetchImpl as typeof fetch,
  });

  return {
    graphql,
    sent,
    /** The GraphQL requests only (not schema search or the catalog). */
    get executed() {
      return sent.filter(request => request.url.endsWith('/graphql'));
    },
  };
}

/** The curated tools' client: the schema-native tools must never reach for it. */
const unusedClient = new UpstreamGraphQLClient({
  endpoint: 'http://unused.test/graphql',
  timeoutMs: 1000,
  fetchImpl: (async () => {
    throw new Error('the schema-native tools do not use the curated client');
  }) as unknown as typeof fetch,
});

export interface Called {
  result: ToolResult;
  text: string;
}

export async function call(
  tool: ToolDefinition,
  args: Record<string, unknown>,
  server: { graphql: NativeUpstream },
  auth: McpAuthContext = oneBusiness(),
): Promise<Called> {
  const result = await executeRegisteredTool({
    tool: tool as ToolDefinition,
    rawArgs: args,
    auth,
    correlationId: 'corr-1',
    client: unusedClient,
    graphql: server.graphql,
    authorization: 'Bearer token-1',
  });
  return { result, text: result.content.map(part => part.text).join('\n') };
}
