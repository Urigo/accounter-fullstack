import { describe, expect, it } from 'vitest';
import type { InlineConfig, Plugin } from 'vite';
import storybook from '../../.storybook/main.js';
import { preconnectHints } from '../../preconnect-hints.js';
import { preloadRouteChunks } from '../../preload-route-chunks.js';
import { securityHeaders } from '../../security-headers.js';

type ViteFinal = (config: InlineConfig, options: never) => InlineConfig | Promise<InlineConfig>;

describe('Storybook config', () => {
  it("leaves out the plugins for the app's own page, which stop its build, and keeps the rest", async () => {
    const other: Plugin = { name: 'other' };
    const nested: Plugin[] = [{ name: 'nested' }];

    const { plugins, base } = await (storybook.viteFinal as ViteFinal)(
      {
        base: '/x/',
        plugins: [
          preloadRouteChunks([]),
          other,
          false,
          preconnectHints({}),
          nested,
          securityHeaders({}),
        ],
      },
      undefined as never,
    );

    expect(plugins).toEqual([other, false, nested]);
    expect(base).toBe('/x/');
  });
});
