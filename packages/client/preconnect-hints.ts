import type { Plugin } from 'vite';
import { apiOrigin, auth0Origin, usesOwnSessions, type BuildEnv } from './outside-origins.js';

/**
 * The origins a cold load talks to before anything else: the GraphQL API and, where Auth0 signs
 * people in, Auth0 (the token request). Both are other hosts, so without a hint the browser starts
 * the DNS lookup, TCP and TLS handshakes only when the first request to each is made, after the
 * app's code has downloaded and run. A `preconnect` in `index.html` starts them while that code
 * downloads.
 */
export function preconnectOrigins(env: BuildEnv, mode: string): string[] {
  const origins = [apiOrigin(env, mode), usesOwnSessions(env) ? null : auth0Origin(env)];
  return origins.filter(origin => origin !== null);
}

/**
 * Adds a `<link rel="preconnect">` per origin of {@link preconnectOrigins} to `index.html`.
 * `crossorigin` says whether the requests carry cookies: they do with Accounter's own sessions, and
 * neither the API's requests nor Auth0's do otherwise. A connection opened for one kind is not
 * reused for the other.
 */
export function preconnectHints(env: BuildEnv = process.env): Plugin {
  let mode = 'production';
  return {
    name: 'accounter:preconnect-hints',
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml() {
      const crossorigin = usesOwnSessions(env) ? 'use-credentials' : '';
      return preconnectOrigins(env, mode).map(href => ({
        tag: 'link',
        attrs: { rel: 'preconnect', href, crossorigin },
        injectTo: 'head-prepend' as const,
      }));
    },
  };
}
