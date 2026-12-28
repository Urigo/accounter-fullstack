import { describe, expect, it } from 'vitest';
import { preconnectHints, preconnectOrigins } from '../../preconnect-hints.js';

describe('preconnectOrigins', () => {
  it('connects to the API and Auth0 in production', () => {
    expect(preconnectOrigins({ AUTH0_DOMAIN: 'tenant.auth0.example' }, 'production')).toEqual([
      'https://accounter.onrender.com',
      'https://tenant.auth0.example',
    ]);
  });

  it('takes the origin of a configured API URL', () => {
    expect(
      preconnectOrigins({ GRAPHQL_URL: 'http://localhost:4100/graphql' }, 'production'),
    ).toEqual(['http://localhost:4100']);
  });

  it('keeps a scheme already on the Auth0 domain', () => {
    expect(
      preconnectOrigins({ AUTH0_DOMAIN: 'https://tenant.auth0.example/' }, 'development'),
    ).toEqual(['http://localhost:4000', 'https://tenant.auth0.example']);
  });

  it('leaves Auth0 out under dev auth, which never asks it for a token', () => {
    expect(
      preconnectOrigins({ AUTH0_DOMAIN: 'tenant.auth0.example', ALLOW_DEV_AUTH: '1' }, 'production'),
    ).toEqual(['https://accounter.onrender.com']);
  });

  it("leaves Auth0 out with Accounter's own sessions, where few still need it", () => {
    expect(
      preconnectOrigins({ AUTH0_DOMAIN: 'tenant.auth0.example', AUTH_SESSIONS: '1' }, 'production'),
    ).toEqual(['https://accounter.onrender.com']);
  });

  it('skips a relative API URL, which needs no connection of its own', () => {
    expect(preconnectOrigins({ GRAPHQL_URL: '/graphql' }, 'production')).toEqual([]);
  });
});

describe('preconnectHints', () => {
  it('adds one crossorigin preconnect link per origin to the head, for the resolved mode', () => {
    const plugin = preconnectHints({ GRAPHQL_URL: '', AUTH0_DOMAIN: 'tenant.auth0.example' });
    (plugin.configResolved as (config: { mode: string }) => void)({ mode: 'staging' });
    const tags = (plugin.transformIndexHtml as () => unknown[])();

    expect(tags).toEqual([
      {
        tag: 'link',
        attrs: { rel: 'preconnect', href: 'https://accounter-staging.onrender.com', crossorigin: '' },
        injectTo: 'head-prepend',
      },
      {
        tag: 'link',
        attrs: { rel: 'preconnect', href: 'https://tenant.auth0.example', crossorigin: '' },
        injectTo: 'head-prepend',
      },
    ]);
  });

  it('opens the connection that requests with a session cookie use', () => {
    const plugin = preconnectHints({ GRAPHQL_URL: '', AUTH_SESSIONS: '1' });

    expect((plugin.transformIndexHtml as () => unknown[])()).toEqual([
      {
        tag: 'link',
        attrs: {
          rel: 'preconnect',
          href: 'https://accounter.onrender.com',
          crossorigin: 'use-credentials',
        },
        injectTo: 'head-prepend',
      },
    ]);
  });
});
