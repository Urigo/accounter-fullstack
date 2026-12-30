import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAuthContext } from '../../auth/identity.js';
import { TokenVerificationError } from '../../auth/token.js';
import { verifyAccessToken } from '../../auth/verifier.js';
import { getMetrics, resetMetrics } from '../../observability/metrics.js';
import { UpstreamError } from '../../upstream/graphql-client.js';
import {
  describeInitializeParams,
  dispatchMcpRequest,
  handleMcpBody,
  describeModernEraProbe,
  MAX_CLIENT_LABEL_LENGTH,
  MAX_LOGGED_CAPABILITIES,
  MCP_INITIALIZE_EVENT,
  MCP_MODERN_PROBE_EVENT,
  MCP_PROTOCOL_VERSION,
  mcpHttpHandler,
} from '../handler.js';
import type { JsonRpcErrorResponse, JsonRpcResponse, JsonRpcSuccess } from '../jsonrpc.js';
import { JsonRpcErrorCode } from '../jsonrpc.js';
import { SMOKE_TOOL_NAME } from '../tools.js';

// The MCP handler verifies bearer tokens via the env-backed verifier, which
// would otherwise fetch a remote JWKS. Mock it so tests stay hermetic.
vi.mock('../../auth/verifier.js', () => ({ verifyAccessToken: vi.fn() }));
const mockVerify = vi.mocked(verifyAccessToken);

// Authentication now resolves memberships from the upstream server. Stub the
// source so the authenticated path resolves to an empty scope without touching
// the network (the source itself is covered in upstream/__tests__/memberships).
const lookUpMemberships = vi.hoisted(() => vi.fn(async () => []));
vi.mock('../../upstream/memberships.js', () => ({
  createUpstreamMembershipSource: () => lookUpMemberships,
}));
// The upstream client is built from env; stub its accessor so the authenticated
// path doesn't force upstream env to be configured for these transport tests.
vi.mock('../../upstream/default-client.js', () => ({ getUpstreamClient: () => ({}) }));

const PRINCIPAL = {
  subject: 'user-1',
  issuer: 'https://api.example.com',
  audience: 'aud',
  scopes: [],
  email: null,
  expiresAt: undefined,
  claims: { sub: 'user-1' },
};

function rpc(method: string, params?: unknown, id: string | number | null = 1) {
  return JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) });
}

describe('handleMcpBody — method dispatch', () => {
  it('handles initialize', () => {
    const res = handleMcpBody(rpc('initialize')) as JsonRpcSuccess;
    const result = res.result as Record<string, unknown>;
    expect(result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(result.serverInfo).toMatchObject({ name: '@accounter/mcp-server' });
  });

  it('handles ping', () => {
    const res = handleMcpBody(rpc('ping')) as JsonRpcSuccess;
    expect(res.result).toEqual({});
  });

  // The smoke tool is dispatchable but no longer advertised: it is an internal
  // diagnostic, and it short-circuits dispatch before the curated pipeline.
  it('advertises no transport-level tools', () => {
    const res = handleMcpBody(rpc('tools/list')) as JsonRpcSuccess;
    const result = res.result as { tools: Array<{ name: string }> };
    expect(result.tools).toEqual([]);
  });

  it('calls the smoke tool and echoes the message', () => {
    const res = handleMcpBody(
      rpc('tools/call', { name: SMOKE_TOOL_NAME, arguments: { message: 'hi' } }),
    ) as JsonRpcSuccess;
    expect(res.result).toEqual({ content: [{ type: 'text', text: 'pong: hi' }], isError: false });
  });

  it('returns InvalidParams for an unknown tool', () => {
    const res = handleMcpBody(rpc('tools/call', { name: 'nope' })) as JsonRpcErrorResponse;
    expect(res.error.code).toBe(JsonRpcErrorCode.InvalidParams);
  });

  it('returns InvalidParams (not "Unknown tool") when tools/call params is an array', () => {
    const res = handleMcpBody(rpc('tools/call', ['not', 'an', 'object'])) as JsonRpcErrorResponse;
    expect(res.error.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(res.error.message).toContain('must be an object');
  });

  it('returns MethodNotFound for an unsupported method', () => {
    const res = handleMcpBody(rpc('resources/list')) as JsonRpcErrorResponse;
    expect(res.error.code).toBe(JsonRpcErrorCode.MethodNotFound);
    expect(res.error.message).toContain('resources/list');
  });

  it('returns null for a notification (no id)', () => {
    expect(handleMcpBody(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))).toBeNull();
  });
});

describe('handleMcpBody — malformed input', () => {
  it('maps invalid JSON to ParseError with null id', () => {
    const res = handleMcpBody('{ not json') as JsonRpcErrorResponse;
    expect(res.id).toBeNull();
    expect(res.error.code).toBe(JsonRpcErrorCode.ParseError);
  });

  it('rejects JSON-RPC batches', () => {
    const res = handleMcpBody('[{"jsonrpc":"2.0","id":1,"method":"ping"}]') as JsonRpcErrorResponse;
    expect(res.error.code).toBe(JsonRpcErrorCode.InvalidRequest);
  });

  it('rejects a malformed request shape', () => {
    const res = handleMcpBody('{"jsonrpc":"1.0","method":"ping"}') as JsonRpcErrorResponse;
    expect(res.error.code).toBe(JsonRpcErrorCode.InvalidRequest);
  });
});

// ---------------------------------------------------------------------------
// HTTP adapter
// ---------------------------------------------------------------------------

function mockReq(
  body: string,
  headers: Record<string, string> = { authorization: 'Bearer test-token' },
): IncomingMessage {
  const stream = Readable.from([Buffer.from(body, 'utf8')]) as unknown as IncomingMessage;
  stream.headers = headers as IncomingMessage['headers'];
  return stream;
}

function mockRes() {
  const res = {
    writeHead: vi.fn(() => res),
    end: vi.fn(() => res),
    setHeader: vi.fn(() => res),
    on: vi.fn(() => res),
  };
  return res as unknown as ServerResponse & {
    writeHead: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    setHeader: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  };
}

describe('mcpHttpHandler', () => {
  beforeEach(async () => {
    // A valid bearer token resolves to a principal by default.
    mockVerify.mockReset();
    mockVerify.mockResolvedValue(PRINCIPAL);
    // The handler reads env at the HTTP boundary (public base URL for 401
    // challenges, tool allowlist for dispatch), so provide a valid config.
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../../config/env.js');
    resetEnvCache();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    const { resetEnvCache } = await import('../../config/env.js');
    resetEnvCache();
  });

  it('responds 200 with the JSON-RPC result for a request', async () => {
    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list')), res);

    expect(res.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json' });
    const body = JSON.parse(res.end.mock.calls[0][0] as string);
    const names = (body.result.tools as Array<{ name: string }>).map(t => t.name);
    expect(names[0]).toBe('accounter_search');
    expect(names).not.toContain(SMOKE_TOOL_NAME);
  });

  it('responds 202 with no body for a notification', async () => {
    const res = mockRes();
    await mcpHttpHandler(
      mockReq(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })),
      res,
    );
    expect(res.writeHead).toHaveBeenCalledWith(202);
    expect(res.end).toHaveBeenCalledWith();
  });

  it('responds 413 when the body exceeds the size cap', async () => {
    const res = mockRes();
    // Build a body larger than MAX_MCP_BODY_BYTES (1,000,000).
    const huge = `{"jsonrpc":"2.0","id":1,"method":"ping","params":"${'x'.repeat(1_000_001)}"}`;
    await mcpHttpHandler(mockReq(huge), res);
    expect(res.writeHead).toHaveBeenCalledWith(413, { 'Content-Type': 'application/json' });
  });

  it('challenges with 401 + WWW-Authenticate when no bearer token is present', async () => {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../../config/env.js');
    resetEnvCache();

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list'), {}), res);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    const wwwAuth = res.setHeader.mock.calls.find(([name]) => name === 'WWW-Authenticate');
    expect(wwwAuth?.[1]).toContain(
      'resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource/mcp"',
    );
    expect(mockVerify).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it('challenges with 401 + error="invalid_token" when the token fails verification', async () => {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../../config/env.js');
    resetEnvCache();
    mockVerify.mockRejectedValue(new TokenVerificationError('expired'));

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list'), { authorization: 'Bearer bad' }), res);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    const wwwAuth = res.setHeader.mock.calls.find(([name]) => name === 'WWW-Authenticate');
    expect(wwwAuth?.[1]).toContain('error="invalid_token"');
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it('records a `missing_token` auth failure when no bearer token is present', async () => {
    resetMetrics();
    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list'), {}), res);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    expect(getMetrics().snapshot().authFailuresTotal).toMatchObject({ missing_token: 1 });
  });

  it('meters an expired token as `expired_token`, distinct from `invalid_token`', async () => {
    resetMetrics();
    mockVerify.mockRejectedValue(new TokenVerificationError('token expired', { expired: true }));

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list'), { authorization: 'Bearer expired' }), res);

    // Transport response is still a 401 with the standard invalid_token code…
    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    const wwwAuth = res.setHeader.mock.calls.find(([name]) => name === 'WWW-Authenticate');
    expect(wwwAuth?.[1]).toContain('error="invalid_token"');
    // …but the metric is bucketed as expired, not invalid.
    const failures = getMetrics().snapshot().authFailuresTotal;
    expect(failures).toMatchObject({ expired_token: 1 });
    expect(failures.invalid_token ?? 0).toBe(0);
  });

  it('meters a non-expiry verification failure as `invalid_token`', async () => {
    resetMetrics();
    mockVerify.mockRejectedValue(new TokenVerificationError('bad signature'));

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list'), { authorization: 'Bearer bad' }), res);

    const failures = getMetrics().snapshot().authFailuresTotal;
    expect(failures).toMatchObject({ invalid_token: 1 });
    expect(failures.expired_token ?? 0).toBe(0);
  });

  it('challenges with 401 + error="invalid_token" when identity mapping fails', async () => {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../../config/env.js');
    resetEnvCache();
    // A verified token with no subject cannot be mapped to a user, so
    // resolveAuthContext throws IdentityMappingError — a 401, not a 5xx.
    mockVerify.mockResolvedValue({ ...PRINCIPAL, subject: '', claims: {} });

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list')), res);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    const wwwAuth = res.setHeader.mock.calls.find(([name]) => name === 'WWW-Authenticate');
    expect(wwwAuth?.[1]).toContain('error="invalid_token"');
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it('challenges with 401 when Accounter no longer takes the token', async () => {
    // The token verifies, but its owner disconnected the assistant: only the server knows that.
    // The challenge makes the client sign in again.
    lookUpMemberships.mockRejectedValueOnce(
      new UpstreamError('UPSTREAM_ERROR', 'Upstream responded with status 401', false, {
        status: 401,
      }),
    );
    resetMetrics();

    const res = mockRes();
    await mcpHttpHandler(mockReq(rpc('tools/list')), res);

    expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    const wwwAuth = res.setHeader.mock.calls.find(([name]) => name === 'WWW-Authenticate');
    expect(wwwAuth?.[1]).toContain('error="invalid_token"');
    expect(getMetrics().snapshot().authFailuresTotal).toMatchObject({ invalid_token: 1 });
  });

  it('does not ask for a new sign-in when Accounter itself fails', async () => {
    const failure = new UpstreamError('UPSTREAM_ERROR', 'Upstream responded with status 503', true, {
      status: 503,
    });
    lookUpMemberships.mockRejectedValueOnce(failure);

    const res = mockRes();
    await expect(mcpHttpHandler(mockReq(rpc('tools/list')), res)).rejects.toBe(failure);
    expect(res.writeHead).not.toHaveBeenCalledWith(401, expect.anything());
  });

  it('propagates infrastructure errors instead of returning a misleading 401', async () => {
    // An error without a token-validation code (e.g. a JWKS outage) must bubble
    // up so the request becomes a 5xx, not a 401.
    mockVerify.mockRejectedValue(new Error('jwks endpoint unreachable'));

    const res = mockRes();
    await expect(mcpHttpHandler(mockReq(rpc('tools/list')), res)).rejects.toThrow(
      'jwks endpoint unreachable',
    );
    expect(res.writeHead).not.toHaveBeenCalledWith(401, expect.anything());
  });
});

describe('dispatchMcpRequest — registry integration', () => {
  const auth = buildAuthContext(
    {
      subject: 'user-1',
      issuer: 'https://api.example.com',
      audience: 'aud',
      scopes: [],
      email: null,
      expiresAt: undefined,
      claims: { sub: 'user-1' },
    },
    [],
  );

  it('lists the tools in the order a model should read them, and hides the smoke tool', async () => {
    const response = (await dispatchMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { auth, correlationId: 'c', allowlist: [] },
    )) as JsonRpcSuccess;
    const names = (response.result as { tools: Array<{ name: string }> }).tools.map(t => t.name);
    // No write switch in this context, so the tool that changes data is not offered.
    expect(names).toEqual(['accounter_search', 'accounter_query', 'accounter_feedback']);
    expect(names).not.toContain(SMOKE_TOOL_NAME);
  });

  // Unadvertised, but still routable — the documented smoke test relies on it.
  it('still dispatches the smoke tool by name', async () => {
    const response = (await dispatchMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: SMOKE_TOOL_NAME, arguments: { message: 'hi' } } },
      { auth, correlationId: 'c', allowlist: [] },
    )) as JsonRpcSuccess;
    expect(response.result).toEqual({ content: [{ type: 'text', text: 'pong: hi' }], isError: false });
  });

  it('returns InvalidParams for an unknown tool name', async () => {
    const response = (await dispatchMcpRequest(
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nope' } },
      { auth, correlationId: 'c', allowlist: [] },
    )) as JsonRpcErrorResponse;
    expect(response.error.code).toBe(JsonRpcErrorCode.InvalidParams);
  });

  it('lists only allowlisted tools when the allowlist is non-empty', async () => {
    const response = (await dispatchMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { auth, correlationId: 'c', allowlist: ['accounter_query'] },
    )) as JsonRpcSuccess;
    const names = (response.result as { tools: Array<{ name: string }> }).tools.map(t => t.name);
    expect(names).toEqual(['accounter_query']);
  });

  it('reports an allowlisted-out tool as unknown on tools/call (no capability leak)', async () => {
    const response = (await dispatchMcpRequest(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'accounter_search', arguments: {} },
      },
      { auth, correlationId: 'c', allowlist: ['accounter_query'] },
    )) as JsonRpcErrorResponse;
    // Excluded tool is indistinguishable from a nonexistent one.
    expect(response.error.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(response.error.message).toContain('Unknown tool');
  });

  it('still dispatches the smoke tool even under a restrictive allowlist', async () => {
    const response = (await dispatchMcpRequest(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: SMOKE_TOOL_NAME, arguments: { message: 'hi' } },
      },
      { auth, correlationId: 'c', allowlist: ['accounter_query'] },
    )) as JsonRpcSuccess;
    expect(response.result).toEqual({ content: [{ type: 'text', text: 'pong: hi' }], isError: false });
  });
});

describe('hasBearerToken', () => {
  it('detects a bearer token (case-insensitive)', async () => {
    const { hasBearerToken } = await import('../handler.js');
    expect(hasBearerToken(mockReq('', { authorization: 'Bearer abc' }))).toBe(true);
    expect(hasBearerToken(mockReq('', { authorization: 'bearer abc' }))).toBe(true);
  });

  it('rejects a missing, empty, or non-bearer header', async () => {
    const { hasBearerToken } = await import('../handler.js');
    expect(hasBearerToken(mockReq('', {}))).toBe(false);
    expect(hasBearerToken(mockReq('', { authorization: 'Bearer ' }))).toBe(false);
    expect(hasBearerToken(mockReq('', { authorization: 'Basic xyz' }))).toBe(false);
  });
});

describe('describeInitializeParams', () => {
  /**
   * Not all of these are reachable through `parseMcpBody` today —
   * `asJsonRpcRequest` rejects a primitive or null `params` before dispatch, so
   * over the wire this narrows to object, array, or absent.
   *
   * The helper is total anyway, for two reasons: `params` is typed `unknown`, so
   * the compiler offers no guarantee here; and the parser's validation is
   * exactly the kind of upstream promise that quietly stops holding. A
   * malformed handshake has to produce a line rather than an exception — a
   * client sending something this server cannot parse is the event most worth
   * seeing, and throwing would lose it.
   */
  it('reads a well-formed handshake', () => {
    expect(
      describeInitializeParams({
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { roots: { listChanged: true }, sampling: {} },
        clientInfo: { name: 'claude-ai', version: '1.37937.1' },
      }),
    ).toEqual({
      clientName: 'claude-ai',
      clientVersion: '1.37937.1',
      requestedProtocolVersion: MCP_PROTOCOL_VERSION,
      servedProtocolVersion: MCP_PROTOCOL_VERSION,
      protocolVersionMismatch: false,
      clientCapabilities: ['roots', 'sampling'],
    });
  });

  it('flags a client asking for a revision this server does not implement', () => {
    const described = describeInitializeParams({ protocolVersion: '2099-01-01' });

    expect(described.requestedProtocolVersion).toBe('2099-01-01');
    expect(described.servedProtocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(described.protocolVersionMismatch).toBe(true);
  });

  // Absent is not mismatched — nothing was asked for, so there is nothing to
  // disagree with. Flagging it would make every bare handshake look like a
  // version conflict.
  it('does not flag a mismatch when no version was requested', () => {
    expect(describeInitializeParams({}).protocolVersionMismatch).toBe(false);
    expect(describeInitializeParams({}).requestedProtocolVersion).toBeNull();
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'initialize'],
    ['an array', [1, 2, 3]],
    ['a number', 42],
  ])('degrades to nulls for params that are %s', (_label, params) => {
    expect(describeInitializeParams(params)).toEqual({
      clientName: null,
      clientVersion: null,
      requestedProtocolVersion: null,
      servedProtocolVersion: MCP_PROTOCOL_VERSION,
      protocolVersionMismatch: false,
      clientCapabilities: [],
    });
  });

  it.each([
    ['clientInfo is a string', { clientInfo: 'claude' }],
    ['clientInfo is an array', { clientInfo: ['claude'] }],
    ['clientInfo is null', { clientInfo: null }],
    ['name is not a string', { clientInfo: { name: 7, version: {} } }],
    ['name is empty', { clientInfo: { name: '', version: '' } }],
  ])('tolerates a clientInfo where %s', (_label, params) => {
    const described = describeInitializeParams(params);

    expect(described.clientName).toBeNull();
    expect(described.clientVersion).toBeNull();
  });

  // The ellipsis counts towards the cap, so the emitted string never exceeds
  // MAX_CLIENT_LABEL_LENGTH. Asserted against the constant rather than a literal
  // so raising the cap cannot silently loosen the guarantee.
  it('clips an over-long client identifier to a hard cap', () => {
    const described = describeInitializeParams({
      clientInfo: { name: 'n'.repeat(500), version: 'v'.repeat(500) },
    });

    expect(described.clientName).toHaveLength(MAX_CLIENT_LABEL_LENGTH);
    expect(described.clientName!.endsWith('…')).toBe(true);
    expect(described.clientVersion).toHaveLength(MAX_CLIENT_LABEL_LENGTH);
  });

  it('leaves an identifier exactly at the cap untouched', () => {
    const exact = 'n'.repeat(MAX_CLIENT_LABEL_LENGTH);
    const described = describeInitializeParams({ clientInfo: { name: exact } });

    expect(described.clientName).toBe(exact);
    expect(described.clientName!.endsWith('…')).toBe(false);
  });

  // Deterministic ordering is what makes "the client started declaring a new
  // capability" visible by diffing two lines.
  it('reports capability names only, sorted', () => {
    expect(
      describeInitializeParams({ capabilities: { sampling: {}, elicitation: {}, roots: {} } })
        .clientCapabilities,
    ).toEqual(['elicitation', 'roots', 'sampling']);
  });
});

describe('initialize handshake logging', () => {
  const auth = buildAuthContext(PRINCIPAL, []);
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    // Scoped restore rather than `vi.restoreAllMocks()`, which would also drop
    // the module-level verifier/upstream mocks this file relies on.
    logSpy.mockRestore();
  });

  function handshakeLines(): Record<string, unknown>[] {
    return logSpy.mock.calls
      .map(call => JSON.parse(String(call[0])) as Record<string, unknown>)
      .filter(entry => entry.event === MCP_INITIALIZE_EVENT);
  }

  async function initialize(params?: unknown) {
    return dispatchMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize', ...(params !== undefined && { params }) },
      { auth, correlationId: 'corr-1', allowlist: [], writeToolsEnabled: false },
    );
  }

  it('emits exactly one line naming the client and the negotiated versions', async () => {
    await initialize({
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { roots: {} },
      clientInfo: { name: 'claude-ai', version: '1.37937.1' },
    });

    const lines = handshakeLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: MCP_INITIALIZE_EVENT,
      message: 'mcp initialize',
      clientName: 'claude-ai',
      clientVersion: '1.37937.1',
      requestedProtocolVersion: MCP_PROTOCOL_VERSION,
      servedProtocolVersion: MCP_PROTOCOL_VERSION,
      protocolVersionMismatch: false,
      clientCapabilities: ['roots'],
      userId: auth.userId,
      correlationId: 'corr-1',
    });
  });

  // Reaches `dispatchMcpRequest` directly, bypassing the parser that would
  // reject this shape — the point is that the log line survives a `params` the
  // helper cannot read, whatever route delivered it.
  it('still logs a handshake it could not parse', async () => {
    await initialize('not-an-object');

    expect(handshakeLines()).toHaveLength(1);
    expect(handshakeLines()[0]).toMatchObject({ clientName: null, protocolVersionMismatch: false });
  });

  // The canonical fields are spread last precisely so a client cannot overwrite
  // them; without that, `clientInfo` is an attacker-controlled way to attribute
  // a call to someone else.
  it('a client cannot overwrite the canonical fields', async () => {
    await initialize({
      clientInfo: { name: 'claude-ai', version: '1' },
      userId: 'somebody-else',
      event: 'tool_call',
      correlationId: 'forged',
    });

    expect(handshakeLines()[0]).toMatchObject({
      event: MCP_INITIALIZE_EVENT,
      userId: auth.userId,
      correlationId: 'corr-1',
    });
  });

  it('leaves the initialize response untouched', async () => {
    const res = (await initialize({ clientInfo: { name: 'claude-ai' } })) as JsonRpcSuccess;
    const result = res.result as Record<string, unknown>;

    expect(result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
  });

  // The sync entry point has no caller and no correlation id to log, and no
  // production call sites — so it stays silent, and its existing coverage of the
  // pure response shape is unaffected.
  it('does not log on the sync handleMcpBody path', () => {
    handleMcpBody(rpc('initialize'));

    expect(handshakeLines()).toHaveLength(0);
  });
});

describe('modern-era probe detection', () => {
  const auth = buildAuthContext(PRINCIPAL, []);
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    vi.restoreAllMocks();
  });

  function probes(): Record<string, unknown>[] {
    return logSpy.mock.calls
      .map(call => JSON.parse(String(call[0])) as Record<string, unknown>)
      .filter(entry => entry.event === MCP_MODERN_PROBE_EVENT);
  }

  async function dispatch(
    request: Record<string, unknown>,
    protocolVersionHeader?: string,
  ): Promise<JsonRpcResponse | null> {
    return dispatchMcpRequest({ jsonrpc: '2.0', id: 1, ...request } as never, {
      auth,
      correlationId: 'corr-1',
      allowlist: [],
      writeToolsEnabled: false,
      protocolVersionHeader,
    });
  }

  it('stays silent for an ordinary request', async () => {
    await dispatch({ method: 'tools/list' });

    expect(probes()).toEqual([]);
  });

  // The header is required by the revision we already implement, so it may be
  // on every call. Logging its presence would make this event mean "a request
  // happened" rather than "something changed".
  it('stays silent when the header agrees with what we serve', async () => {
    await dispatch({ method: 'tools/list' }, MCP_PROTOCOL_VERSION);

    expect(probes()).toEqual([]);
  });

  it('reports a header naming a revision we do not implement', async () => {
    await dispatch({ method: 'tools/list' }, '2026-07-28');

    expect(probes()).toHaveLength(1);
    expect(probes()[0]).toMatchObject({
      method: 'tools/list',
      protocolVersionHeader: '2026-07-28',
      servedProtocolVersion: MCP_PROTOCOL_VERSION,
      servedEra: 'legacy',
      correlationId: 'corr-1',
    });
  });

  it('reports per-request `_meta`, the marker of a modern request', async () => {
    await dispatch({
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'claude-ai', version: '1.40.0' },
          'io.modelcontextprotocol/clientCapabilities': { roots: {}, elicitation: {} },
        },
      },
    });

    expect(probes()[0]).toMatchObject({
      metaProtocolVersion: '2026-07-28',
      metaClientName: 'claude-ai',
      metaClientVersion: '1.40.0',
      metaClientCapabilities: ['elicitation', 'roots'],
    });
  });

  it('reports `server/discover`, and still answers method-not-found', async () => {
    const response = (await dispatch({ method: 'server/discover' })) as JsonRpcErrorResponse;

    expect(probes()[0]).toMatchObject({ method: 'server/discover', modernMethod: true });
    // Answering it would tell a dual-era client we are modern, and it would
    // stop falling back to the handshake that currently works.
    expect(response.error.code).toBe(JsonRpcErrorCode.MethodNotFound);
  });

  /**
   * The load-bearing assertion. Detection must be observation only: a dual-era
   * client decides our era from what we return, so a response that changes
   * because a probe was noticed would cause the very failure this warns about.
   */
  it('changes no response byte when a probe is detected', async () => {
    const quiet = await dispatch({ method: 'tools/list' });
    const probed = await dispatch(
      { method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } } },
      '2026-07-28',
    );

    expect(probes().length).toBeGreaterThan(0);
    expect(JSON.stringify(probed)).toBe(JSON.stringify(quiet));
  });

  it('survives junk in `_meta` rather than throwing', async () => {
    for (const params of [null, 'nope', [1, 2], { _meta: 'nope' }, { _meta: { 'io.modelcontextprotocol/clientInfo': 7 } }]) {
      await expect(dispatch({ method: 'tools/list', params })).resolves.toBeDefined();
    }
  });
});

describe('caller-supplied capability lists are bounded', () => {
  /**
   * Every field these two extractors read comes from the caller and is bounded
   * only by the 1 MB body cap, so an unbounded copy into a log line is
   * caller-controlled amplification. `clientName` and `clientVersion` were
   * clipped from the start; the capability *set* was not, in either extractor.
   */
  const many = (count: number): Record<string, unknown> =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`cap${String(i).padStart(3, '0')}`, {}]));

  it('caps the number of capability names on a handshake', () => {
    const { clientCapabilities } = describeInitializeParams({ capabilities: many(500) });

    expect(clientCapabilities).toHaveLength(MAX_LOGGED_CAPABILITIES + 1);
    // Silently short would read as a client declaring fewer capabilities.
    expect(clientCapabilities.at(-1)).toBe(`+${500 - MAX_LOGGED_CAPABILITIES} more`);
  });

  it('caps the number of capability names on a modern probe', () => {
    const probe = describeModernEraProbe(
      'tools/list',
      { _meta: { 'io.modelcontextprotocol/clientCapabilities': many(100) } },
      undefined,
    );

    expect(probe!.metaClientCapabilities).toHaveLength(MAX_LOGGED_CAPABILITIES + 1);
    expect(probe!.metaClientCapabilities.at(-1)).toBe(`+${100 - MAX_LOGGED_CAPABILITIES} more`);
  });

  it('clips an over-long capability name', () => {
    const { clientCapabilities } = describeInitializeParams({
      capabilities: { ['c'.repeat(500)]: {} },
    });

    expect(clientCapabilities[0]).toHaveLength(MAX_CLIENT_LABEL_LENGTH);
    expect(clientCapabilities[0]!.endsWith('…')).toBe(true);
  });

  it('leaves a normal capability set untouched and sorted', () => {
    const { clientCapabilities } = describeInitializeParams({
      capabilities: { sampling: {}, elicitation: {}, roots: {} },
    });

    expect(clientCapabilities).toEqual(['elicitation', 'roots', 'sampling']);
  });

  it('bounds the whole emitted line, not just the array', () => {
    const probe = describeModernEraProbe(
      'tools/list',
      {
        _meta: {
          'io.modelcontextprotocol/clientCapabilities': Object.fromEntries(
            Array.from({ length: 2000 }, (_, i) => [`${'x'.repeat(300)}${i}`, {}]),
          ),
        },
      },
      undefined,
    );

    // ~600KB of caller input; the log line must not scale with it.
    expect(JSON.stringify(probe).length).toBeLessThan(2_000);
  });
});
