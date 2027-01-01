import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isSameSite,
  isSecondStepRequired,
  signInProblems,
  toSignInConfig,
  type SignInVariables,
} from '../config.js';

const PRODUCTION: SignInVariables = {
  AUTH_PUBLIC_URL: 'https://api.example.com',
  FRONTEND_URL: 'https://app.example.com',
};
const problemsOf = (vars: SignInVariables) => signInProblems(vars).map(({ variable }) => variable);

describe('signInProblems', () => {
  it('has nothing to say about a server nobody signs in to, or a complete setup', () => {
    expect(problemsOf({ FRONTEND_URL: 'http://192.168.1.5:3001' })).toEqual([]);
    expect(problemsOf(PRODUCTION)).toEqual([]);
    expect(
      problemsOf({ AUTH_PUBLIC_URL: 'http://localhost:4000', FRONTEND_URL: 'http://localhost:3001' }),
    ).toEqual([]);
  });

  it.each<[string, SignInVariables, string]>([
    ['no web app to return to', { FRONTEND_URL: undefined }, 'FRONTEND_URL'],
    ['an API over http', { AUTH_PUBLIC_URL: 'http://api.example.com' }, 'AUTH_PUBLIC_URL'],
    ['a web app over http', { FRONTEND_URL: 'http://app.example.com' }, 'FRONTEND_URL'],
    ['half of the Google client', { GOOGLE_SIGN_IN_CLIENT_ID: 'id' }, 'GOOGLE_SIGN_IN_CLIENT_ID'],
    ['half of the MCP setup', { MCP_SERVER_SECRET: 'secret' }, 'MCP_RESOURCE_URL'],
    [
      'an address where an origin belongs',
      { AUTH_ALLOWED_ORIGINS: 'https://a.example.com, https://b.example.com/page' },
      'AUTH_ALLOWED_ORIGINS',
    ],
    ['every origin', { AUTH_ALLOWED_ORIGINS: '*' }, 'AUTH_ALLOWED_ORIGINS'],
    ['passkeys of another domain', { PASSKEY_RP_ID: 'other.com' }, 'PASSKEY_RP_ID'],
    ['passkeys of a domain that only ends alike', { PASSKEY_RP_ID: 'ple.com' }, 'PASSKEY_RP_ID'],
  ])('finds %s', (_, change, variable) => {
    expect(problemsOf({ ...PRODUCTION, ...change })).toEqual([variable]);
  });

  it('says that sign-in is off when only a part of it is configured', () => {
    expect(
      problemsOf({ GOOGLE_SIGN_IN_CLIENT_ID: 'id', GOOGLE_SIGN_IN_CLIENT_SECRET: 'secret' }),
    ).toEqual(['GOOGLE_SIGN_IN_CLIENT_ID']);
    expect(problemsOf({ SECOND_STEP_REQUIRED_FROM: '2030-01-31' })).toEqual([
      'SECOND_STEP_REQUIRED_FROM',
    ]);
  });
});

describe('toSignInConfig', () => {
  it('is null without the public address', () => {
    expect(toSignInConfig({ FRONTEND_URL: 'https://app.example.com' })).toBeNull();
  });

  it('allows the web app and the listed origins, and nothing else', () => {
    const config = toSignInConfig({
      ...PRODUCTION,
      FRONTEND_URL: 'https://www.example.com/some/page',
      AUTH_ALLOWED_ORIGINS: 'https://staging.example.com, ,http://localhost:3001',
    });
    expect(config).toMatchObject({
      publicUrl: 'https://api.example.com',
      frontendUrl: 'https://www.example.com',
      secureCookies: true,
      passkeyRpId: 'example.com',
      google: null,
      mcp: null,
    });
    expect([...config!.allowedOrigins]).toEqual([
      'https://www.example.com',
      'https://staging.example.com',
      'http://localhost:3001',
    ]);
  });
});

describe('isSecondStepRequired', () => {
  afterEach(() => vi.useRealTimers());

  const isRequired = (vars: SignInVariables) =>
    isSecondStepRequired(toSignInConfig({ ...PRODUCTION, ...vars }));

  it('is up to each person without a day', () => {
    expect(isRequired({})).toBe(false);
    expect(isSecondStepRequired(null)).toBe(false);
  });

  it('begins with the day, in UTC', () => {
    const from = { SECOND_STEP_REQUIRED_FROM: '2030-01-31' };
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-30T23:59:59.999Z') });
    expect(isRequired(from)).toBe(false);
    vi.setSystemTime(new Date('2030-01-31T00:00:00.000Z'));
    expect(isRequired(from)).toBe(true);
  });
});

describe('isSameSite', () => {
  it.each([
    ['https://app.example.com', 'https://api.example.com', true],
    ['https://example.co.il', 'https://api.example.co.il', true],
    ['http://localhost:3001', 'http://localhost:4000', true],
    ['https://one.example.com', 'https://one.example.org', false],
    ['https://one.co.il', 'https://two.co.il', false],
    ['https://my-app.pages.dev', 'https://my-api.onrender.com', false],
    ['https://my-app.onrender.com', 'https://my-api.onrender.com', false],
    ['http://app.example.com', 'https://api.example.com', false],
  ])('%s and %s: %s', (one, other, same) => {
    expect(isSameSite(one, other)).toBe(same);
  });
});
