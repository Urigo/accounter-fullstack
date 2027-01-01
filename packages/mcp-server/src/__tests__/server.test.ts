import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTECTED_RESOURCE_METADATA_PATH, protectedResourceMetadataPath } from '../oauth/metadata.js';

// Silence structured log output during server tests.
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});

const {
  routes,
  sendJson,
  requestHandler,
  getDeployRelease,
  getServiceVersion,
  createShutdownHandler,
  normalizeRoutePath,
  SERVICE_NAME,
} = await import('../server.js');

function mockRes(): ServerResponse & {
  writeHead: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
} {
  return {
    writeHead: vi.fn(),
    end: vi.fn(),
    setHeader: vi.fn(),
    once: vi.fn(),
    statusCode: 200,
    headersSent: false,
  } as unknown as ServerResponse & {
    writeHead: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    setHeader: ReturnType<typeof vi.fn>;
    once: ReturnType<typeof vi.fn>;
  };
}

function mockReq(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return { headers: {}, method: 'GET', url: '/', ...overrides } as unknown as IncomingMessage;
}

describe('sendJson', () => {
  it('writes status code and JSON body', () => {
    const res = mockRes();
    sendJson(res, 201, { id: 'abc' });
    expect(res.writeHead).toHaveBeenCalledWith(201, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith('{"id":"abc"}');
  });
});

describe('getServiceVersion', () => {
  it('returns the package version', () => {
    expect(getServiceVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('getDeployRelease', () => {
  it('prefers RELEASE, falls back to RENDER_GIT_COMMIT, and ignores blanks', () => {
    vi.stubEnv('RELEASE', 'v1.2.3');
    vi.stubEnv('RENDER_GIT_COMMIT', 'abc123');
    try {
      expect(getDeployRelease()).toBe('v1.2.3');
      vi.stubEnv('RELEASE', '');
      expect(getDeployRelease()).toBe('abc123');
      vi.stubEnv('RENDER_GIT_COMMIT', '');
      expect(getDeployRelease()).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('GET /health', () => {
  it('returns 200 with status, service, and version', async () => {
    const res = mockRes();
    await requestHandler(mockReq({ method: 'GET', url: '/health' }), res);

    expect(res.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json' });
    const body = JSON.parse(res.end.mock.calls[0][0] as string);
    expect(body.status).toBe('ok');
    expect(body.service).toBe(SERVICE_NAME);
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof body.uptimeSeconds).toBe('number');
  });

  it('includes the deploy release in health when configured', async () => {
    vi.stubEnv('RELEASE', 'v1.2.3');
    try {
      const res = mockRes();
      await requestHandler(mockReq({ method: 'GET', url: '/health' }), res);
      const body = JSON.parse(res.end.mock.calls[0][0] as string);
      expect(body.release).toBe('v1.2.3');
    } finally {
      vi.unstubAllEnvs();
    }

    vi.stubEnv('RELEASE', '');
    vi.stubEnv('RENDER_GIT_COMMIT', '');
    try {
      const res = mockRes();
      await requestHandler(mockReq({ method: 'GET', url: '/health' }), res);
      const body = JSON.parse(res.end.mock.calls[0][0] as string);
      expect(body).not.toHaveProperty('release');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('is registered under GET routes', () => {
    expect(typeof routes.GET['/health']).toBe('function');
  });
});

describe('GET /.well-known/oauth-protected-resource', () => {
  async function getMetadata(url: string) {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com/');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();

    const res = mockRes();
    await requestHandler(mockReq({ method: 'GET', url }), res);

    vi.unstubAllEnvs();
    resetEnvCache();
    return res;
  }

  it.each([
    ['at the root path', PROTECTED_RESOURCE_METADATA_PATH],
    ['at the RFC 9728 path-suffixed route', protectedResourceMetadataPath()],
  ])('returns the config-driven metadata document %s', async (_where, url) => {
    const res = await getMetadata(url);

    expect(res.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json' });
    expect(JSON.parse(res.end.mock.calls.at(-1)?.[0] as string)).toEqual({
      resource: 'https://mcp.example.com/mcp',
      authorization_servers: ['https://api.example.com'],
      scopes_supported: ['accounter:read', 'accounter:write'],
      bearer_methods_supported: ['header'],
    });
  });
});

describe('MCP kill-switch (MCP_ENABLED=0)', () => {
  async function withMcpDisabled(run: () => Promise<void>) {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    vi.stubEnv('MCP_ENABLED', '0');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();
    try {
      await run();
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
  }

  it('serves health but 404s the MCP transport and its metadata route', async () => {
    await withMcpDisabled(async () => {
      const health = mockRes();
      await requestHandler(mockReq({ method: 'GET', url: '/health' }), health);
      expect(health.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json' });

      const mcpGet = mockRes();
      await requestHandler(mockReq({ method: 'GET', url: '/mcp' }), mcpGet);
      expect(mcpGet.writeHead).toHaveBeenCalledWith(404, { 'Content-Type': 'application/json' });

      const mcpPost = mockRes();
      await requestHandler(mockReq({ method: 'POST', url: '/mcp' }), mcpPost);
      expect(mcpPost.writeHead).toHaveBeenCalledWith(404, { 'Content-Type': 'application/json' });

      for (const metadataRoute of [
        PROTECTED_RESOURCE_METADATA_PATH,
        protectedResourceMetadataPath(),
      ]) {
        const meta = mockRes();
        await requestHandler(mockReq({ method: 'GET', url: metadataRoute }), meta);
        expect(meta.writeHead).toHaveBeenCalledWith(404, { 'Content-Type': 'application/json' });
      }
    });
  });
});

describe('normalizeRoutePath', () => {
  it('strips a trailing slash so /mcp/ routes as /mcp', () => {
    expect(normalizeRoutePath('/mcp/')).toBe('/mcp');
  });

  it('collapses repeated trailing slashes', () => {
    expect(normalizeRoutePath('/mcp///')).toBe('/mcp');
  });

  it('leaves a canonical path untouched', () => {
    expect(normalizeRoutePath('/mcp')).toBe('/mcp');
    expect(normalizeRoutePath('/health')).toBe('/health');
  });

  it('preserves the root path', () => {
    expect(normalizeRoutePath('/')).toBe('/');
  });
});

describe('trailing-slash tolerance on the MCP route', () => {
  async function withMcpEnv(run: () => Promise<void>) {
    vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
    vi.stubEnv('AUTH_PUBLIC_URL', 'https://api.example.com');
    vi.stubEnv('MCP_SERVER_SECRET', 'a-secret-of-at-least-32-characters');
    vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();
    try {
      await run();
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
  }

  it('routes GET /mcp/ to the same 405 as GET /mcp (not a 404)', async () => {
    await withMcpEnv(async () => {
      const res = mockRes();
      await requestHandler(mockReq({ method: 'GET', url: '/mcp/' }), res);
      expect(res.writeHead).toHaveBeenCalledWith(405, {
        'Content-Type': 'application/json',
        Allow: 'POST',
      });
    });
  });

  it('lets POST /mcp/ reach the auth layer (401), not a silent 404', async () => {
    await withMcpEnv(async () => {
      const res = mockRes();
      // No Authorization header → the MCP handler must challenge with 401.
      // A 404 here would mean the trailing slash never reached auth.
      await requestHandler(mockReq({ method: 'POST', url: '/mcp/' }), res);
      expect(res.writeHead).toHaveBeenCalledWith(401, { 'Content-Type': 'application/json' });
    });
  });
});

describe('requestHandler routing', () => {
  it('returns 404 for unknown paths', async () => {
    const res = mockRes();
    await requestHandler(mockReq({ method: 'GET', url: '/nope' }), res);
    expect(res.writeHead).toHaveBeenCalledWith(404, { 'Content-Type': 'application/json' });
    expect(res.end).toHaveBeenCalledWith('{"error":"Not found"}');
  });

  it('sets an X-Correlation-Id response header', async () => {
    const res = mockRes();
    await requestHandler(mockReq({ method: 'GET', url: '/health' }), res);
    const call = res.setHeader.mock.calls.find(([name]) => name === 'X-Correlation-Id');
    expect(call).toBeDefined();
    expect(typeof call?.[1]).toBe('string');
  });

  it('reuses an inbound correlation id', async () => {
    const res = mockRes();
    await requestHandler(
      mockReq({ method: 'GET', url: '/health', headers: { 'x-correlation-id': 'trace-123' } }),
      res,
    );
    expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-Id', 'trace-123');
  });

  it('returns 404 for unsupported methods on a known path', async () => {
    const res = mockRes();
    await requestHandler(mockReq({ method: 'POST', url: '/health' }), res);
    expect(res.writeHead).toHaveBeenCalledWith(404, { 'Content-Type': 'application/json' });
  });

  it('returns 500 when a handler throws', async () => {
    const res = mockRes();
    const throwingReq = mockReq({ method: 'GET', url: '/health' });
    // Force sendJson's first write to throw by making writeHead throw once.
    (res.writeHead as ReturnType<typeof vi.fn>)
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockImplementation(() => {});
    await requestHandler(throwingReq, res);
    // Second writeHead call is the 500 fallback.
    expect(res.writeHead).toHaveBeenLastCalledWith(500, { 'Content-Type': 'application/json' });
  });
});

describe('createShutdownHandler', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('closes the server and exits 0 on clean shutdown', async () => {
    const exit = vi.fn();
    const server = {
      close: vi.fn((cb: (err?: Error) => void) => cb()),
    } as unknown as Server;

    const handler = createShutdownHandler({ server, exit, graceMs: 1000 });
    handler('SIGTERM');

    expect(server.close).toHaveBeenCalledTimes(1);
    // Exit is deferred until telemetry has flushed (a resolved no-op when OTEL
    // is disabled), so it lands on a later microtask.
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it('closes idle keep-alive connections to avoid stalling shutdown', () => {
    const exit = vi.fn();
    const closeIdleConnections = vi.fn();
    const server = {
      close: vi.fn((cb: (err?: Error) => void) => cb()),
      closeIdleConnections,
    } as unknown as Server;

    const handler = createShutdownHandler({ server, exit, graceMs: 1000 });
    handler('SIGTERM');

    expect(closeIdleConnections).toHaveBeenCalledTimes(1);
  });

  it('exits 1 when close reports an error', async () => {
    const exit = vi.fn();
    const server = {
      close: vi.fn((cb: (err?: Error) => void) => cb(new Error('close failed'))),
    } as unknown as Server;

    const handler = createShutdownHandler({ server, exit, graceMs: 1000 });
    handler('SIGINT');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });

  it('ignores repeated signals (idempotent)', () => {
    const exit = vi.fn();
    const close = vi.fn((_cb: (err?: Error) => void) => {
      /* never calls back */
    });
    const server = { close } as unknown as Server;

    const handler = createShutdownHandler({ server, exit, graceMs: 1000 });
    handler('SIGTERM');
    handler('SIGTERM');

    expect(close).toHaveBeenCalledTimes(1);
  });

  it('tags shutdown logs with the process pid', async () => {
    const exit = vi.fn();
    const server = {
      close: vi.fn((cb: (err?: Error) => void) => cb()),
    } as unknown as Server;

    const handler = createShutdownHandler({ server, exit, graceMs: 1000 });
    handler('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));

    const entries = (console.log as ReturnType<typeof vi.fn>).mock.calls
      .map(([line]) => {
        try {
          return JSON.parse(line as string) as {
            message?: string;
            pid?: number;
          };
        } catch {
          return {};
        }
      })
      .filter(entry => entry.pid !== undefined);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ message: 'shutdown signal received', pid: process.pid }),
        expect.objectContaining({ message: 'shutdown complete', pid: process.pid }),
      ]),
    );
  });
});
