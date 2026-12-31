import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OPERATION_LIMITS } from './plugins/operation-limit-defaults.js';

/**
 * `environment.ts` reads `process.env` at import time, so each case needs a
 * fresh module registry. The env-file loader does not override variables already present in
 * `process.env`, so the values set here win over any local `.env`.
 */
async function loadEnv(overrides: Record<string, string>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(overrides)) {
    process.env[key] = value;
  }
  const { env } = await import('./environment.js');
  return env;
}

const REQUIRED = {
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_DB: 'test',
  POSTGRES_USER: 'test',
  POSTGRES_PASSWORD: 'test',
  CREDENTIALS_ENCRYPTION_KEY: 'a'.repeat(64),
};

const MANAGED_KEYS = [
  'POSTGRES_WATCHDOG_INTERVAL_MS',
  'POSTGRES_CLIENT_MAX_IDLE_MS',
  'POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS',
  'POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS',
  'POSTGRES_STATEMENT_TIMEOUT_MS',
  'POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS',
  'POSTGRES_MONITOR_INTERVAL_MS',
  'POSTGRES_CONNECTION_TIMEOUT_MS',
];

describe('postgres pool configuration', () => {
  let original: Record<string, string | undefined>;

  beforeEach(() => {
    original = Object.fromEntries(
      [...MANAGED_KEYS, ...Object.keys(REQUIRED)].map(key => [key, process.env[key]]),
    );
    for (const key of MANAGED_KEYS) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.resetModules();
  });

  it('derives the watchdog interval when not configured', async () => {
    const env = await loadEnv(REQUIRED);

    expect(env.postgres.clientMaxIdleMs).toBe(240_000);
    expect(env.postgres.activeClientMaxIdleMs).toBe(240_000);
    expect(env.postgres.watchdogIntervalMs).toBe(30_000);
  });

  it('honours an explicit watchdog interval', async () => {
    const env = await loadEnv({ ...REQUIRED, POSTGRES_WATCHDOG_INTERVAL_MS: '5000' });

    expect(env.postgres.watchdogIntervalMs).toBe(5000);
  });

  it('keeps the derived sweep interval in step with a tightened idle ceiling', async () => {
    const env = await loadEnv({ ...REQUIRED, POSTGRES_CLIENT_MAX_IDLE_MS: '9000' });

    // Sweeping every 30s would let a leak sit for far longer than the ceiling.
    expect(env.postgres.watchdogIntervalMs).toBe(9000);
  });

  it('keeps the aborted ceiling above the statement timeout', async () => {
    // A long query bumps activity only at its start and end, so a ceiling under
    // the statement timeout would reclaim the connection mid-query. A setting
    // below the floor is raised rather than honoured.
    const env = await loadEnv({
      ...REQUIRED,
      POSTGRES_STATEMENT_TIMEOUT_MS: '300000',
      POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: '900000',
      POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS: '60000',
    });

    expect(env.postgres.abortedClientMaxIdleMs).toBe(330_000);
  });

  it('honours an aborted ceiling that already clears the floor', async () => {
    const env = await loadEnv({
      ...REQUIRED,
      POSTGRES_STATEMENT_TIMEOUT_MS: '120000',
      POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: '900000',
      POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS: '400000',
    });

    expect(env.postgres.abortedClientMaxIdleMs).toBe(400_000);
  });

  it('never lets the active ceiling fall below the ordinary one', async () => {
    const env = await loadEnv({
      ...REQUIRED,
      POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: '900000',
      POSTGRES_CLIENT_MAX_IDLE_MS: '600000',
      POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS: '60000',
    });

    expect(env.postgres.activeClientMaxIdleMs).toBe(600_000);
  });

  it('keeps the active ceiling above the statement timeout', async () => {
    // An executing request may be mid-query when the watchdog sweeps, and a
    // query bumps activity only at its start and end.
    const env = await loadEnv({
      ...REQUIRED,
      POSTGRES_STATEMENT_TIMEOUT_MS: '300000',
      POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: '900000',
    });

    expect(env.postgres.clientMaxIdleMs).toBe(240_000);
    expect(env.postgres.activeClientMaxIdleMs).toBe(330_000);
  });

  it('accepts 0 for the monitor interval, which disables the heartbeat', async () => {
    const env = await loadEnv({ ...REQUIRED, POSTGRES_MONITOR_INTERVAL_MS: '0' });

    expect(env.postgres.monitorIntervalMs).toBe(0);
  });

  it('rejects 0 for the connection timeout, keeping "wait forever" unreachable', async () => {
    // pg treats 0 as "queue indefinitely" — the behaviour that turns an
    // exhausted pool into a silent, permanent wedge.
    await expect(
      loadEnv({ ...REQUIRED, POSTGRES_CONNECTION_TIMEOUT_MS: '0' }),
    ).rejects.toBeDefined();
  });

  it('refuses to start when a watchdog ceiling would lose the race to Postgres', async () => {
    // The old 15-minute in-flight default: Postgres kills the session at 5
    // minutes, so the watchdog — and its log line — could never fire first.
    await expect(
      loadEnv({ ...REQUIRED, POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS: '900000' }),
    ).rejects.toBeDefined();
  });

  it('caps the statement timeout at 210s under the default idle-in-transaction timeout', async () => {
    // The active and aborted ceilings are floored at the statement timeout + 30s,
    // and must leave two 30s sweeps before the 300s Postgres timeout.
    const env = await loadEnv({ ...REQUIRED, POSTGRES_STATEMENT_TIMEOUT_MS: '210000' });
    expect(env.postgres.abortedClientMaxIdleMs).toBe(240_000);

    await expect(
      loadEnv({ ...REQUIRED, POSTGRES_STATEMENT_TIMEOUT_MS: '210001' }),
    ).rejects.toBeDefined();
  });

  it('starts when a raised idle-in-transaction timeout clears every ceiling', async () => {
    const env = await loadEnv({
      ...REQUIRED,
      POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: '1000000',
      POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS: '900000',
    });

    expect(env.postgres.activeClientMaxIdleMs).toBe(900_000);
  });
});

describe('watchdogCeilingProblems', () => {
  const DEFAULTS = {
    idleInTransactionTimeoutMs: 300_000,
    clientMaxIdleMs: 240_000,
    activeClientMaxIdleMs: 240_000,
    abortedClientMaxIdleMs: 150_000,
    watchdogIntervalMs: 30_000,
  };

  /** The module validates on import, so it needs a valid environment to load at all. */
  async function load() {
    const original = Object.fromEntries(Object.keys(REQUIRED).map(key => [key, process.env[key]]));
    try {
      await loadEnv(REQUIRED);
      const { watchdogCeilingProblems } = await import('./environment.js');
      return watchdogCeilingProblems;
    } finally {
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  }

  it('accepts the defaults', async () => {
    const watchdogCeilingProblems = await load();

    expect(watchdogCeilingProblems(DEFAULTS)).toEqual([]);
  });

  it.each([
    ['clientMaxIdleMs', 'POSTGRES_CLIENT_MAX_IDLE_MS'],
    ['activeClientMaxIdleMs', 'POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS'],
    ['abortedClientMaxIdleMs', 'POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS'],
  ] as const)('flags %s at or above the idle-in-transaction timeout', async (key, variable) => {
    const watchdogCeilingProblems = await load();

    const problems = watchdogCeilingProblems({ ...DEFAULTS, [key]: 300_000 });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(variable);
  });

  it('flags a ceiling inside the two-sweep margin', async () => {
    const watchdogCeilingProblems = await load();

    // Below the timeout, but a sweep could land after Postgres already acted.
    expect(watchdogCeilingProblems({ ...DEFAULTS, clientMaxIdleMs: 240_001 })).toHaveLength(1);
  });
});

describe('server log level', () => {
  const KEYS = [
    'SERVER_LOG_LEVEL',
    'SERVER_LOG_LEVEL_OVERRIDES',
    'RELEASE',
    'RENDER_GIT_COMMIT',
    'DEBUG',
    ...Object.keys(REQUIRED),
  ];
  let original: Record<string, string | undefined>;

  beforeEach(() => {
    original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
    delete process.env['SERVER_LOG_LEVEL'];
    delete process.env['SERVER_LOG_LEVEL_OVERRIDES'];
    delete process.env['RELEASE'];
    delete process.env['RENDER_GIT_COMMIT'];
    delete process.env['DEBUG'];
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.resetModules();
  });

  it.each([
    ['unset', {}],
    ['empty', { SERVER_LOG_LEVEL: '' }],
  ])('defaults to info when %s', async (_, overrides) => {
    const env = await loadEnv({ ...REQUIRED, ...overrides });
    expect(env.logging.level).toBe('info');
  });

  it('does not follow DEBUG', async () => {
    const env = await loadEnv({ ...REQUIRED, DEBUG: '1' });
    expect(env.logging.level).toBe('info');
  });

  it('accepts silent', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL: 'silent' });
    expect(env.logging.level).toBe('silent');
  });

  it('accepts an explicit level', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL: 'debug' });
    expect(env.logging.level).toBe('debug');
  });

  it('rejects an unknown level at startup', async () => {
    await expect(loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL: 'verbose' })).rejects.toBeDefined();
  });

  it.each([
    ['neither is set', {}, undefined],
    ['only Render sets the commit', { RENDER_GIT_COMMIT: 'abc123' }, 'abc123'],
    ['RELEASE is set', { RELEASE: 'v1.2.3', RENDER_GIT_COMMIT: 'abc123' }, 'v1.2.3'],
  ])(
    'takes release from RELEASE, else RENDER_GIT_COMMIT, when %s',
    async (_, overrides, release) => {
      const env = await loadEnv({ ...REQUIRED, ...overrides });
      expect(env.logging.release).toBe(release);
    },
  );

  it('has no per-module levels by default', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL_OVERRIDES: '' });
    expect(env.logging.moduleLevels).toEqual({});
  });

  it('parses per-module levels', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL_OVERRIDES: 'deel=debug, db=warn,' });
    expect(env.logging.moduleLevels).toEqual({ deel: 'debug', db: 'warn' });
  });

  it.each(['deel', 'deel=verbose', '=debug', 'deel=debug=warn'])(
    'rejects the malformed per-module level %s at startup',
    async value => {
      await expect(
        loadEnv({ ...REQUIRED, SERVER_LOG_LEVEL_OVERRIDES: value }),
      ).rejects.toBeDefined();
    },
  );
});

describe('dev auth bypass', () => {
  const KEYS = ['ALLOW_DEV_AUTH', ...Object.keys(REQUIRED)];
  let original: Record<string, string | undefined>;

  beforeEach(() => {
    original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.resetModules();
  });

  // An empty value stays in `process.env`, so a local `.env` cannot fill it in.
  it('is off by default', async () => {
    const env = await loadEnv({ ...REQUIRED, ALLOW_DEV_AUTH: '' });
    expect(env.devAuth.enabled).toBe(false);
  });

  it.each([
    ['1', true],
    ['0', false],
  ])('ALLOW_DEV_AUTH=%s gives %s', async (value, enabled) => {
    const env = await loadEnv({ ...REQUIRED, ALLOW_DEV_AUTH: value });
    expect(env.devAuth.enabled).toBe(enabled);
  });

  it('rejects any other value at startup', async () => {
    await expect(loadEnv({ ...REQUIRED, ALLOW_DEV_AUTH: 'true' })).rejects.toBeDefined();
  });
});

describe('server port', () => {
  const KEYS = ['SERVER_PORT', ...Object.keys(REQUIRED)];
  let original: Record<string, string | undefined>;

  beforeEach(() => {
    original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.resetModules();
  });

  it('listens on 4000 by default', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_PORT: '' });
    expect(env.general.serverPort).toBe(4000);
  });

  it('honours an explicit port', async () => {
    const env = await loadEnv({ ...REQUIRED, SERVER_PORT: '4020' });
    expect(env.general.serverPort).toBe(4020);
  });

  it.each(['0', '65536', 'abc', '40.5'])('rejects SERVER_PORT=%s at startup', async value => {
    await expect(loadEnv({ ...REQUIRED, SERVER_PORT: value })).rejects.toBeDefined();
  });
});

describe('graphql operation limits', () => {
  const VARIABLES = {
    depth: 'GRAPHQL_MAX_DEPTH',
    aliases: 'GRAPHQL_MAX_ALIASES',
    rootFields: 'GRAPHQL_MAX_ROOT_FIELDS',
    fields: 'GRAPHQL_MAX_FIELDS',
  } as const;
  const KEYS = [...Object.values(VARIABLES), ...Object.keys(REQUIRED)];
  let original: Record<string, string | undefined>;

  beforeEach(() => {
    original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
    for (const key of Object.values(VARIABLES)) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    vi.resetModules();
  });

  it.each([
    ['unset', {}],
    ['empty', Object.fromEntries(Object.values(VARIABLES).map(key => [key, '']))],
  ])('uses the calibrated defaults when %s', async (_, overrides) => {
    const env = await loadEnv({ ...REQUIRED, ...overrides });

    expect(env.graphqlLimits).toEqual(DEFAULT_OPERATION_LIMITS);
  });

  it('honours explicit limits', async () => {
    const env = await loadEnv({
      ...REQUIRED,
      GRAPHQL_MAX_DEPTH: '9',
      GRAPHQL_MAX_ALIASES: '5',
      GRAPHQL_MAX_ROOT_FIELDS: '3',
      GRAPHQL_MAX_FIELDS: '4000',
    });

    expect(env.graphqlLimits).toEqual({ depth: 9, aliases: 5, rootFields: 3, fields: 4000 });
  });

  it('accepts 0, which disables that limit only', async () => {
    const env = await loadEnv({ ...REQUIRED, GRAPHQL_MAX_ALIASES: '0' });

    expect(env.graphqlLimits).toEqual({ ...DEFAULT_OPERATION_LIMITS, aliases: 0 });
  });

  it.each(['-1', '12.5', 'off'])('rejects %s at startup', async value => {
    await expect(loadEnv({ ...REQUIRED, GRAPHQL_MAX_DEPTH: value })).rejects.toBeDefined();
  });

  it('shows the same defaults in .env.template', () => {
    const template = readFileSync(new URL('../.env.template', import.meta.url), 'utf8');
    const documented = Object.fromEntries(
      Object.entries(VARIABLES).map(([name, variable]) => [
        name,
        Number(new RegExp(`^# ${variable}=(\\d+)$`, 'm').exec(template)?.[1]),
      ]),
    );

    expect(documented).toEqual(DEFAULT_OPERATION_LIMITS);
  });
});

describe('the software of the uniform format files', () => {
  const VARIABLES = [
    'SOFTWARE_REGISTRATION_NUMBER',
    'SOFTWARE_NAME',
    'SOFTWARE_VERSION',
    'SOFTWARE_VENDOR_VAT_NUMBER',
    'SOFTWARE_VENDOR_NAME',
    'RELEASE',
    'RENDER_GIT_COMMIT',
  ];
  let original: NodeJS.ProcessEnv;

  beforeEach(() => {
    original = { ...process.env };
    for (const key of VARIABLES) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    process.env = original;
    vi.resetModules();
  });

  it('has no numbers of its own by default, also when the variables are empty', async () => {
    const defaults = {
      registrationNumber: undefined,
      name: 'Accounter',
      version: 'unknown',
      vendorVatNumber: undefined,
      vendorName: 'Accounter',
    };
    expect((await loadEnv(REQUIRED)).software).toEqual(defaults);
    const empty = Object.fromEntries(VARIABLES.map(name => [name, '']));
    expect((await loadEnv({ ...REQUIRED, ...empty })).software).toEqual(defaults);
  });

  it('takes the version from the release, cut to its field, unless one is set', async () => {
    const sha = '0123456789abcdef0123456789abcdef01234567';
    const deployed = { ...REQUIRED, RENDER_GIT_COMMIT: sha };
    expect((await loadEnv(deployed)).software.version).toBe('0123456789abcdef0123');
    expect((await loadEnv({ ...deployed, RELEASE: 'v3' })).software.version).toBe('v3');
    expect((await loadEnv({ ...deployed, RELEASE: 'v3\r\n  beta' })).software.version).toBe(
      'v3 beta',
    );
    expect((await loadEnv({ ...deployed, SOFTWARE_VERSION: '4.0' })).software.version).toBe('4.0');
  });

  it('takes the details of a registered software', async () => {
    const env = await loadEnv({
      ...REQUIRED,
      SOFTWARE_REGISTRATION_NUMBER: ' 87654321 ',
      SOFTWARE_NAME: 'Example books',
      SOFTWARE_VENDOR_VAT_NUMBER: '000000034',
      SOFTWARE_VENDOR_NAME: 'Example vendor',
    });
    expect(env.software).toMatchObject({
      registrationNumber: '87654321',
      name: 'Example books',
      vendorVatNumber: '000000034',
      vendorName: 'Example vendor',
    });
  });

  it.each([
    ['SOFTWARE_REGISTRATION_NUMBER', '123456789'],
    ['SOFTWARE_REGISTRATION_NUMBER', '12-34'],
    ['SOFTWARE_REGISTRATION_NUMBER', '00000000'],
    // what form 6111 writes when there is no registration number
    ['SOFTWARE_REGISTRATION_NUMBER', '99999999'],
    ['SOFTWARE_VENDOR_VAT_NUMBER', '34'],
    ['SOFTWARE_VENDOR_VAT_NUMBER', '000000000'],
    ['SOFTWARE_NAME', 'x'.repeat(21)],
    ['SOFTWARE_VERSION', 'x'.repeat(21)],
    ['SOFTWARE_VENDOR_NAME', 'x'.repeat(21)],
    // the header is one line, and the export would be refused
    ['SOFTWARE_NAME', 'two\nlines'],
    ['SOFTWARE_VERSION', 'two\r\nlines'],
    ['SOFTWARE_VENDOR_NAME', 'two\nlines'],
  ])('refuses to start with %s=%s', async (name, value) => {
    await expect(
      loadEnv({
        ...REQUIRED,
        SOFTWARE_VENDOR_VAT_NUMBER: '000000034',
        SOFTWARE_VENDOR_NAME: 'Example vendor',
        [name]: value,
      }),
    ).rejects.toBeDefined();
  });

  it.each(['SOFTWARE_VENDOR_VAT_NUMBER', 'SOFTWARE_VENDOR_NAME'])(
    'refuses a registration number without %s',
    async missing => {
      const settings: Record<string, string> = {
        ...REQUIRED,
        SOFTWARE_REGISTRATION_NUMBER: '87654321',
        SOFTWARE_VENDOR_VAT_NUMBER: '000000034',
        SOFTWARE_VENDOR_NAME: 'Example vendor',
      };
      delete settings[missing];
      await expect(loadEnv(settings)).rejects.toBeDefined();
    },
  );
});
