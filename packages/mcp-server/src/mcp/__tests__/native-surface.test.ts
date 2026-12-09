import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fakeServer,
  oneBusiness,
  twoBusinesses,
} from '../../native/__tests__/native-harness.js';
import { setNativeUpstream } from '../../native/upstream.js';
import { toolRegistry } from '../../tools/registry-instance.js';
import {
  dispatchMcpRequest,
  MCP_PROTOCOL_VERSION,
  negotiateProtocolVersion,
  SUPPORTED_PROTOCOL_VERSIONS,
  type McpDispatchContext,
} from '../handler.js';
import type { JsonRpcErrorResponse, JsonRpcSuccess } from '../jsonrpc.js';
import { JsonRpcErrorCode } from '../jsonrpc.js';

/**
 * What a client sees of the server once the schema-native tools lead: the handshake, the tool
 * list in each `MCP_LEGACY_TOOLS` mode, and the two exposure controls applied to the new tools.
 */

// Both are built from env; these tests are about the surface, not about transport or quotas.
vi.mock('../../upstream/default-client.js', () => ({ getUpstreamClient: () => ({}) }));
vi.mock('../../rate-limit/default-limiter.js', () => ({ getRateLimiter: () => undefined }));

interface ListedTool {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, boolean>;
}

const context = (overrides: Partial<McpDispatchContext> = {}): McpDispatchContext => ({
  auth: oneBusiness(),
  correlationId: 'c',
  allowlist: [],
  writeToolsEnabled: true,
  ...overrides,
});

async function listTools(overrides: Partial<McpDispatchContext> = {}): Promise<ListedTool[]> {
  const response = (await dispatchMcpRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    context(overrides),
  )) as JsonRpcSuccess;
  return (response.result as { tools: ListedTool[] }).tools;
}

const callTool = (
  name: string,
  args: Record<string, unknown>,
  overrides: Partial<McpDispatchContext> = {},
) =>
  dispatchMcpRequest(
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } },
    context(overrides),
  );

const NATIVE = ['accounter_search', 'accounter_query', 'accounter_mutate', 'accounter_feedback'];
const LEGACY_READ = 'accounter_search_charges';
const LEGACY_WRITE = 'accounter_update_charge';

afterEach(() => setNativeUpstream());

describe('tools/list', () => {
  it('leads with the four schema-native tools, fully described', async () => {
    const tools = await listTools();

    expect(tools.slice(0, 4).map(tool => tool.name)).toEqual(NATIVE);
    for (const tool of tools.slice(0, 4)) {
      expect(tool.title).toBeTruthy();
      expect(tool.description.length).toBeGreaterThan(100);
      expect(tool.inputSchema['type']).toBe('object');
      expect(tool.inputSchema['properties']).toBeTruthy();
      expect(tool.annotations).toBeDefined();
    }
  });

  it('keeps the four definitions small: they are in context for the whole session', async () => {
    const size = JSON.stringify((await listTools()).slice(0, 4)).length;

    // About 11,400 characters today. The ceiling is here to make growth a decision: every
    // sentence added to a description is paid for by every session, whatever it goes on to do.
    expect(size).toBeLessThan(12_500);
  });

  it('tells a client which tools read and which may destroy', async () => {
    const byName = Object.fromEntries((await listTools()).map(tool => [tool.name, tool]));

    expect(byName['accounter_search']!.annotations).toMatchObject({
      readOnlyHint: true,
      openWorldHint: false,
    });
    expect(byName['accounter_query']!.annotations).toMatchObject({ readOnlyHint: true });
    expect(byName['accounter_mutate']!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: true,
    });
    expect(byName['accounter_feedback']!.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    });
  });

  describe('MCP_LEGACY_TOOLS=listed (the default)', () => {
    it('keeps every per-capability tool in the list, as a stub', async () => {
      const tools = await listTools();
      const legacy = tools.slice(4);

      expect(legacy.map(tool => tool.name)).toEqual(toolRegistry.list().map(tool => tool.name));
      for (const tool of legacy) {
        expect(tool.description).toMatch(/^Deprecated: use accounter_(query|mutate) /);
        expect(tool.inputSchema).toEqual({ type: 'object' });
      }
    });

    it('points a deprecated read at accounter_query and a write at accounter_mutate', async () => {
      const byName = Object.fromEntries((await listTools()).map(tool => [tool.name, tool]));

      expect(byName[LEGACY_READ]!.description).toContain('use accounter_query');
      expect(byName[LEGACY_WRITE]!.description).toContain('use accounter_mutate');
      expect(byName[LEGACY_WRITE]!.annotations).toMatchObject({ readOnlyHint: false });
    });

    it('costs a fraction of what the full descriptions did', async () => {
      const stubs = JSON.stringify((await listTools()).slice(4)).length;
      const full = JSON.stringify(toolRegistry.describe()).length;

      expect(stubs).toBeLessThan(full / 5);
    });

    it('still validates a call to a stubbed tool against its real schema', async () => {
      const response = (await callTool(LEGACY_READ, { notAField: 1 })) as JsonRpcSuccess;
      const result = response.result as { isError?: boolean; structuredContent?: { code?: string } };

      expect(result.isError).toBe(true);
      expect(result.structuredContent?.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('MCP_LEGACY_TOOLS=callable', () => {
    it('lists only the schema-native tools', async () => {
      expect((await listTools({ legacyTools: 'callable' })).map(tool => tool.name)).toEqual(NATIVE);
    });

    it('still answers a page that calls an old tool by name', async () => {
      const response = (await callTool(
        LEGACY_READ,
        { notAField: 1 },
        { legacyTools: 'callable' },
      )) as JsonRpcSuccess;

      // It reached the tool (and its input validation), not "Unknown tool".
      expect((response.result as { isError?: boolean }).isError).toBe(true);
    });
  });

  describe('MCP_LEGACY_TOOLS=off', () => {
    it('lists only the schema-native tools', async () => {
      expect((await listTools({ legacyTools: 'off' })).map(tool => tool.name)).toEqual(NATIVE);
    });

    it('answers an old tool name like any unknown one', async () => {
      const response = (await callTool(LEGACY_READ, {}, { legacyTools: 'off' })) as JsonRpcErrorResponse;

      expect(response.error.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(response.error.message).toBe(`Unknown tool: ${LEGACY_READ}`);
    });
  });

  describe('with write tools switched off', () => {
    it('offers no tool that changes the books, and keeps feedback', async () => {
      const names = (await listTools({ writeToolsEnabled: false })).map(tool => tool.name);

      expect(names.slice(0, 3)).toEqual(['accounter_search', 'accounter_query', 'accounter_feedback']);
      expect(names).not.toContain('accounter_mutate');
      expect(names).not.toContain(LEGACY_WRITE);
      expect(names).toContain(LEGACY_READ);
    });

    it('answers accounter_mutate like an unknown tool', async () => {
      const response = (await callTool(
        'accounter_mutate',
        { mutation: 'mutation { addTag(name: "x") }' },
        { writeToolsEnabled: false },
      )) as JsonRpcErrorResponse;

      expect(response.error.message).toBe('Unknown tool: accounter_mutate');
    });
  });

  it('applies the allowlist to the schema-native tools too', async () => {
    const overrides = { allowlist: ['accounter_search', 'accounter_query'] };

    expect((await listTools(overrides)).map(tool => tool.name)).toEqual([
      'accounter_search',
      'accounter_query',
    ]);
    const response = (await callTool('accounter_feedback', { kind: 'BUG', summary: 'x' }, overrides)) as
      JsonRpcErrorResponse;
    expect(response.error.message).toBe('Unknown tool: accounter_feedback');
  });
});

describe('tools/call', () => {
  it('runs a schema-native tool against the GraphQL server and returns text only', async () => {
    const server = fakeServer({ execute: () => ({ data: { allTags: [{ id: 't1', name: 'travel' }] } }) });
    setNativeUpstream(server.graphql);

    const response = (await callTool('accounter_query', {
      query: 'query { allTags { id name } }',
    })) as JsonRpcSuccess;
    const result = response.result as { content: Array<{ text: string }>; isError?: boolean };

    expect(Object.keys(result)).toEqual(['content']);
    expect(result.content[0]!.text).toContain('travel');
    expect(server.executed).toHaveLength(1);
  });
});

describe('initialize', () => {
  const initialize = async (params: unknown, overrides: Partial<McpDispatchContext> = {}) => {
    const response = (await dispatchMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params },
      context(overrides),
    )) as JsonRpcSuccess;
    return response.result as { protocolVersion: string; instructions?: string };
  };

  it('answers in the revision the client asked for, when this server speaks it', async () => {
    for (const version of SUPPORTED_PROTOCOL_VERSIONS) {
      expect((await initialize({ protocolVersion: version })).protocolVersion).toBe(version);
    }
  });

  it('answers in its newest revision otherwise', async () => {
    expect(MCP_PROTOCOL_VERSION).toBe('2025-11-25');
    expect((await initialize({ protocolVersion: '2024-11-05' })).protocolVersion).toBe('2025-11-25');
    expect((await initialize({})).protocolVersion).toBe('2025-11-25');
    expect(negotiateProtocolVersion(42)).toBe('2025-11-25');
  });

  it('tells the model how to work here, and to send feedback', async () => {
    const { instructions } = await initialize({});

    expect(instructions).toContain('accounter_search');
    expect(instructions).toContain('accounter_query');
    expect(instructions).toContain('accounter_mutate');
    expect(instructions).toContain('accounter_feedback');
    expect(instructions).toContain('Never guess a field name');
  });

  it('names the caller’s businesses, so no lookup call is needed', async () => {
    const one = await initialize({});
    const two = await initialize({}, { auth: twoBusinesses() });

    expect(one.instructions).toContain('"The Guild"');
    expect(one.instructions).toContain('no need to pass "business"');
    // Each by name, with the id a filter or an input may ask for.
    expect(two.instructions).toMatch(/"The Guild" \(id [0-9a-f-]{36}\), "Guild Holdings" \(id [0-9a-f-]{36}\)\. /);
    expect(two.instructions).toContain('pass "business"');
  });

  it('does not mention a tool this deployment does not offer', async () => {
    const readOnly = await initialize({}, { writeToolsEnabled: false });
    const hidden = await initialize({}, { allowlist: ['accounter_search', 'accounter_query'] });

    expect(readOnly.instructions).not.toContain('accounter_mutate');
    expect(readOnly.instructions).toContain('read-only');
    expect(hidden.instructions).not.toContain('accounter_mutate');
  });

  it('says the old tools are deprecated only while they are listed', async () => {
    const listed = await initialize({});
    const unlisted = await initialize({}, { legacyTools: 'callable' });

    expect(listed.instructions).toContain('deprecated');
    expect(unlisted.instructions).not.toContain('deprecated');
  });
});
