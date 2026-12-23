import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../context.js';
import { completionFields, contextFields, createRequestLogger, log } from '../logger.js';

const ctx: RequestContext = {
  requestId: 'req-1',
  correlationId: 'corr-1',
  method: 'POST',
  route: '/mcp',
  startTimeMs: performance.now(),
};

describe('log', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes a single-line JSON entry to console.log for non-error levels', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    log('info', 'hello', { a: 1 });
    const entry = JSON.parse(spy.mock.calls[0][0] as string);
    expect(entry).toMatchObject({ level: 'info', message: 'hello', a: 1 });
    expect(typeof entry.timestamp).toBe('string');
  });

  it('routes error level to console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    log('error', 'boom');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('filters entries below MCP_LOG_LEVEL', () => {
    const debugSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubEnv('MCP_LOG_LEVEL', 'warn');
    try {
      log('info', 'hidden');
      log('debug', 'hidden too');
      log('warn', 'shown');
      expect(debugSpy).toHaveBeenCalledTimes(1);
      expect(JSON.parse(debugSpy.mock.calls[0][0] as string)).toMatchObject({
        level: 'warn',
        message: 'shown',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('does not throw on non-serializable fields, emitting a safe fallback', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() => log('info', 'with circular', { circular })).not.toThrow();
    const fallback = JSON.parse(errorSpy.mock.calls[0][0] as string);
    expect(fallback.message).toBe('failed to serialize log entry');
    expect(fallback.originalMessage).toBe('with circular');
  });
});

describe('createRequestLogger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('merges context fields into every entry', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger = createRequestLogger(ctx);
    logger.info('hello', { extra: true });

    const entry = JSON.parse(spy.mock.calls[0][0] as string);
    expect(entry).toMatchObject({
      requestId: 'req-1',
      correlationId: 'corr-1',
      method: 'POST',
      route: '/mcp',
      extra: true,
      message: 'hello',
      level: 'info',
    });
  });

  it('routes error entries to console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    createRequestLogger(ctx).error('boom');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('field helpers', () => {
  it('contextFields excludes timing internals', () => {
    expect(contextFields(ctx)).toEqual({
      requestId: 'req-1',
      correlationId: 'corr-1',
      method: 'POST',
      route: '/mcp',
    });
  });

  it('completionFields includes status and latency', () => {
    const fields = completionFields(ctx, 200);
    expect(fields.status).toBe(200);
    expect(fields.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('completionFields merges disconnect/uptime extras when provided', () => {
    const fields = completionFields(ctx, 499, {
      responseCompleted: false,
      aborted: true,
      uptimeSeconds: 12,
    });
    expect(fields).toMatchObject({
      status: 499,
      responseCompleted: false,
      aborted: true,
      uptimeSeconds: 12,
    });
  });

  it('completionFields keeps canonical status/latency even if extra tries to override them', () => {
    // `extra` is spread first, so a stray `status`/`latencyMs` cannot corrupt
    // the completion log. (Cast past the typed shape to simulate a bad caller.)
    const fields = completionFields(ctx, 200, {
      status: 500,
      latencyMs: -1,
    } as unknown as Parameters<typeof completionFields>[2]);
    expect(fields.status).toBe(200);
    expect(fields.latencyMs).toBeGreaterThanOrEqual(0);
  });
});
