import type { RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_PATHS, isAppPath, redirectsFile } from '../../app-paths.js';

/** The first segment of every address in the route table. */
function firstSegments(table: RouteObject[], parent = ''): Set<string> {
  const found = new Set<string>();
  for (const route of table) {
    const own = route.path ?? '';
    const full = own.startsWith('/') ? own : `${parent}/${own}`.replaceAll(/\/+/g, '/');
    const first = full.split('/')[1];
    if (first && first !== '*') {
      found.add(first);
    }
    for (const segment of firstSegments(route.children ?? [], full)) {
      found.add(segment);
    }
  }
  return found;
}

/** The route table of a build with one way of signing in. */
async function segmentsOfBuild(env: Record<string, string>): Promise<Set<string>> {
  vi.resetModules();
  for (const name of ['VITE_AUTH_SESSIONS', 'VITE_DEV_AUTH']) {
    vi.stubEnv(name, env[name] ?? '');
  }
  const { routes } = await import('../router/config.js');
  return firstSegments(routes);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the addresses the host serves the app at', () => {
  it('are those of the route table, however people sign in, without the landing page', async () => {
    const routed = new Set([
      ...(await segmentsOfBuild({})),
      ...(await segmentsOfBuild({ VITE_AUTH_SESSIONS: '1' })),
      ...(await segmentsOfBuild({ VITE_DEV_AUTH: '1' })),
    ]);
    expect(routed.delete('en')).toBe(true);
    expect([...APP_PATHS]).toEqual([...routed].sort());
  });

  it('are answered with the app page, with and without more after them', () => {
    const lines = redirectsFile().trimEnd().split('\n');
    expect(lines).toContain('/charges /app 200');
    expect(lines).toContain('/charges/* /app 200');
    // Cloudflare Pages ignores every rule with a `*` after the first 100.
    expect(lines.filter(line => line.includes('*')).length).toBeLessThanOrEqual(100);
  });

  it('match by the whole first segment', () => {
    expect(isAppPath('/charges')).toBe(true);
    expect(isAppPath('/charges/abc')).toBe(true);
    expect(isAppPath('/chargesx')).toBe(false);
    expect(isAppPath('/')).toBe(false);
    expect(isAppPath('/en')).toBe(false);
  });
});
