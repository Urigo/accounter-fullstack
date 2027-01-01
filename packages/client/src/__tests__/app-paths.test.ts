import type { RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';
import { APP_PATHS, isAppPath, redirectsFile } from '../../app-paths.js';
import { TOPIC_IDS } from '../components/landing/public-pages.js';
import { routes } from '../router/config.js';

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

describe('the addresses the host serves the app at', () => {
  it('are those of the route table, without the public pages', () => {
    const routed = firstSegments(routes);
    for (const segment of ['en', ...TOPIC_IDS]) {
      expect(routed.delete(segment), segment).toBe(true);
    }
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
