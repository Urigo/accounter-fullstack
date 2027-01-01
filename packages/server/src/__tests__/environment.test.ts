import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// We must mock the env-file loader to prevent it from overwriting our manual process.env changes
// or picking up a real .env file that might confuse things
vi.mock('../shared/helpers/env-files.js', () => ({ loadEnvFiles: vi.fn(() => ({})) }));

const SIGN_IN = [
  'AUTH_PUBLIC_URL',
  'FRONTEND_URL',
  'GOOGLE_SIGN_IN_CLIENT_ID',
  'SECOND_STEP_REQUIRED_FROM',
];

describe('Environment Configuration', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    for (const name of SIGN_IN) {
      delete process.env[name];
    }

    // Mock common required vars here
    process.env.POSTGRES_HOST = 'localhost';
    process.env.POSTGRES_PORT = '5432';
    process.env.POSTGRES_DB = 'test_db';
    process.env.POSTGRES_USER = 'test_user';
    process.env.POSTGRES_PASSWORD = 'test_password';
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('turns signing in on with the public address of the server', async () => {
    process.env.AUTH_PUBLIC_URL = 'https://api.example.com';
    process.env.FRONTEND_URL = 'https://app.example.com';

    const { env } = await import('../environment.js');

    expect(env.signIn).toMatchObject({
      publicUrl: 'https://api.example.com',
      frontendUrl: 'https://app.example.com',
    });
  });

  it.each([
    ['', null],
    ['2030-01-31', new Date('2030-01-31T00:00:00.000Z')],
  ])('requires a second step from the day it is given: %j', async (day, from) => {
    process.env.AUTH_PUBLIC_URL = 'https://api.example.com';
    process.env.FRONTEND_URL = 'https://app.example.com';
    process.env.SECOND_STEP_REQUIRED_FROM = day;

    const { env } = await import('../environment.js');

    expect(env.signIn?.secondStepRequiredFrom).toEqual(from);
  });

  it('starts without it, for programs with an API key', async () => {
    const { env } = await import('../environment.js');

    expect(env.signIn).toBeNull();
  });

  it('should fail validation when partially configured', async () => {
    process.env.GOOGLE_SIGN_IN_CLIENT_ID = 'id';

    // Since environment.ts exits the process on failure, we need to spy on process.exit
    // and console.error
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await import('../environment.js');
    } catch (e) {
      // Expected error because we mocked process.exit to not actually exit, 
      // so code continued and hit the extractConfig check
    }

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('❌ Invalid environment variables:'),
      expect.stringContaining('GOOGLE_SIGN_IN_CLIENT_ID'),
    );
  });

  it('does not mind settings of Auth0 that a deployment still has', async () => {
    process.env.AUTH0_DOMAIN = 'https://not-even-valid.example.com/';

    const { env } = await import('../environment.js');

    expect(env).not.toHaveProperty('auth0');
  });
});
