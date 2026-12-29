import { describe, expect, it } from 'vitest';
import { preconnectHints } from '../../preconnect-hints.js';

/** The hints a build with these settings writes into its page. */
function hintsOf(env: Record<string, string>, mode = 'production'): unknown[] {
  const plugin = preconnectHints(env);
  (plugin.configResolved as (config: { mode: string }) => void)({ mode });
  return (plugin.transformIndexHtml as () => unknown[])();
}

const hint = (href: string, crossorigin: string) => ({
  tag: 'link',
  attrs: { rel: 'preconnect', href, crossorigin },
  injectTo: 'head-prepend',
});

describe('preconnectHints', () => {
  it('opens the connection to the API that requests with a session cookie use', () => {
    expect(hintsOf({ GRAPHQL_URL: '' })).toEqual([
      hint('https://api.accounter.tax', 'use-credentials'),
    ]);
    expect(hintsOf({ GRAPHQL_URL: '' }, 'staging')).toEqual([
      hint('https://api-staging.accounter.tax', 'use-credentials'),
    ]);
  });

  it('opens the one that requests without cookies use under dev auth', () => {
    expect(hintsOf({ GRAPHQL_URL: '', ALLOW_DEV_AUTH: '1' })).toEqual([
      hint('https://api.accounter.tax', ''),
    ]);
  });

  it('takes the origin of a configured API URL', () => {
    expect(hintsOf({ GRAPHQL_URL: 'http://localhost:4100/graphql' })).toEqual([
      hint('http://localhost:4100', 'use-credentials'),
    ]);
  });

  it('skips a relative API URL, which needs no connection of its own', () => {
    expect(hintsOf({ GRAPHQL_URL: '/graphql' })).toEqual([]);
  });
});
