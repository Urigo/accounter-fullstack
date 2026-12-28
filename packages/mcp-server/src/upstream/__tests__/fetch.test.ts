import { describe, expect, it, vi } from 'vitest';
import { MCP_SERVER_SECRET_HEADER, upstreamFetch } from '../fetch.js';

const accounterAuth = {
  issuerUrl: 'https://api.example.com',
  jwksUrl: 'https://api.example.com/oauth/jwks',
  serverSecret: 'a-secret-of-at-least-32-characters',
};
const URL = 'https://api.example.com/graphql';

function send(config: Parameters<typeof upstreamFetch>[0], init: RequestInit) {
  const fetchImpl = vi.fn(async () => new Response());
  void upstreamFetch(config, fetchImpl as unknown as typeof fetch)(URL, init);
  const [url, sent] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
  return { url, sent, headers: new Headers(sent.headers) };
}

describe('upstreamFetch', () => {
  it('adds the server secret to what the caller sends, and never follows a redirect with it', () => {
    const { url, sent, headers } = send(
      { accounterAuth, localDevAuth: null },
      { method: 'POST', body: '{}', headers: { Authorization: 'Bearer token' } },
    );

    expect(url).toBe(URL);
    expect(headers.get(MCP_SERVER_SECRET_HEADER)).toBe(accounterAuth.serverSecret);
    expect(headers.get('authorization')).toBe('Bearer token');
    expect(sent).toMatchObject({ method: 'POST', body: '{}', redirect: 'error' });
  });

  it('adds nothing while people sign in at Auth0 only', () => {
    const { headers } = send(
      { accounterAuth: null, localDevAuth: null },
      { headers: { Authorization: 'Bearer token' } },
    );
    expect([...headers.keys()]).toEqual(['authorization']);
  });

  it('sends the user to act as, and no secret, in local dev-auth mode', () => {
    const { headers } = send(
      { accounterAuth, localDevAuth: { userId: 'user-1' } },
      { headers: { Authorization: 'Bearer token' } },
    );
    expect(Object.fromEntries(headers)).toEqual({ 'x-dev-auth': 'user-1' });
  });
});
