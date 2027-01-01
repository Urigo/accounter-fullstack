import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { report } from '../../../../auth/http.js';
import { setLogWriter } from '../../../../observability/log.js';
import type { Environment } from '../../../../shared/types/index.js';
import { GoogleSignInProvider } from '../google-sign-in.provider.js';

/** Signing in with Google against a server that stands in for it, over real HTTP. */

const CLIENT_ID = 'google-client';
const STATE = 'the-state-of-this-sign-in';

let google: Server;
let issuer: string;
let privateKey: CryptoKey;
let publicJwks: { keys: object[] };
/** What the next token says about the person, and what was sent to get it. */
let person: Record<string, unknown>;
let tokenRequest: URLSearchParams | null;
/** What the code is refused with, when it is. */
let tokenRefusal: Record<string, unknown> | null;
let isDown: boolean;

async function answer(request: IncomingMessage, response: ServerResponse) {
  const send = (body: unknown, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  if (isDown) {
    return send({ error: 'down' }, 503);
  }
  switch (request.url) {
    case '/.well-known/openid-configuration':
      return send({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    case '/keys':
      return send(publicJwks);
    case '/token': {
      const chunks: Buffer[] = [];
      for await (const chunk of request) {
        chunks.push(chunk as Buffer);
      }
      tokenRequest = new URLSearchParams(Buffer.concat(chunks).toString());
      if (tokenRefusal) {
        return send(tokenRefusal, 401);
      }
      const idToken = await new SignJWT(person)
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(issuer)
        .setAudience(CLIENT_ID)
        .setIssuedAt()
        .setExpirationTime('5 minutes')
        .sign(privateKey);
      return send({
        access_token: 'unused',
        token_type: 'Bearer',
        expires_in: 300,
        id_token: idToken,
      });
    }
    default:
      return send({ error: 'not found' }, 404);
  }
}

beforeAll(async () => {
  const keys = await generateKeyPair('RS256');
  privateKey = keys.privateKey;
  const jwk = await exportJWK(keys.publicKey);
  publicJwks = {
    keys: [{ ...jwk, kid: 'test', alg: 'RS256', use: 'sig', x: await calculateJwkThumbprint(jwk) }],
  };
  google = createServer((request, response) => void answer(request, response));
  await new Promise<void>(resolve => google.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(google.address() as AddressInfo).port}`;
});

afterAll(() => new Promise(resolve => google.close(resolve)));

beforeEach(() => {
  isDown = false;
  tokenRequest = null;
  tokenRefusal = null;
  person = {
    sub: '1234567890',
    email: 'Ada@Gmail.com',
    email_verified: true,
    name: 'Ada Lovelace',
  };
});

const createProvider = () =>
  new GoogleSignInProvider(
    {
      signIn: {
        publicUrl: 'https://api.example.com',
        google: { clientId: CLIENT_ID, clientSecret: 'google-secret' },
      },
    } as Environment,
    issuer,
  );

/** Goes to Google and back, as a browser does. `change` alters what this server remembered. */
async function signIn(change: { nonce?: string; codeVerifier?: string; query?: string } = {}) {
  const provider = createProvider();
  const { url, nonce, codeVerifier } = await provider.start(STATE);
  person['nonce'] = nonce;
  const profile = await provider.finish({
    query: `?code=the-code&state=${STATE}&iss=${encodeURIComponent(issuer)}`,
    state: STATE,
    nonce,
    codeVerifier,
    ...change,
  });
  return { url: new URL(url), profile };
}

/** What the server's log says about a sign-in that Google refuses. */
async function loggedRefusal(change?: Parameters<typeof signIn>[0]) {
  const refusal = await signIn(change).catch((error: unknown) => error);
  const lines: string[] = [];
  setLogWriter(line => void lines.push(line));
  try {
    report(refusal, { client: { ipAddress: '192.0.2.1', userAgent: null }, session: null });
  } finally {
    setLogWriter();
  }
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]) as Record<string, unknown>;
}

describe('GoogleSignInProvider', () => {
  it('sends the browser to Google with PKCE, a nonce and our callback', async () => {
    const { url } = await signIn();
    expect(url.origin).toBe(issuer);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      response_type: 'code',
      redirect_uri: 'https://api.example.com/auth/google/callback',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      code_challenge: expect.stringMatching(/^[\w-]{43}$/),
      nonce: expect.any(String),
      state: STATE,
      prompt: 'select_account',
    });
  });

  it('trades the code for who signed in', async () => {
    const { profile } = await signIn();
    expect(profile).toEqual({
      subject: '1234567890',
      email: 'ada@gmail.com',
      displayName: 'Ada Lovelace',
      vouchesForEmail: true,
    });
    expect(Object.fromEntries(tokenRequest!)).toMatchObject({
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: 'https://api.example.com/auth/google/callback',
      code_verifier: expect.any(String),
    });
  });

  it.each([
    ['a Gmail address', { email: 'ada@gmail.com' }, true],
    ['an address on Google Workspace', { email: 'ada@acme.example', hd: 'acme.example' }, true],
    ['an address Google only confirmed once', { email: 'ada@acme.example' }, false],
    ['a domain that only looks like Gmail', { email: 'ada@gmail.com.evil.example' }, false],
  ])('knows whether Google runs the mailbox: %s', async (_, claims, vouches) => {
    Object.assign(person, claims);
    const { profile } = await signIn();
    expect(profile.vouchesForEmail).toBe(vouches);
  });

  it.each([
    ['the answer belongs to another sign-in', { nonce: 'another' }, 'GOOGLE_FAILED'],
    ['the state is not ours', { query: '?code=the-code&state=another' }, 'GOOGLE_FAILED'],
    ['Google reports a problem', { query: `?error=server_error&state=${STATE}` }, 'GOOGLE_FAILED'],
  ])('refuses when %s', async (_, change, code) => {
    await expect(signIn(change)).rejects.toMatchObject({ code });
  });

  it('logs why Google refused the code, and nothing else of the answer', async () => {
    tokenRefusal = {
      error: 'invalid_client',
      error_description: 'The provided client secret is invalid.',
      access_token: 'not-for-the-log',
    };
    expect(await loggedRefusal()).toMatchObject({
      level: 'warn',
      msg: 'sign-in-refused',
      code: 'GOOGLE_FAILED',
      ipAddress: '192.0.2.1',
      error: {
        message:
          'Google answered with status 401, invalid_client: The provided client secret is invalid.',
      },
    });
    expect(JSON.stringify(await loggedRefusal())).not.toMatch(/not-for-the-log|the-code/);
  });

  it('logs with what Google sent the browser back, and nothing else of the address', async () => {
    const query = `?error=server_error&error_description=Try+later&state=${STATE}&hd=acme.example`;
    const logged = await loggedRefusal({ query });
    expect(logged).toMatchObject({
      msg: 'sign-in-refused',
      code: 'GOOGLE_FAILED',
      error: { message: 'Google sent the browser back with server_error: Try later' },
    });
    expect(JSON.stringify(logged)).not.toMatch(/the-state|acme/);
  });

  it('logs a reason that comes without a description', async () => {
    tokenRefusal = { error: 'invalid_grant' };
    expect(await loggedRefusal()).toMatchObject({
      error: { message: 'Google answered with status 401, invalid_grant' },
    });
  });

  it('refuses an address Google did not confirm', async () => {
    person['email_verified'] = false;
    await expect(signIn()).rejects.toMatchObject({ code: 'GOOGLE_EMAIL_UNCONFIRMED' });
  });

  it('tries again after Google was unreachable', async () => {
    const provider = createProvider();
    isDown = true;
    await expect(provider.start(STATE)).rejects.toMatchObject({ code: 'GOOGLE_FAILED' });
    isDown = false;
    await expect(provider.start(STATE)).resolves.toMatchObject({ url: expect.any(String) });
  });
});
