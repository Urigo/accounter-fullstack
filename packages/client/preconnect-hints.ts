import type { Plugin } from 'vite';
import { graphqlUrlFor } from './src/helpers/graphql-url.js';

/**
 * The origins a cold load talks to before anything else: the GraphQL API and, outside dev auth,
 * Auth0 (the token request). Both are other hosts, so without a hint the browser starts the DNS
 * lookup, TCP and TLS handshakes only when the first request to each is made, after the app's code
 * has downloaded and run. A `preconnect` in `index.html` starts them while that code downloads.
 *
 * `env` holds the build variables (`build-env.ts`), before Vite renames them.
 */
export function preconnectOrigins(env: Record<string, string | undefined>, mode: string): string[] {
  const origins = new Set<string>();
  const add = (url: string): void => {
    try {
      origins.add(new URL(url).origin);
    } catch {
      // Not an absolute URL (a same-origin path): there is nothing to connect to in advance.
    }
  };
  add(graphqlUrlFor(env.GRAPHQL_URL, mode));
  const auth0Domain = env.AUTH0_DOMAIN?.trim();
  if (env.ALLOW_DEV_AUTH !== '1' && auth0Domain) {
    add(auth0Domain.includes('://') ? auth0Domain : `https://${auth0Domain}`);
  }
  return [...origins];
}

/**
 * Adds a `<link rel="preconnect">` per origin of {@link preconnectOrigins} to `index.html`.
 * `crossorigin`: the API's requests and Auth0's token request are CORS requests without
 * credentials, and a connection opened for one mode is not reused for the other.
 */
export function preconnectHints(env: Record<string, string | undefined> = process.env): Plugin {
  let mode = 'production';
  return {
    name: 'accounter:preconnect-hints',
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml() {
      return preconnectOrigins(env, mode).map(href => ({
        tag: 'link',
        attrs: { rel: 'preconnect', href, crossorigin: '' },
        injectTo: 'head-prepend' as const,
      }));
    },
  };
}
