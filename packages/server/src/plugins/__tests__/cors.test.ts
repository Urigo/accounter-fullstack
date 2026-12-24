import { createSchema, createYoga } from 'graphql-yoga';
import { describe, expect, it } from 'vitest';
import { CORS_PREFLIGHT_MAX_AGE_SECONDS, corsOptionsFor } from '../cors.js';

const WEB_APP = 'https://www.accounter.tax';
const ELSEWHERE = 'https://evil.example';

const server = createYoga({
  schema: createSchema({
    typeDefs: 'type Query { ok: Boolean }',
    resolvers: { Query: { ok: () => true } },
  }),
  cors: corsOptionsFor(new Set([WEB_APP])),
  logging: false,
});

const preflight = (origin: string, headers = 'authorization,content-type,x-business-scope') =>
  server.fetch('http://localhost/graphql', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': headers,
    },
  });

const post = (origin: string) =>
  server.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ ok }' }),
  });

describe('CORS', () => {
  it('lets the browser cache a preflight', async () => {
    const { headers } = await preflight(WEB_APP);
    expect(headers.get('access-control-max-age')).toBe(String(CORS_PREFLIGHT_MAX_AGE_SECONDS));
    expect(headers.get('access-control-allow-methods')).toBe('GET, POST');
  });

  it('takes cookies from our own pages', async () => {
    const { headers } = await preflight(WEB_APP);
    expect(headers.get('access-control-allow-origin')).toBe(WEB_APP);
    expect(headers.get('access-control-allow-headers')).toBe(
      'authorization,content-type,x-business-scope',
    );
    expect(headers.get('access-control-allow-credentials')).toBe('true');

    const response = await post(WEB_APP);
    expect(response.headers.get('access-control-allow-origin')).toBe(WEB_APP);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(await response.json()).toEqual({ data: { ok: true } });
  });

  it('answers other sites, which come with a token of their own, but never takes cookies', async () => {
    for (const response of [await preflight(ELSEWHERE), await post(ELSEWHERE)]) {
      expect(response.headers.get('access-control-allow-origin')).toBe(ELSEWHERE);
      expect(response.headers.get('access-control-allow-credentials')).not.toBe('true');
    }
  });
});
