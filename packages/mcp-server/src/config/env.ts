import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import zod from 'zod';
import { localDevAuthRefusals } from '../auth/local-dev-auth.js';
import { loadEnvFiles } from './env-files.js';

/**
 * Environment configuration for the Accounter MCP server.
 *
 * All configuration is validated at startup with a strict schema. Missing
 * required variables or malformed values cause the process to exit immediately
 * with a clear, actionable error (fail-fast) rather than failing later at
 * request time.
 *
 * Every variable is documented in `packages/mcp-server/.env.template` (and the README's
 * configuration table); `__tests__/env-template.test.ts` keeps both in sync with {@link envSchema}.
 *
 * Secrets are never embedded here; they are supplied via the environment only.
 */

/** Treat an empty string (`''`) as `undefined` so defaults apply cleanly. */
const emptyStringAsUndefined = <T extends zod.ZodType>(input: T) =>
  zod.preprocess((value: unknown) => (value === '' ? undefined : value), input);

const booleanFlag = (defaultValue: '0' | '1') =>
  emptyStringAsUndefined(
    zod
      .union([zod.literal('1'), zod.literal('0')])
      .optional()
      .default(defaultValue),
  );

/**
 * Strict schema for the raw process environment. `.strict()` is intentionally
 * NOT used here because the ambient environment contains many unrelated
 * variables; instead we only read the keys we know about.
 */
export const envSchema = zod
  .object({
    // --- Required (no safe default) ---
    MCP_PUBLIC_BASE_URL: zod.url({ message: 'MCP_PUBLIC_BASE_URL must be a valid URL' }),
    GRAPHQL_UPSTREAM_URL: zod.url({ message: 'GRAPHQL_UPSTREAM_URL must be a valid URL' }),

    // --- Where people sign in: at least one of the two pairs is required ---
    // At Accounter. The same two values as the API's own variables of these names.
    AUTH_PUBLIC_URL: emptyStringAsUndefined(
      zod.url({ message: 'AUTH_PUBLIC_URL must be a valid URL' }).optional(),
    ),
    MCP_SERVER_SECRET: emptyStringAsUndefined(
      zod
        .string()
        .min(32, { message: 'MCP_SERVER_SECRET must have at least 32 characters' })
        .optional(),
    ),
    // At Auth0. With both pairs set, new connections go to Accounter, and the tokens of Auth0
    // that assistants already have keep working.
    AUTH0_ISSUER_URL: emptyStringAsUndefined(
      zod.url({ message: 'AUTH0_ISSUER_URL must be a valid URL' }).optional(),
    ),
    AUTH0_AUDIENCE: emptyStringAsUndefined(zod.string().optional()),

    // --- Optional with secure defaults ---
    MCP_SERVER_PORT: emptyStringAsUndefined(
      zod.coerce.number().int().positive().max(65_535).optional().default(3100),
    ),
    MCP_ENABLED: booleanFlag('1'),
    // Tool allowlist: an empty value imposes no restriction (every registered
    // tool is exposed); a non-empty value restricts `tools/list` and `tools/call`
    // to exactly the named tools. Enforced in `mcp/handler.ts` via
    // `tools/allowlist.ts`. When narrowing, keep `accounter_search` in the set: the model
    // finds what to ask for with it.
    MCP_TOOL_ALLOWLIST: emptyStringAsUndefined(zod.string().optional().default('')),
    // Master switch for mutating tools. Defaults to OFF so upgrading a running
    // deployment never silently grants the model write access: an operator has
    // to opt in per environment. Orthogonal to (and evaluated together with)
    // MCP_TOOL_ALLOWLIST — turning writes on still respects a narrowed allowlist,
    // and a write tool named in the allowlist stays hidden while this is off.
    MCP_ENABLE_WRITE_TOOLS: booleanFlag('0'),
    AUTH0_JWKS_URL: emptyStringAsUndefined(
      zod.url({ message: 'AUTH0_JWKS_URL must be a valid URL' }).optional(),
    ),
    GRAPHQL_UPSTREAM_TIMEOUT_MS: emptyStringAsUndefined(
      zod.coerce.number().int().positive().max(120_000).optional().default(10_000),
    ),
    // Budget for an operation a model runs. One an agent composed can be as heavy
    // as a report, and a mutation can ingest a document (download, upload, OCR)
    // before it writes. The ordinary budget is sized for a database read (the
    // membership lookup, schema search) and would expire before those finish.
    GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS: emptyStringAsUndefined(
      zod.coerce.number().int().positive().max(900_000).optional().default(300_000),
    ),
    MCP_RATE_LIMIT_CONFIG: emptyStringAsUndefined(zod.string().optional().default('')),
    // Local development only: authenticate every request as this `business_users.user_id` and
    // send it upstream as `X-Dev-Auth` instead of a bearer token. Unset (the default) is off.
    // `parseEnv` refuses it unless the upstream and the public URL are both on loopback and
    // NODE_ENV is not production. See `../auth/local-dev-auth.ts`.
    MCP_LOCAL_DEV_AUTH_USER_ID: emptyStringAsUndefined(
      zod.guid({ message: 'MCP_LOCAL_DEV_AUTH_USER_ID must be a UUID' }).optional(),
    ),

    // --- OpenTelemetry (traces exported over OTLP/HTTP to Grafana Tempo) ---
    // Mirrors the main server's OTEL_* configuration so both services share one
    // Grafana backend and the same conventions. Disabled by default; when enabled
    // the exporter endpoint is required. See `../telemetry/builder.ts`.
    OTEL_ENABLED: booleanFlag('0'),
    OTEL_SERVICE_NAME: emptyStringAsUndefined(
      zod.string().optional().default('accounter-mcp-server'),
    ),
    OTEL_SERVICE_NAMESPACE: emptyStringAsUndefined(zod.string().optional().default('accounter')),
    // No schema default: it falls back to NODE_ENV in `parseEnv`, read from the same source, so
    // a NODE_ENV that `.env` supplies counts too. (A default here would read `process.env` when
    // the module is imported, before `loadEnv` reads the `.env` file.)
    OTEL_DEPLOYMENT_ENV: emptyStringAsUndefined(zod.string().optional()),
    OTEL_EXPORTER_OTLP_ENDPOINT: emptyStringAsUndefined(zod.string().optional()),
    OTEL_EXPORTER_OTLP_HEADERS: emptyStringAsUndefined(zod.string().optional()),
    OTEL_TRACES_SAMPLER: emptyStringAsUndefined(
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
    OTEL_TRACES_SAMPLER_ARG: emptyStringAsUndefined(zod.string().optional()),
    OTEL_STARTUP_STRICT: emptyStringAsUndefined(
      zod.union([zod.literal('true'), zod.literal('false')]).optional(),
    ),
  })
  .refine(data => !!data.AUTH_PUBLIC_URL || !!data.AUTH0_ISSUER_URL, {
    // Also when something else is missing, so that one start reports everything.
    when: () => true,
    path: ['AUTH_PUBLIC_URL'],
    message:
      'Set AUTH_PUBLIC_URL and MCP_SERVER_SECRET (people sign in at Accounter), AUTH0_ISSUER_URL and AUTH0_AUDIENCE (at Auth0), or all four.',
  })
  .refine(data => !!data.AUTH_PUBLIC_URL === !!data.MCP_SERVER_SECRET, {
    path: ['MCP_SERVER_SECRET'],
    message: 'AUTH_PUBLIC_URL and MCP_SERVER_SECRET must be set together.',
  })
  .refine(data => !!data.AUTH0_ISSUER_URL === !!data.AUTH0_AUDIENCE, {
    path: ['AUTH0_AUDIENCE'],
    message: 'AUTH0_ISSUER_URL and AUTH0_AUDIENCE must be set together.',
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

export type RawEnv = zod.infer<typeof envSchema>;

/** Typed, normalized configuration object consumed by the rest of the server. */
export interface AppConfig {
  server: {
    port: number;
    /** Public origin without a trailing slash. */
    publicBaseUrl: string;
    enabled: boolean;
    /** Parsed tool allowlist; empty array means "no restriction" (all tools). */
    toolAllowlist: readonly string[];
    /** Whether mutating (write) tools are exposed at all. Off by default. */
    writeToolsEnabled: boolean;
  };
  /**
   * Local dev-auth mode (`MCP_LOCAL_DEV_AUTH_USER_ID`), or `null` when off (the default). When
   * set, requests are not authenticated: each acts as `userId`. See `auth/local-dev-auth.ts`.
   */
  localDevAuth: { userId: string } | null;
  /** Accounter's own OAuth server, or `null` while people connect with Auth0 only. */
  accounterAuth: {
    /** The API's public origin. Where clients send people to sign in, and the tokens' issuer. */
    issuerUrl: string;
    jwksUrl: string;
    /** What this server proves itself with to the API (`upstream/fetch.ts`). */
    serverSecret: string;
  } | null;
  /** Auth0, or `null` where its tokens are no longer accepted. */
  auth0: {
    issuerUrl: string;
    audience: string;
    jwksUrl: string;
  } | null;
  upstream: {
    graphqlUrl: string;
    timeoutMs: number;
    /** Budget for operations a tool marks long-running (document ingestion, VAT report). */
    longTimeoutMs: number;
  };
  rateLimit: {
    /** Raw `MCP_RATE_LIMIT_CONFIG` JSON; parsed by `parseRateLimitConfig` in `rate-limit/limiter.ts`. */
    raw: string;
  };
  otel: {
    /** Master switch; when false the telemetry SDK is never started. */
    enabled: boolean;
    /** `service.name` resource attribute. */
    serviceName: string;
    /** `service.namespace` resource attribute. */
    serviceNamespace: string;
    /** `deployment.environment.name` resource attribute. */
    deploymentEnv: string;
    /** OTLP/HTTP traces endpoint (e.g. `http://localhost:4318/v1/traces`). */
    exporterEndpoint: string | undefined;
    /** OTLP exporter headers as a raw `key=value,key=value` string. */
    exporterHeaders: string | undefined;
    /** Trace sampler strategy. */
    tracesSampler:
      | 'parentbased_traceidratio'
      | 'always_on'
      | 'always_off'
      | 'traceidratio'
      | 'parentbased_always_on'
      | 'parentbased_always_off';
    /** Ratio (0–1) for the ratio-based samplers; undefined otherwise. */
    tracesSamplerArg: number | undefined;
    /** When true, a telemetry startup failure aborts the process. */
    startupStrict: boolean;
  };
}

/** Thrown when environment validation fails. Carries a human-readable report. */
export class EnvValidationError extends Error {
  constructor(public readonly report: string) {
    super(`Invalid environment configuration:\n${report}`);
    this.name = 'EnvValidationError';
  }
}

const stripTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

const ensureTrailingSlash = (url: string): string => `${stripTrailingSlash(url)}/`;

const deriveJwksUrl = (issuerUrl: string): string =>
  new URL('.well-known/jwks.json', ensureTrailingSlash(issuerUrl)).toString();

/**
 * Validate a raw environment source and build the typed config. Throws
 * {@link EnvValidationError} on any validation failure. Pure and side-effect
 * free, so it is directly unit-testable.
 */
export function parseEnv(source: NodeJS.ProcessEnv): AppConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(JSON.stringify(zod.treeifyError(result.error), null, 2));
  }

  const raw = result.data;

  if (raw.MCP_LOCAL_DEV_AUTH_USER_ID !== undefined) {
    const refusals = localDevAuthRefusals({
      upstreamUrl: raw.GRAPHQL_UPSTREAM_URL,
      publicBaseUrl: raw.MCP_PUBLIC_BASE_URL,
      nodeEnv: source.NODE_ENV,
    });
    if (refusals.length > 0) {
      throw new EnvValidationError(refusals.join('\n'));
    }
  }

  return {
    server: {
      port: raw.MCP_SERVER_PORT,
      publicBaseUrl: stripTrailingSlash(raw.MCP_PUBLIC_BASE_URL),
      enabled: raw.MCP_ENABLED === '1',
      toolAllowlist: raw.MCP_TOOL_ALLOWLIST.split(',')
        .map(name => name.trim())
        .filter(Boolean),
      writeToolsEnabled: raw.MCP_ENABLE_WRITE_TOOLS === '1',
    },
    localDevAuth:
      raw.MCP_LOCAL_DEV_AUTH_USER_ID === undefined
        ? null
        : { userId: raw.MCP_LOCAL_DEV_AUTH_USER_ID.toLowerCase() },
    accounterAuth:
      raw.AUTH_PUBLIC_URL && raw.MCP_SERVER_SECRET
        ? {
            issuerUrl: new URL(raw.AUTH_PUBLIC_URL).origin,
            jwksUrl: new URL('/oauth/jwks', raw.AUTH_PUBLIC_URL).toString(),
            serverSecret: raw.MCP_SERVER_SECRET,
          }
        : null,
    auth0:
      raw.AUTH0_ISSUER_URL && raw.AUTH0_AUDIENCE
        ? {
            issuerUrl: ensureTrailingSlash(raw.AUTH0_ISSUER_URL),
            audience: raw.AUTH0_AUDIENCE,
            jwksUrl: raw.AUTH0_JWKS_URL ?? deriveJwksUrl(raw.AUTH0_ISSUER_URL),
          }
        : null,
    upstream: {
      graphqlUrl: raw.GRAPHQL_UPSTREAM_URL,
      timeoutMs: raw.GRAPHQL_UPSTREAM_TIMEOUT_MS,
      longTimeoutMs: Math.max(
        raw.GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS,
        raw.GRAPHQL_UPSTREAM_TIMEOUT_MS,
      ),
    },
    rateLimit: {
      raw: raw.MCP_RATE_LIMIT_CONFIG,
    },
    otel: {
      enabled: raw.OTEL_ENABLED === '1',
      serviceName: raw.OTEL_SERVICE_NAME,
      serviceNamespace: raw.OTEL_SERVICE_NAMESPACE,
      deploymentEnv: raw.OTEL_DEPLOYMENT_ENV ?? source.NODE_ENV ?? 'development',
      exporterEndpoint: raw.OTEL_EXPORTER_OTLP_ENDPOINT,
      exporterHeaders: raw.OTEL_EXPORTER_OTLP_HEADERS,
      tracesSampler: raw.OTEL_TRACES_SAMPLER,
      tracesSamplerArg:
        (raw.OTEL_TRACES_SAMPLER === 'parentbased_traceidratio' ||
          raw.OTEL_TRACES_SAMPLER === 'traceidratio') &&
        raw.OTEL_TRACES_SAMPLER_ARG !== undefined
          ? Number(raw.OTEL_TRACES_SAMPLER_ARG)
          : undefined,
      startupStrict: raw.OTEL_STARTUP_STRICT === 'true',
    },
  };
}

/**
 * Load `.env` (package-root relative, or `TEST_ENV_FILE` when set) and validate.
 * On failure, prints a clear report and exits the process (fail-fast startup).
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  // Fills the caller-provided source (process.env by default), so a custom source is honoured
  // end to end. Prints nothing, so a validation failure is the first thing reported.
  loadEnvFiles(
    process.env.TEST_ENV_FILE && process.env.TEST_ENV_FILE.trim() !== ''
      ? process.env.TEST_ENV_FILE
      : [resolve(packageRoot, '.env')],
    source,
  );

  try {
    return parseEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) {
      // oxlint-disable-next-line no-console
      console.error('[env] Invalid environment variables:\n' + error.report);
      process.exit(1);
    }
    throw error;
  }
}

let cachedConfig: AppConfig | undefined;

/**
 * Lazily load and memoize the validated configuration. Deferring the load keeps
 * merely importing this module side-effect free (so unit tests can import the
 * pure helpers without triggering fail-fast `process.exit`), while the first
 * real access still fails fast on a bad environment.
 */
export function getEnv(): AppConfig {
  cachedConfig ??= loadEnv();
  return cachedConfig;
}

/** Test-only hook to reset the memoized config. */
export function resetEnvCache(): void {
  cachedConfig = undefined;
}

/**
 * Validated, typed configuration for this process. Access is lazy: the
 * environment is loaded and validated on first property read.
 */
export const env: AppConfig = new Proxy({} as AppConfig, {
  get: (_target, property: keyof AppConfig) => getEnv()[property],
}) as AppConfig;
