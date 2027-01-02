import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// We must mock the env-file loader to prevent it from overwriting our manual process.env changes
// or picking up a real .env file that might confuse things
vi.mock('../shared/helpers/env-files.js', () => ({ loadEnvFiles: vi.fn(() => ({})) }));

const SETTINGS = [
  'AUTH_PUBLIC_URL',
  'FRONTEND_URL',
  'GOOGLE_SIGN_IN_CLIENT_ID',
  'SECOND_STEP_REQUIRED_FROM',
  'FILE_STORAGE_CONTAINER',
  'FILE_STORAGE_FOLDER',
  'IDENTITY_ENDPOINT',
  'IDENTITY_HEADER',
  'PAGE_PICTURES_URL',
];

describe('Environment Configuration', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    for (const name of SETTINGS) {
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

  describe('the storage of files', () => {
    const container = 'https://example.blob.core.windows.net/files';
    const identity = { IDENTITY_ENDPOINT: 'http://localhost:41/token', IDENTITY_HEADER: 'who' };

    async function envWith(settings: Record<string, string>) {
      Object.assign(process.env, settings);
      return (await import('../environment.js')).env;
    }

    it('is Cloudinary when nothing says otherwise', async () => {
      const env = await envWith({ FILE_STORAGE_CONTAINER: '', FILE_STORAGE_FOLDER: '' });
      expect(env).toMatchObject({ fileStorage: null, pagePicturesUrl: null });
    });

    it('is a folder, or a container that the identity of the server opens', async () => {
      expect((await envWith({ FILE_STORAGE_FOLDER: '/var/files' })).fileStorage).toEqual({
        folder: '/var/files',
      });
      vi.resetModules();
      delete process.env.FILE_STORAGE_FOLDER;
      const env = await envWith({
        FILE_STORAGE_CONTAINER: container,
        ...identity,
        PAGE_PICTURES_URL: 'http://pictures.internal:4010',
      });
      expect(env.fileStorage).toEqual({
        container,
        identity: { url: identity.IDENTITY_ENDPOINT, header: identity.IDENTITY_HEADER },
      });
      expect(env.pagePicturesUrl).toBe('http://pictures.internal:4010');
    });

    const account = { CLOUDINARY_NAME: 'a', CLOUDINARY_API_KEY: 'b', CLOUDINARY_API_SECRET: 'c' };
    const [one, other] = [
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ];

    it.each([
      ['', null],
      ['all', 'all'],
      [one, [one]],
      [`${one}, ${other}`, [one, other]],
      ['ABCDEF00-0000-4000-8000-000000000003', ['abcdef00-0000-4000-8000-000000000003']],
    ])('gets the files of Cloudinary that %o names', async (named, businesses) => {
      const settings = { FILE_STORAGE_FOLDER: '/a', ...account, MOVE_FILES_FROM_CLOUDINARY: named };
      expect((await envWith(settings)).moveFilesFromCloudinary).toEqual(businesses);
    });

    it.each([
      ['two at once', { FILE_STORAGE_CONTAINER: container, FILE_STORAGE_FOLDER: '/a', ...identity }],
      ['a container without an identity', { FILE_STORAGE_CONTAINER: container }],
      ['no encryption', { FILE_STORAGE_CONTAINER: container.replace('https', 'http'), ...identity }],
      ['no address of the service', { PAGE_PICTURES_URL: 'pictures:4010' }],
      ['files to move to nowhere', { ...account, MOVE_FILES_FROM_CLOUDINARY: 'all' }],
      [
        'files to move from no account',
        { FILE_STORAGE_FOLDER: '/a', MOVE_FILES_FROM_CLOUDINARY: 'all' },
      ],
      [
        'files to move of something that is no business',
        { FILE_STORAGE_FOLDER: '/a', ...account, MOVE_FILES_FROM_CLOUDINARY: '1' },
      ],
    ])('does not start with %s', async (_, settings) => {
      const exit = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      await envWith(settings).catch(() => {});
      expect(exit).toHaveBeenCalledWith(1);
      expect(error.mock.calls.join(' ')).toMatch(/FILE_STORAGE_|PAGE_PICTURES_URL|MOVE_FILES/);
    });
  });

  it('does not mind settings of Auth0 that a deployment still has', async () => {
    process.env.AUTH0_DOMAIN = 'https://not-even-valid.example.com/';

    const { env } = await import('../environment.js');

    expect(env).not.toHaveProperty('auth0');
  });
});
