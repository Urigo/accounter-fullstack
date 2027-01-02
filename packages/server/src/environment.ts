import zod from 'zod';
import { isLoopbackUrl, signInProblems, toSignInConfig } from './auth/config.js';
import { DEFAULT_OPERATION_LIMITS } from './plugins/operation-limit-defaults.js';
import { loadEnvFiles } from './shared/helpers/env-files.js';

// Prefer isolated test env file when provided, otherwise fall back to repo-level .env
loadEnvFiles(
  process.env.TEST_ENV_FILE && process.env.TEST_ENV_FILE.trim() !== ''
    ? process.env.TEST_ENV_FILE
    : ['.env', '../../.env'],
);

const isNumberString = (input: unknown) => zod.string().regex(/^\d+$/).safeParse(input).success;

const numberFromNumberOrNumberString = (input: unknown): number | undefined => {
  if (typeof input === 'number') return input;
  if (isNumberString(input)) return Number(input);
  return undefined;
};

const NumberFromString = zod.preprocess(numberFromNumberOrNumberString, zod.number().min(1));

/** Same as `NumberFromString`, but `0` is a meaningful value (e.g. "disabled"). */
const NonNegativeNumberFromString = zod.preprocess(
  numberFromNumberOrNumberString,
  zod.number().min(0),
);

// treat an empty string (`''`) as undefined
const emptyString = <T extends zod.ZodType>(input: T) => {
  return zod.preprocess((value: unknown) => {
    if (value === '') return undefined;
    return value;
  }, input);
};

const PostgresModel = zod.object({
  POSTGRES_SSL: emptyString(zod.union([zod.literal('1'), zod.literal('0')]).optional()),
  POSTGRES_HOST: zod.string(),
  POSTGRES_PORT: NumberFromString,
  POSTGRES_DB: zod.string(),
  POSTGRES_USER: zod.string(),
  POSTGRES_PASSWORD: zod.string(),
  POSTGRES_MAX_CLIENTS: emptyString(NumberFromString).optional().default(20),
  /**
   * How long `pool.connect()` may wait for a free connection before failing.
   * pg's own default is to wait forever, which turns an exhausted pool into a
   * silent, permanent wedge — so this is always set, and the schema rejects
   * `0` to keep "wait forever" unreachable through configuration.
   */
  POSTGRES_CONNECTION_TIMEOUT_MS: emptyString(NumberFromString).optional().default(10_000),
  /**
   * Server-side cap on a single statement. Generous by default so bulk
   * mutations (merges, ledger regeneration, imports) are unaffected; it exists
   * to bound a pathological query, not to police normal ones.
   */
  POSTGRES_STATEMENT_TIMEOUT_MS: emptyString(NumberFromString).optional().default(120_000),
  /**
   * Postgres-side backstop against leaked sessions: a connection left `idle in
   * transaction` this long is terminated by the server.
   *
   * Must stay comfortably above the longest legitimate in-request pause.
   * Document ingestion hands its connection back for the download / Cloudinary /
   * OCR stretch (`releaseDbConnectionForExternalWork`), but other external I/O —
   * Green Invoice, for one — still runs inside the request's open transaction,
   * so a too-aggressive value would kill live requests. 5 minutes bounds a leak
   * without touching real traffic. Every watchdog ceiling must stay below it by
   * two sweeps (see `watchdogCeilingProblems`).
   */
  POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS: emptyString(NumberFromString)
    .optional()
    .default(300_000),
  /**
   * How long an *idle* pooled connection is kept before the pool retires it.
   *
   * Must stay comfortably **below** the idle cutoff enforced by the database and
   * by anything sitting between the server and it (proxy, load balancer, NAT).
   * A connection killed from the far side while idle stays in the pool: the next
   * checkout hands it out, that request fails immediately with
   * `Connection terminated unexpectedly` / `ECONNRESET`, `pg` discards it, and
   * everything afterwards works — the exact "only the first request after a quiet
   * period fails" signature in #4348. 10 s (pg's own default, now explicit so it
   * cannot drift) is below any realistic middlebox timeout.
   */
  POSTGRES_IDLE_TIMEOUT_MS: emptyString(NumberFromString).optional().default(10_000),
  /**
   * Client-side counterpart to the above: a TenantAwareDBClient whose last
   * query finished this long ago is force-disposed by the watchdog, returning
   * its connection to the pool.
   *
   * Must sit below `POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS` by at least two
   * sweep intervals (enforced at startup, see `watchdogCeilingProblems`). If
   * Postgres gets there first, it kills the session, the client's error handler
   * drops it, and the watchdog's line — the only one that names the last query
   * and the operation — is never written. The default is 300s - 2 x 30s.
   */
  POSTGRES_CLIENT_MAX_IDLE_MS: emptyString(NumberFromString).optional().default(240_000),
  /**
   * The same ceiling for a client whose GraphQL operation is *still executing*.
   * Defaults to `POSTGRES_CLIENT_MAX_IDLE_MS`, and is never lower than it — nor
   * than `POSTGRES_STATEMENT_TIMEOUT_MS + 30s`, since a long query bumps activity
   * only at its start and end, and a lower ceiling would reclaim the client of a
   * request whose query is still legitimately running.
   *
   * It used to default to 15 minutes, for document ingestion, which is quiet on
   * the database while it downloads a file, uploads it to Cloudinary and waits
   * on OCR. That allowance could never take effect: a client holding a
   * connection that long is `idle in transaction`, and Postgres terminates it at
   * `POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS` first. Ingestion now hands its
   * connection back for the external stretch (`releaseDbConnectionForExternalWork`),
   * so it is not a connection holder at all while it waits. Like every ceiling,
   * this must stay below the idle-in-transaction timeout (enforced at startup).
   */
  POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS: emptyString(NumberFromString).optional(),
  /**
   * Ceiling for a client whose caller already hung up.
   *
   * Disposal is deferred for those requests — the operation keeps running and
   * still has to write — and this is what bounds the deferral. Tight on purpose:
   * a request still doing real work keeps querying and never reaches it, while
   * one whose execution died with the connection (a query urql cancelled on the
   * next keystroke) goes silent at once and is reclaimed promptly.
   *
   * Floored at `POSTGRES_STATEMENT_TIMEOUT_MS + 30s` — a long query only bumps
   * activity at its start and end, so a lower value would reclaim a connection
   * mid-query. A smaller setting is raised to that floor rather than honoured.
   */
  POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS: emptyString(NumberFromString).optional().default(150_000),
  /**
   * How often the watchdog sweeps for leaked connections. Defaults to the
   * smaller of 30s and the idle ceiling, so a tightened ceiling is still
   * enforced promptly.
   */
  POSTGRES_WATCHDOG_INTERVAL_MS: emptyString(NumberFromString).optional(),
  /** Interval for the pool/session health heartbeat log. `0` disables it. */
  POSTGRES_MONITOR_INTERVAL_MS: emptyString(NonNegativeNumberFromString).optional().default(30_000),
});

const CloudinaryModel = zod.union([
  zod
    .object({
      CLOUDINARY_NAME: zod.string().optional(),
      CLOUDINARY_API_KEY: zod.string().optional(),
      CLOUDINARY_API_SECRET: zod.string().optional(),
    })
    .superRefine((data, ctx) => {
      if (
        !!data.CLOUDINARY_NAME !== !!data.CLOUDINARY_API_KEY ||
        !!data.CLOUDINARY_NAME !== !!data.CLOUDINARY_API_SECRET
      ) {
        ctx.addIssue({
          code: 'custom',
          message:
            'CLOUDINARY_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET must be provided together.',
        });
      }
    }),
  zod.void(),
]);

const HiveModel = zod.union([
  zod.object({
    HIVE_TOKEN: zod.string().optional(),
  }),
  zod.void(),
]);

const GoogleDriveModel = zod.union([
  zod.object({
    GOOGLE_DRIVE_API_KEY: zod.string().optional(),
  }),
  zod.void(),
]);

const CredentialsModel = zod.object({
  CREDENTIALS_ENCRYPTION_KEY: zod
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i),
});

const GeneralModel = zod.object({
  FRONTEND_URL: zod.url().optional(),
  // The port the GraphQL server listens on. Not `PORT`: Render sets that on every web service, and
  // the deployed server listens on 4000 as configured there. `yarn stack` gives each local stack
  // its own, so several can run side by side.
  SERVER_PORT: emptyString(
    zod
      .preprocess(numberFromNumberOrNumberString, zod.number().int().min(1).max(65_535))
      .optional(),
  ),
});

const OtelModel = zod
  .object({
    OTEL_ENABLED: emptyString(
      zod
        .union([zod.literal('1'), zod.literal('0')])
        .optional()
        .default('0'),
    ),
    OTEL_SERVICE_NAME: emptyString(zod.string().optional().default('accounter-server')),
    OTEL_SERVICE_NAMESPACE: emptyString(zod.string().optional().default('accounter')),
    OTEL_DEPLOYMENT_ENV: emptyString(
      zod
        .string()
        .optional()
        .default(process.env.NODE_ENV ?? 'development'),
    ),
    OTEL_EXPORTER_OTLP_ENDPOINT: emptyString(zod.string().optional()),
    OTEL_EXPORTER_OTLP_HEADERS: emptyString(zod.string().optional()),
    OTEL_TRACES_SAMPLER: emptyString(
      zod
        .enum([
          'parentbased_traceidratio',
          'always_on',
          'always_off',
          'traceidratio',
          'parentbased_always_on',
          'parentbased_always_off',
        ])
        .optional()
        .default('always_on'),
    ),
    OTEL_TRACES_SAMPLER_ARG: emptyString(zod.string().optional()),
    OTEL_STARTUP_STRICT: emptyString(
      zod.union([zod.literal('true'), zod.literal('false')]).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.OTEL_ENABLED === '1' && !data.OTEL_EXPORTER_OTLP_ENDPOINT) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTEL_EXPORTER_OTLP_ENDPOINT'],
        message: 'OTEL_EXPORTER_OTLP_ENDPOINT is required when OTEL_ENABLED is "1".',
      });
    }

    const usesRatioSampler =
      data.OTEL_TRACES_SAMPLER === 'parentbased_traceidratio' ||
      data.OTEL_TRACES_SAMPLER === 'traceidratio';

    if (usesRatioSampler) {
      if (data.OTEL_TRACES_SAMPLER_ARG === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['OTEL_TRACES_SAMPLER_ARG'],
          message:
            'OTEL_TRACES_SAMPLER_ARG is required when OTEL_TRACES_SAMPLER is a ratio sampler ("traceidratio" or "parentbased_traceidratio").',
        });
      } else {
        const num = Number(data.OTEL_TRACES_SAMPLER_ARG);
        if (!Number.isFinite(num) || num < 0 || num > 1) {
          ctx.addIssue({
            code: 'custom',
            path: ['OTEL_TRACES_SAMPLER_ARG'],
            message: 'OTEL_TRACES_SAMPLER_ARG must be a numeric string between 0 and 1.',
          });
        }
      }
    }
  });

const GatewayControlPlaneModel = zod.object({
  GATEWAY_CP_TOKEN: emptyString(zod.string().optional()),
});

// One level for Yoga and Hive (whose Yoga plugin logs through Yoga's logger). Validated here so a
// typo fails startup, and never derived from `DEBUG`, which Yoga would otherwise follow.
const LOG_THRESHOLDS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
type LogThreshold = (typeof LOG_THRESHOLDS)[number];

const LoggingModel = zod.object({
  SERVER_LOG_LEVEL: emptyString(zod.enum(LOG_THRESHOLDS).optional().default('info')),
  // Per-module levels, `<module>=<level>` pairs separated by commas: `deel=debug,db=warn`. Fails
  // startup on a malformed pair or an unknown level; a module that matches nothing warns at startup.
  SERVER_LOG_LEVEL_OVERRIDES: emptyString(zod.string().optional()).transform((raw, ctx) => {
    const levels: Record<string, LogThreshold> = {};
    for (const pair of (raw ?? '').split(',')) {
      if (!pair.trim()) {
        continue;
      }
      const [module, level, ...rest] = pair.split('=').map(part => part.trim());
      const threshold = LOG_THRESHOLDS.find(candidate => candidate === level);
      if (!module || !threshold || rest.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: `Invalid SERVER_LOG_LEVEL_OVERRIDES entry "${pair.trim()}": expected <module>=<${LOG_THRESHOLDS.join('|')}>`,
        });
        return zod.NEVER;
      }
      levels[module] = threshold;
    }
    return levels;
  }),
  // The deployed version (e.g. a git sha or tag), stamped on every log line as `release`. Falls back
  // to the commit Render sets on every deploy, so Render needs no extra configuration.
  RELEASE: emptyString(zod.string().optional()),
  RENDER_GIT_COMMIT: emptyString(zod.string().optional()),
});

// Local-development escape hatch: lets a request authenticate with `X-Dev-Auth: <user-id>` instead
// of a sign-in. Validated so that a value like `true` fails startup instead of silently leaving the
// bypass off.
const DevAuthModel = zod.object({
  ALLOW_DEV_AUTH: emptyString(
    zod
      .union([zod.literal('1'), zod.literal('0')])
      .optional()
      .default('0'),
  ),
});

const PriceIndexSyncModel = zod.object({
  PRICE_INDEX_SYNC_ENABLED: emptyString(
    zod
      .union([zod.literal('1'), zod.literal('0')])
      .optional()
      .default('1'),
  ),
});

// Structural limits on one GraphQL operation, enforced during validation for every caller (see
// `useOperationLimits` of `@accounter/yoga-plugin-agent-api`). `0` disables a limit; unset or empty takes the default.
// The defaults are calibrated on the operations this repo sends, and a test keeps those well under
// them: see `DEFAULT_OPERATION_LIMITS`.
const operationLimit = (fallback: number) =>
  emptyString(NonNegativeNumberFromString.optional().default(fallback));

const GraphQLLimitsModel = zod.object({
  /** The deepest field nesting an operation may have. */
  GRAPHQL_MAX_DEPTH: operationLimit(DEFAULT_OPERATION_LIMITS.depth),
  /** The most aliased fields. Aliases are how one operation asks for the same field many times. */
  GRAPHQL_MAX_ALIASES: operationLimit(DEFAULT_OPERATION_LIMITS.aliases),
  /** The most top-level fields: each is a query or mutation of its own. */
  GRAPHQL_MAX_ROOT_FIELDS: operationLimit(DEFAULT_OPERATION_LIMITS.rootFields),
  /** The most field selections in all, with every fragment expanded where it is spread. */
  GRAPHQL_MAX_FIELDS: operationLimit(DEFAULT_OPERATION_LIMITS.fields),
});

const ExchangeRatesSyncModel = zod.object({
  EXCHANGE_RATES_SYNC_ENABLED: emptyString(
    zod
      .union([zod.literal('1'), zod.literal('0')])
      .optional()
      .default('1'),
  ),
});

// EODHD (eodhd.com) day-end prices of securities. Without a token nothing is fetched: stored prices
// are still served, and the sync job does not run.
const EodhdModel = zod.object({
  EODHD_API_TOKEN: emptyString(zod.string().trim().min(1).optional()),
  EODHD_SYNC_ENABLED: emptyString(
    zod
      .union([zod.literal('1'), zod.literal('0')])
      .optional()
      .default('1'),
  ),
  /** The most EODHD requests one sync run may make; each costs one call of the plan's daily quota */
  EODHD_SYNC_MAX_REQUESTS: emptyString(NonNegativeNumberFromString.optional().default(100)),
  /**
   * The most EODHD requests GraphQL requests may make in a day (UTC), per server process, to fetch
   * prices the sync has not stored yet. 0 serves only stored prices.
   */
  EODHD_ON_DEMAND_MAX_REQUESTS: emptyString(NonNegativeNumberFromString.optional().default(20)),
});

const httpUrl = emptyString(zod.url({ protocol: /^https?$/ }).optional());
const optionalString = emptyString(zod.string().trim().min(1).optional());

// How people sign in. `AUTH_PUBLIC_URL` turns it on; how the values must fit together is checked in
// `src/auth/config.ts`. See docs/architecture/authentication.md.
const SignInModel = zod
  .object({
    AUTH_PUBLIC_URL: httpUrl,
    AUTH_ALLOWED_ORIGINS: optionalString,
    FRONTEND_URL: httpUrl,
    GOOGLE_SIGN_IN_CLIENT_ID: optionalString,
    GOOGLE_SIGN_IN_CLIENT_SECRET: optionalString,
    PASSKEY_RP_ID: optionalString,
    SECOND_STEP_REQUIRED_FROM: emptyString(zod.iso.date().optional()),
    MCP_RESOURCE_URL: httpUrl,
    MCP_SERVER_SECRET: emptyString(zod.string().trim().min(32).optional()),
  })
  .superRefine((data, ctx) => {
    for (const { variable, message } of signInProblems(data)) {
      ctx.addIssue({ code: 'custom', path: [variable], message });
    }
  });

// Email the server sends: sign-in links, invitations and security notices.
const EmailModel = zod
  .object({
    EMAIL_PROVIDER: emptyString(zod.enum(['postmark', 'resend', 'console']).optional()),
    EMAIL_API_KEY: optionalString,
    EMAIL_FROM: optionalString,
    FRONTEND_URL: httpUrl,
  })
  .superRefine((data, ctx) => {
    if (!data.EMAIL_PROVIDER) {
      return;
    }
    if (data.EMAIL_PROVIDER === 'console') {
      // The links it writes to the log sign people in.
      if (!data.FRONTEND_URL || !isLoopbackUrl(data.FRONTEND_URL)) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_PROVIDER'],
          message:
            'EMAIL_PROVIDER=console writes emails to the log instead of sending them, so it needs a FRONTEND_URL on localhost.',
        });
      }
      return;
    }
    for (const variable of ['EMAIL_API_KEY', 'EMAIL_FROM'] as const) {
      if (!data[variable]) {
        ctx.addIssue({
          code: 'custom',
          path: [variable],
          message: `${variable} is required when EMAIL_PROVIDER is "${data.EMAIL_PROVIDER}".`,
        });
      }
    }
  });

const FileStorageModel = zod
  .object({
    FILE_STORAGE_CONTAINER: emptyString(zod.url({ protocol: /^https$/ }).optional()),
    FILE_STORAGE_FOLDER: optionalString,
    PAGE_PICTURES_URL: httpUrl,
    MOVE_FILES_FROM_CLOUDINARY: emptyString(
      zod
        .union([
          zod.literal('all'),
          zod
            .string()
            // The id is also the name of the business's folder in the storage.
            .transform(ids =>
              ids
                .toLowerCase()
                .split(',')
                .map(id => id.trim()),
            )
            .pipe(zod.array(zod.guid())),
        ])
        .optional(),
    ),
    // Azure sets both for a server that has an identity.
    IDENTITY_ENDPOINT: optionalString,
    IDENTITY_HEADER: optionalString,
    CLOUDINARY_API_KEY: optionalString,
  })
  .superRefine((data, ctx) => {
    if (data.FILE_STORAGE_CONTAINER && data.FILE_STORAGE_FOLDER) {
      ctx.addIssue({
        code: 'custom',
        path: ['FILE_STORAGE_FOLDER'],
        message:
          'Set FILE_STORAGE_CONTAINER or FILE_STORAGE_FOLDER, not both: files are kept in one place.',
      });
    }
    if (data.FILE_STORAGE_CONTAINER && !(data.IDENTITY_ENDPOINT && data.IDENTITY_HEADER)) {
      ctx.addIssue({
        code: 'custom',
        path: ['FILE_STORAGE_CONTAINER'],
        message:
          'FILE_STORAGE_CONTAINER needs a server with a managed identity in Azure, which sets IDENTITY_ENDPOINT and IDENTITY_HEADER.',
      });
    }
    const hasOwnStorage = data.FILE_STORAGE_CONTAINER || data.FILE_STORAGE_FOLDER;
    if (data.MOVE_FILES_FROM_CLOUDINARY && !(hasOwnStorage && data.CLOUDINARY_API_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MOVE_FILES_FROM_CLOUDINARY'],
        message:
          'MOVE_FILES_FROM_CLOUDINARY needs where to move the files, FILE_STORAGE_CONTAINER or FILE_STORAGE_FOLDER, and the CLOUDINARY_ settings of the account that has them.',
      });
    }
  });

type FileStorageConfig =
  { container: string; identity: { url: string; header: string } } | { folder: string };

function toFileStorageConfig(data: zod.infer<typeof FileStorageModel>): FileStorageConfig | null {
  if (data.FILE_STORAGE_CONTAINER) {
    const identity = { url: data.IDENTITY_ENDPOINT!, header: data.IDENTITY_HEADER! };
    return { container: data.FILE_STORAGE_CONTAINER, identity };
  }
  return data.FILE_STORAGE_FOLDER ? { folder: data.FILE_STORAGE_FOLDER } : null;
}

const models = {
  postgres: PostgresModel,
  cloudinary: CloudinaryModel,
  fileStorage: FileStorageModel,
  hive: HiveModel,
  googleDrive: GoogleDriveModel,
  credentials: CredentialsModel,
  general: GeneralModel,
  signIn: SignInModel,
  email: EmailModel,
  devAuth: DevAuthModel,
  otel: OtelModel,
  gatewayControlPlane: GatewayControlPlaneModel,
  priceIndexSync: PriceIndexSyncModel,
  exchangeRatesSync: ExchangeRatesSyncModel,
  eodhd: EodhdModel,
  logging: LoggingModel,
  graphqlLimits: GraphQLLimitsModel,
};

/** The variable names a model declares; a union contributes the keys of each object option. */
function declaredKeys(model: zod.ZodType): string[] {
  if (model instanceof zod.ZodObject) {
    return Object.keys(model.shape);
  }
  if (model instanceof zod.ZodUnion) {
    return (model.options as readonly zod.ZodType[]).flatMap(declaredKeys);
  }
  return [];
}

/**
 * Every variable the schema declares. `packages/server/.env.template` must list exactly these
 * (plus a short allowlist), which `environment-template.test.ts` enforces.
 */
export const ENV_SCHEMA_KEYS: ReadonlySet<string> = new Set(
  Object.values(models).flatMap(model => declaredKeys(model)),
);

const configs = {
  postgres: models.postgres.safeParse(process.env),
  cloudinary: models.cloudinary.safeParse(process.env),
  fileStorage: models.fileStorage.safeParse(process.env),
  hive: models.hive.safeParse(process.env),
  googleDrive: models.googleDrive.safeParse(process.env),
  credentials: models.credentials.safeParse(process.env),
  general: models.general.safeParse(process.env),
  signIn: models.signIn.safeParse(process.env),
  email: models.email.safeParse(process.env),
  devAuth: models.devAuth.safeParse(process.env),
  otel: models.otel.safeParse(process.env),
  gatewayControlPlane: models.gatewayControlPlane.safeParse(process.env),
  priceIndexSync: models.priceIndexSync.safeParse(process.env),
  exchangeRatesSync: models.exchangeRatesSync.safeParse(process.env),
  eodhd: models.eodhd.safeParse(process.env),
  logging: models.logging.safeParse(process.env),
  graphqlLimits: models.graphqlLimits.safeParse(process.env),
};

const environmentErrors: Array<string> = [];

for (const config of Object.values(configs)) {
  if (config.success === false) {
    environmentErrors.push(JSON.stringify(config.error.format(), null, 4));
  }
}

if (environmentErrors.length) {
  const fullError = environmentErrors.join(`\n`);
  console.error('❌ Invalid environment variables:', fullError);
  process.exit(1);
}

function extractConfig<Output>(config: zod.ZodSafeParseResult<Output>): Output {
  if (!config.success) {
    throw new Error('Something went wrong.');
  }
  return config.data;
}

const postgres = extractConfig(configs.postgres);

/**
 * Lowest ceiling that cannot reclaim a client mid-query: a long query bumps
 * activity only at its start and end, so a ceiling below the statement timeout
 * would reclaim a connection out from under a query that is still running. The
 * margin keeps a query that runs right up to the statement timeout from being
 * caught at the boundary.
 */
const longQueryFloorMs = postgres.POSTGRES_STATEMENT_TIMEOUT_MS + 30_000;
const cloudinary = extractConfig(configs.cloudinary);
const fileStorage = extractConfig(configs.fileStorage);
const hive = extractConfig(configs.hive);
const googleDrive = extractConfig(configs.googleDrive);
const credentials = extractConfig(configs.credentials);
const general = extractConfig(configs.general);
const signIn = extractConfig(configs.signIn);
const email = extractConfig(configs.email);
const devAuth = extractConfig(configs.devAuth);
const otel = extractConfig(configs.otel);
const gatewayControlPlane = extractConfig(configs.gatewayControlPlane);
const priceIndexSync = extractConfig(configs.priceIndexSync);
const exchangeRatesSync = extractConfig(configs.exchangeRatesSync);
const eodhd = extractConfig(configs.eodhd);
const logging = extractConfig(configs.logging);
const graphqlLimits = extractConfig(configs.graphqlLimits);

export const env = {
  postgres: {
    host: postgres.POSTGRES_HOST,
    port: postgres.POSTGRES_PORT,
    db: postgres.POSTGRES_DB,
    user: postgres.POSTGRES_USER,
    password: postgres.POSTGRES_PASSWORD,
    ssl: postgres.POSTGRES_SSL === '1',
    max: postgres.POSTGRES_MAX_CLIENTS,
    connectionTimeoutMs: postgres.POSTGRES_CONNECTION_TIMEOUT_MS,
    statementTimeoutMs: postgres.POSTGRES_STATEMENT_TIMEOUT_MS,
    idleInTransactionTimeoutMs: postgres.POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    idleTimeoutMs: postgres.POSTGRES_IDLE_TIMEOUT_MS,
    clientMaxIdleMs: postgres.POSTGRES_CLIENT_MAX_IDLE_MS,
    // Both floored at `longQueryFloorMs` rather than merely documented as
    // needing to clear it: these apply while a request is still executing, so a
    // query may well be running when the watchdog sweeps.
    activeClientMaxIdleMs: Math.max(
      postgres.POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS ?? postgres.POSTGRES_CLIENT_MAX_IDLE_MS,
      postgres.POSTGRES_CLIENT_MAX_IDLE_MS,
      longQueryFloorMs,
    ),
    abortedClientMaxIdleMs: Math.max(
      postgres.POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS,
      longQueryFloorMs,
    ),
    watchdogIntervalMs:
      postgres.POSTGRES_WATCHDOG_INTERVAL_MS ??
      Math.min(postgres.POSTGRES_CLIENT_MAX_IDLE_MS, 30_000),
    monitorIntervalMs: postgres.POSTGRES_MONITOR_INTERVAL_MS,
  },
  cloudinary: cloudinary?.CLOUDINARY_API_KEY
    ? {
        name: cloudinary.CLOUDINARY_NAME!,
        apiKey: cloudinary.CLOUDINARY_API_KEY!,
        apiSecret: cloudinary.CLOUDINARY_API_SECRET!,
      }
    : undefined,
  /** Where the server keeps new files of documents itself; null while Cloudinary gets them. */
  fileStorage: toFileStorageConfig(fileStorage),
  /** The service that draws the pages of files that the server keeps itself (`packages/page-pictures`). */
  pagePicturesUrl: fileStorage.PAGE_PICTURES_URL ?? null,
  /** Whose files the server moves from Cloudinary to where it keeps new ones: of these businesses. */
  moveFilesFromCloudinary: fileStorage.MOVE_FILES_FROM_CLOUDINARY ?? null,
  hive: hive?.HIVE_TOKEN
    ? {
        hiveToken: hive.HIVE_TOKEN!,
      }
    : undefined,
  googleDrive: googleDrive?.GOOGLE_DRIVE_API_KEY
    ? {
        driveApiKey: googleDrive.GOOGLE_DRIVE_API_KEY!,
      }
    : undefined,
  credentialsEncryptionKey: credentials.CREDENTIALS_ENCRYPTION_KEY,
  general: {
    frontendUrl: general?.FRONTEND_URL,
    serverPort: general?.SERVER_PORT ?? 4000,
  },
  /** How people sign in; null when nobody can. */
  signIn: toSignInConfig(signIn),
  /** How the server sends email; null when it sends none. */
  email: email.EMAIL_PROVIDER
    ? {
        provider: email.EMAIL_PROVIDER,
        apiKey: email.EMAIL_API_KEY ?? '',
        from: email.EMAIL_FROM ?? 'Accounter <accounter@localhost>',
      }
    : null,
  devAuth: {
    enabled: devAuth.ALLOW_DEV_AUTH === '1',
  },
  otel: {
    enabled: otel.OTEL_ENABLED === '1',
    serviceName: otel.OTEL_SERVICE_NAME,
    serviceNamespace: otel.OTEL_SERVICE_NAMESPACE,
    deploymentEnv: otel.OTEL_DEPLOYMENT_ENV,
    exporterEndpoint: otel.OTEL_EXPORTER_OTLP_ENDPOINT,
    exporterHeaders: otel.OTEL_EXPORTER_OTLP_HEADERS,
    tracesSampler: otel.OTEL_TRACES_SAMPLER,
    tracesSamplerArg:
      (otel.OTEL_TRACES_SAMPLER === 'parentbased_traceidratio' ||
        otel.OTEL_TRACES_SAMPLER === 'traceidratio') &&
      otel.OTEL_TRACES_SAMPLER_ARG !== undefined
        ? Number(otel.OTEL_TRACES_SAMPLER_ARG)
        : undefined,
    startupStrict: otel.OTEL_STARTUP_STRICT === 'true',
  },
  gatewayControlPlane: {
    token: gatewayControlPlane.GATEWAY_CP_TOKEN,
  },
  priceIndexSync: {
    enabled: priceIndexSync.PRICE_INDEX_SYNC_ENABLED === '1',
  },
  exchangeRatesSync: {
    enabled: exchangeRatesSync.EXCHANGE_RATES_SYNC_ENABLED === '1',
  },
  eodhd: {
    apiToken: eodhd.EODHD_API_TOKEN,
    syncEnabled: eodhd.EODHD_SYNC_ENABLED === '1',
    maxRequestsPerSync: eodhd.EODHD_SYNC_MAX_REQUESTS,
    maxOnDemandRequestsPerDay: eodhd.EODHD_ON_DEMAND_MAX_REQUESTS,
  },
  logging: {
    level: logging.SERVER_LOG_LEVEL,
    moduleLevels: logging.SERVER_LOG_LEVEL_OVERRIDES,
    release: logging.RELEASE ?? logging.RENDER_GIT_COMMIT,
  },
  graphqlLimits: {
    depth: graphqlLimits.GRAPHQL_MAX_DEPTH,
    aliases: graphqlLimits.GRAPHQL_MAX_ALIASES,
    rootFields: graphqlLimits.GRAPHQL_MAX_ROOT_FIELDS,
    fields: graphqlLimits.GRAPHQL_MAX_FIELDS,
  },
} as const;

/** The settings {@link watchdogCeilingProblems} checks. */
export type WatchdogCeilingSettings = Pick<
  (typeof env)['postgres'],
  | 'idleInTransactionTimeoutMs'
  | 'clientMaxIdleMs'
  | 'activeClientMaxIdleMs'
  | 'abortedClientMaxIdleMs'
  | 'watchdogIntervalMs'
>;

/**
 * Every leak-watchdog ceiling must leave the watchdog time to act before
 * Postgres does.
 *
 * Postgres terminates a session left `idle in transaction` for
 * `idleInTransactionTimeoutMs`. A leaked client is noticed by the watchdog only
 * on a sweep, so up to one interval after its ceiling has passed; a second
 * interval of margin absorbs timer drift and a sweep that lands just short. If
 * Postgres wins that race, the connection is dropped through the client's error
 * handler instead, and the watchdog's line — the one that names the last query
 * and the leaking operation — is never written. That is what happened in the
 * 2026-10-09 production logs (#4871): 19 sessions killed, no watchdog lines.
 *
 * @returns one message per ceiling that is too high; empty when all are fine.
 */
export function watchdogCeilingProblems(settings: WatchdogCeilingSettings): string[] {
  const margin = 2 * settings.watchdogIntervalMs;
  const limit = settings.idleInTransactionTimeoutMs - margin;
  const ceilings: Array<[name: string, value: number, note?: string]> = [
    ['POSTGRES_CLIENT_MAX_IDLE_MS', settings.clientMaxIdleMs],
    [
      'POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS',
      settings.activeClientMaxIdleMs,
      'defaults to POSTGRES_CLIENT_MAX_IDLE_MS; never lower than it or POSTGRES_STATEMENT_TIMEOUT_MS + 30s',
    ],
    [
      'POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS',
      settings.abortedClientMaxIdleMs,
      'never lower than POSTGRES_STATEMENT_TIMEOUT_MS + 30s',
    ],
  ];

  return ceilings
    .filter(([, value]) => value > limit)
    .map(
      ([name, value, note]) =>
        `${name} is effectively ${value}ms${note ? ` (${note})` : ''}, but must be at most ` +
        `${limit}ms: POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS (${settings.idleInTransactionTimeoutMs}ms) ` +
        `minus two watchdog sweeps (2 x ${settings.watchdogIntervalMs}ms). Lower the ceiling or raise ` +
        `the idle-in-transaction timeout.`,
    );
}

const watchdogProblems = watchdogCeilingProblems(env.postgres);
if (watchdogProblems.length) {
  console.error('❌ Invalid environment variables:', watchdogProblems.join('\n'));
  process.exit(1);
}
