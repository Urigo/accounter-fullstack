import type { Plugin } from 'vite';
import { apiOrigin, type BuildEnv } from './outside-origins.js';

/**
 * Adds a `<link rel="preconnect">` to `index.html` for the GraphQL API, which a cold load talks to
 * before anything else. It is another host, so without the hint the browser starts the DNS lookup,
 * TCP and TLS handshakes only when the first request is made, after the app's code has downloaded
 * and run. With it they start while that code downloads.
 *
 * `crossorigin` says whether the requests carry cookies, which they do in every build that signs
 * people in: a connection opened for one kind is not reused for the other.
 */
export function preconnectHints(env: BuildEnv = process.env): Plugin {
  let mode = 'production';
  return {
    name: 'accounter:preconnect-hints',
    configResolved(config) {
      mode = config.mode;
    },
    transformIndexHtml() {
      const href = apiOrigin(env, mode);
      const crossorigin = env.ALLOW_DEV_AUTH === '1' ? '' : 'use-credentials';
      return href
        ? [
            {
              tag: 'link',
              attrs: { rel: 'preconnect', href, crossorigin },
              injectTo: 'head-prepend',
            },
          ]
        : [];
    },
  };
}
