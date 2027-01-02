import { createServer } from 'node:http';
import { createYoga, useReadinessCheck } from 'graphql-yoga';
import pg from 'pg';
import { shutdownTelemetry, startTelemetry } from './telemetry/index.js';
import 'reflect-metadata';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { useHive } from '@graphql-hive/yoga';
import { useDeferStream } from '@graphql-yoga/plugin-defer-stream';
import { useOperationLimits } from '@accounter/yoga-plugin-agent-api';
import { isSameSite } from './auth/config.js';
import { createOAuthServer } from './auth/oauth/server.js';
import { signInPlugin } from './auth/sign-in-plugin.js';
import { backupPlugin } from './backup/backup-plugin.js';
import { env } from './environment.js';
import { cleanUpSignInData } from './jobs/clean-up-sign-in-data.js';
import { cleanupExpiredInvitations, type Logger } from './jobs/cleanup-expired-invitations.js';
import { scheduleDailyAtUtc, scheduleEvery } from './jobs/utils.js';
import { createGraphQLApp } from './modules-app.js';
import { BoiExchangeRatesClient } from './modules/app-providers/boi-exchange-rates-client.js';
import { CbsPriceIndexClient } from './modules/app-providers/cbs-price-index-client.js';
import { DBProvider } from './modules/app-providers/db.provider.js';
import { EodhdClient } from './modules/app-providers/eodhd-client.js';
import { listenToConnections } from './modules/app-providers/hold-connection.js';
import { IsraeliCorporationsRegistryClient } from './modules/app-providers/israeli-corporations-registry.js';
import { startTenantDbClientWatchdog } from './modules/app-providers/tenant-db-client.js';
import { OAuthRecordsProvider } from './modules/auth/providers/oauth-records.provider.js';
import { CompanyRegistrySyncProvider } from './modules/authority-records/providers/company-registry-sync.provider.js';
import { ExchangeRatesSyncProvider } from './modules/exchange-rates/providers/exchange-rates-sync.provider.js';
import { SecurityEodPricesSyncProvider } from './modules/foreign-securities/providers/security-eod-prices-sync.provider.js';
import { PriceIndexSyncProvider } from './modules/price-indexes/providers/price-index-sync.provider.js';
import { silenceAbandonedRequests } from './observability/abandoned-request.js';
import {
  logContextFields,
  withLogContext,
  withoutLogContext,
} from './observability/log-context.js';
import {
  createYogaLogger,
  getLogger,
  knownLogModules,
  LOG_SCOPES,
  serializeError,
  setLogBaseFields,
  setLogContextProvider,
  setLogLevel,
  setModuleLogLevels,
} from './observability/log.js';
import { startPoolMonitor } from './observability/pool-monitor.js';
import { agentPlugins } from './plugins/agent-plugins.js';
import { authPlugin } from './plugins/auth-plugin.js';
import { correlationIdPlugin, yogaRequestIdOptions } from './plugins/correlation-id-plugin.js';
import { corsOptionsFor } from './plugins/cors.js';
import { dbCleanupPlugin } from './plugins/db-cleanup-plugin.js';
import { useReadOnlyRoles } from './plugins/read-only-role-plugin.js';
import { requestLogPlugin } from './plugins/request-log-plugin.js';
import { pgTypeParsers } from './shared/helpers/pg-type-parsers.js';
import { AccounterContext } from './shared/types/index.js';

const { log } = getLogger(import.meta.url);
// Infra scopes inside this file: the shared pool, and process shutdown (signals and crashes)
const { log: dbLog } = getLogger(import.meta.url, { module: LOG_SCOPES.db });
const { log: shutdownLog } = getLogger(import.meta.url, { module: LOG_SCOPES.shutdown });
// The scheduled jobs (invitation cleanup, price-index sync) log through the adapter in `main()`
const { log: jobsLog } = getLogger(import.meta.url, { module: LOG_SCOPES.jobs });

const { Pool } = pg;
const HOUR_IN_MS = 60 * 60 * 1000;
const DAY_IN_MS = 24 * HOUR_IN_MS;
const CLEANUP_SCHEDULE_HOUR_UTC = 2;
const CLEANUP_SCHEDULE_MINUTE_UTC = 0;
// CBS publishes price indexes at 18:30 Israel time (14:00 on Fridays); 17:00 UTC is after both in
// either DST state
const PRICE_INDEX_SYNC_HOUR_UTC = 17;
const PRICE_INDEX_SYNC_MINUTE_UTC = 0;
// The Companies Registrar's open data changes rarely and is read once a day per business, at a
// quiet hour in Israel.
const COMPANY_REGISTRY_SYNC_HOUR_UTC = 1;
const COMPANY_REGISTRY_SYNC_MINUTE_UTC = 20;
// BOI publishes a business day's representative rates around 15:30 Israel time, and the sync keeps
// only days before today in Israel (today's rate can still change). Right after midnight in Israel
// (00:30 in winter, 01:30 in summer) the day that just ended is in.
const EXCHANGE_RATES_SYNC_HOUR_UTC = 22;
const EXCHANGE_RATES_SYNC_MINUTE_UTC = 30;
// EODHD loads a day's closes a few hours after each market shuts: Wall Street closes at 21:00 UTC
// (20:00 in summer). The sync keeps only days before today in Israel, so by 03:10 UTC both the
// European and the US closes of the day that just ended are in.
const EODHD_SYNC_HOUR_UTC = 3;
const EODHD_SYNC_MINUTE_UTC = 10;

async function main() {
  // From SERVER_LOG_LEVEL (default `info`), never from `DEBUG`. One level for this server's own
  // structured logs, Yoga and Hive (which forwards its logs to Yoga's logger).
  setLogLevel(env.logging.level);
  setModuleLogLevels(env.logging.moduleLevels);
  // Origin fields on every line, alongside the per-file `module` / `component` from `getLogger`.
  setLogBaseFields({
    service: 'accounter-server',
    env: env.otel.deploymentEnv,
    release: env.logging.release,
  });
  // The current request's ids (`requestId`, `operationName`, `userId`, …) on every line written
  // while handling it; see `withLogContext` below.
  setLogContextProvider(logContextFields);
  silenceAbandonedRequests();
  const knownModules = knownLogModules();
  for (const module of Object.keys(env.logging.moduleLevels)) {
    if (!knownModules.has(module)) {
      log('warn', 'log-level-override-unknown-module', { overrideModule: module });
    }
  }

  await startTelemetry();

  // Create a shared connection pool for the entire application
  const pool = new Pool({
    user: env.postgres.user,
    password: env.postgres.password,
    host: env.postgres.host,
    port: Number(env.postgres.port),
    database: env.postgres.db,
    // `true` also verifies the server's certificate, against the CAs Node trusts.
    ssl: env.postgres.ssl,
    max: env.postgres.max, // maximum number of clients in the pool
    // Names this app's connections in pg_stat_activity, so a session can be
    // attributed without guessing from client_addr.
    application_name: 'accounter-server',
    // Never queue for a connection indefinitely: without this, an exhausted
    // pool makes every request hang silently and forever.
    connectionTimeoutMillis: env.postgres.connectionTimeoutMs,
    statement_timeout: env.postgres.statementTimeoutMs,
    // Server-side backstop: Postgres reclaims a session abandoned mid-transaction.
    idle_in_transaction_session_timeout: env.postgres.idleInTransactionTimeoutMs,
    // Retire idle connections before the database or an intermediary kills them
    // from the far side — a connection killed while idle stays in the pool and
    // fails the *next* request that checks it out, which is why only the first
    // request after a quiet period failed (#4348).
    idleTimeoutMillis: env.postgres.idleTimeoutMs,
    // Detect connections silently dropped by an intermediary rather than
    // discovering it on the next query.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    // Keep `date` columns as `yyyy-mm-dd` strings instead of server-local `Date`s (#4560).
    types: pgTypeParsers,
  });
  listenToConnections(pool);

  if (env.signIn) {
    const { publicUrl, frontendUrl, google, mcp } = env.signIn;
    log('info', 'sign-in-configured', {
      publicUrl,
      google: !!google,
      email: env.email?.provider ?? null,
      mcp: !!mcp,
    });
    if (!isSameSite(publicUrl, frontendUrl)) {
      log('warn', 'sign-in-across-sites', {
        publicUrl,
        frontendUrl,
        detail:
          'browsers keep the session cookie out of requests between two sites: nobody stays signed in until AUTH_PUBLIC_URL and FRONTEND_URL are on one domain',
      });
    }
  } else {
    log(env.devAuth.enabled ? 'info' : 'warn', 'sign-in-not-configured', {
      detail: 'nobody can sign in until AUTH_PUBLIC_URL is set; programs with an API key still can',
    });
  }

  const dbProvider = new DBProvider(pool);

  // Tenant isolation lives in RLS policies, which a superuser or BYPASSRLS role skips. Say so up
  // front, so "I see every business" is explained in the first log line rather than debugged in
  // the resolvers: a local copy of production run as `postgres` does exactly that (guide:
  // docs/operations/prod-db-local-copy.md). Not fatal: the dev database and tests run as postgres.
  void dbProvider
    .connectedRoleBypassesRls()
    .then(bypasses => {
      if (bypasses) {
        log('warn', 'db-role-bypasses-rls', {
          user: env.postgres.user,
          database: env.postgres.db,
          detail:
            'this role is a superuser or BYPASSRLS: tenant isolation is not enforced, and every request sees every business',
        });
      }
    })
    .catch(error => {
      log('warn', 'db-role-rls-check-failed', { error: serializeError(error) });
    });

  // Reclaim any request-scoped connection whose owner disappeared without
  // disposing it. Disposal is driven by request lifecycle hooks, and the bug
  // class this guards against is precisely a hook that never fires — so this
  // sweep deliberately trusts none of them.
  const dbClientWatchdog = startTenantDbClientWatchdog({
    maxIdleMs: env.postgres.clientMaxIdleMs,
    activeMaxIdleMs: env.postgres.activeClientMaxIdleMs,
    abortedMaxIdleMs: env.postgres.abortedClientMaxIdleMs,
    intervalMs: env.postgres.watchdogIntervalMs,
    onLeak: ({
      idleMs,
      lastQuery,
      operationInFlight,
      requestAborted,
      operationName,
      requestId,
    }) => {
      dbLog('error', 'db-leaked-connection-reclaimed', {
        idleMs,
        // `aborted`: the caller hung up and the deferred disposal never completed.
        // `in-flight`: the operation is still marked as executing.
        state: requestAborted ? 'aborted' : operationInFlight ? 'in-flight' : 'idle',
        lastQuery: lastQuery ?? null,
        operationName: operationName ?? null,
        requestId: requestId ?? null,
      });
    },
  });

  const poolMonitor =
    env.postgres.monitorIntervalMs > 0
      ? startPoolMonitor({
          pool,
          intervalMs: env.postgres.monitorIntervalMs,
          max: env.postgres.max,
        })
      : null;
  // A plain-object `meta` becomes the record's fields; anything else (an array of results) goes
  // under `meta`.
  const metaFields = (meta: unknown) =>
    meta === undefined
      ? undefined
      : typeof meta === 'object' && meta !== null && !Array.isArray(meta)
        ? (meta as Record<string, unknown>)
        : { meta };
  const logger: Logger = {
    info: (message, meta) => jobsLog('info', message, metaFields(meta)),
    error: (message, meta) => jobsLog('error', message, metaFields(meta)),
  };

  const priceIndexSync = new PriceIndexSyncProvider(dbProvider, new CbsPriceIndexClient());
  const runPriceIndexSync = async () => {
    try {
      const results = await priceIndexSync.sync();
      logger.info('Price index sync complete', results);
    } catch (error) {
      logger.error('Price index sync failed', { error });
    }
  };
  const priceIndexSchedule = env.priceIndexSync.enabled
    ? scheduleDailyAtUtc(
        PRICE_INDEX_SYNC_HOUR_UTC,
        PRICE_INDEX_SYNC_MINUTE_UTC,
        DAY_IN_MS,
        runPriceIndexSync,
      )
    : null;

  if (priceIndexSchedule) {
    logger.info('Scheduled price index sync job', {
      cron: `${PRICE_INDEX_SYNC_MINUTE_UTC} ${PRICE_INDEX_SYNC_HOUR_UTC} * * *`,
      timezone: 'UTC',
    });
    // Backfills a fresh database and catches up after downtime; no-op when nothing new is due
    void runPriceIndexSync();
  }

  const companyRegistrySync = new CompanyRegistrySyncProvider(
    dbProvider,
    new IsraeliCorporationsRegistryClient(),
  );
  const runCompanyRegistrySync = async () => {
    try {
      const result = await companyRegistrySync.sync();
      logger.info('Companies Registrar sync complete', result);
    } catch (error) {
      logger.error('Companies Registrar sync failed', { error });
    }
  };
  // No run at startup: a business that is new gets its record at the next daily run, or when
  // somebody asks for it on the Authorities page.
  const companyRegistrySchedule = env.companyRegistrySync.enabled
    ? scheduleDailyAtUtc(
        COMPANY_REGISTRY_SYNC_HOUR_UTC,
        COMPANY_REGISTRY_SYNC_MINUTE_UTC,
        DAY_IN_MS,
        runCompanyRegistrySync,
      )
    : null;

  if (companyRegistrySchedule) {
    logger.info('Scheduled Companies Registrar sync job', {
      cron: `${COMPANY_REGISTRY_SYNC_MINUTE_UTC} ${COMPANY_REGISTRY_SYNC_HOUR_UTC} * * *`,
      timezone: 'UTC',
    });
  }

  const exchangeRatesSync = new ExchangeRatesSyncProvider(dbProvider, new BoiExchangeRatesClient());
  const runExchangeRatesSync = async () => {
    try {
      const { conflicts, ...result } = await exchangeRatesSync.sync();
      logger.info('Exchange rates sync complete', { ...result, conflicts: conflicts.length });
    } catch (error) {
      logger.error('Exchange rates sync failed', { error });
    }
  };
  const exchangeRatesSchedule = env.exchangeRatesSync.enabled
    ? scheduleDailyAtUtc(
        EXCHANGE_RATES_SYNC_HOUR_UTC,
        EXCHANGE_RATES_SYNC_MINUTE_UTC,
        DAY_IN_MS,
        runExchangeRatesSync,
      )
    : null;

  if (exchangeRatesSchedule) {
    logger.info('Scheduled exchange rates sync job', {
      cron: `${EXCHANGE_RATES_SYNC_MINUTE_UTC} ${EXCHANGE_RATES_SYNC_HOUR_UTC} * * *`,
      timezone: 'UTC',
    });
    // Backfills a fresh database from 2010 and catches up after downtime
    void runExchangeRatesSync();
  }

  const securityEodPricesSync = new SecurityEodPricesSyncProvider(dbProvider, new EodhdClient(env));
  const runSecurityEodPricesSync = async () => {
    try {
      const { failures, ...result } = await securityEodPricesSync.sync({
        maxRequests: env.eodhd.maxRequestsPerSync,
      });
      logger.info('EODHD security prices sync complete', { ...result, failures: failures.length });
      if (failures.length > 0) {
        logger.error('EODHD security prices sync could not fetch some listings', { failures });
      }
    } catch (error) {
      logger.error('EODHD security prices sync failed', { error });
    }
  };
  const securityEodPricesSchedule =
    env.eodhd.syncEnabled && securityEodPricesSync.isConfigured
      ? scheduleDailyAtUtc(
          EODHD_SYNC_HOUR_UTC,
          EODHD_SYNC_MINUTE_UTC,
          DAY_IN_MS,
          runSecurityEodPricesSync,
        )
      : null;

  if (securityEodPricesSchedule) {
    logger.info('Scheduled EODHD security prices sync job', {
      cron: `${EODHD_SYNC_MINUTE_UTC} ${EODHD_SYNC_HOUR_UTC} * * *`,
      timezone: 'UTC',
    });
    // Backfills the held days of a fresh store and catches up after downtime, within the budget
    void runSecurityEodPricesSync();
  }

  const { application, transformedSchema } = await createGraphQLApp(env, pool);

  const cleanupSchedule = scheduleDailyAtUtc(
    CLEANUP_SCHEDULE_HOUR_UTC,
    CLEANUP_SCHEDULE_MINUTE_UTC,
    DAY_IN_MS,
    async () => {
      try {
        const result = await cleanupExpiredInvitations(dbProvider, logger);
        logger.info('Invitation cleanup complete', result);
      } catch (error) {
        logger.error('Scheduled invitation cleanup run failed', { error });
      }
      try {
        await cleanUpSignInData(application.injector);
        logger.info('Sign-in data cleanup complete');
      } catch (error) {
        logger.error('Scheduled sign-in data cleanup run failed', { error });
      }
    },
  );
  logger.info('Scheduled cleanup of invitations and sign-in data', {
    cron: `${CLEANUP_SCHEDULE_MINUTE_UTC} ${CLEANUP_SCHEDULE_HOUR_UTC} * * *`,
    timezone: 'UTC',
  });

  const oauthServer = createOAuthServer(env, application.injector);
  // Anyone may start a request to connect an app. What is not answered is over within an hour, and
  // must not pile up until the daily cleanup.
  const oauthCleanupSchedule = oauthServer
    ? scheduleEvery(HOUR_IN_MS, async () => {
        try {
          await application.injector.get(OAuthRecordsProvider).deleteExpired();
        } catch (error) {
          logger.error('Scheduled cleanup of expired OAuth records failed', { error });
        }
      })
    : null;

  const yoga = createYoga({
    // Single-line JSON at the level set above. `useHive` forwards its own logs to this logger, so
    // the one level covers Hive too.
    logging: createYogaLogger(),
    // Yoga's 25 MB default is too small for the email-ingestion gateway, which sends up
    // to 20 MB of attachments (`MAX_EXTRACTED_BYTES`) base64-inlined in JSON, ~27 MB.
    maxRequestBodySize: 50_000_000,
    requestId: yogaRequestIdOptions,
    cors: corsOptionsFor(env.signIn?.allowedOrigins ?? new Set()),
    plugins: [
      correlationIdPlugin(),
      // Before useGraphQLModules, and so before Yoga's error masking: it logs errors unmasked.
      requestLogPlugin(),
      ...(env.signIn ? [signInPlugin(env.signIn, application.injector)] : []),
      ...(oauthServer ? [oauthServer.plugin] : []),
      backupPlugin(env, dbProvider),
      dbCleanupPlugin(),
      authPlugin({ allowDevAuth: env.devAuth.enabled, signIn: env.signIn }),
      // Rejects an operation deeper or larger than the GRAPHQL_MAX_* limits, before it runs.
      useOperationLimits(env.graphqlLimits),
      // Schema search, the @agent rule and @dryRun / @atomic. Before useGraphQLModules: see there.
      ...agentPlugins(transformedSchema, { confirmationSecret: env.credentialsEncryptionKey }),
      // Refuses every mutation of a read-only member. After the agent plugins and before
      // useGraphQLModules: see there.
      useReadOnlyRoles(),
      useGraphQLModules(application),
      useSchema(transformedSchema),
      useDeferStream(),
      useHive({
        enabled: !!env.hive,
        token: env.hive?.hiveToken ?? '',
        usage: !!env.hive,
      }),
      useReadinessCheck({
        check: async ({ fetchAPI }) => {
          const isHealthy = await dbProvider.healthCheck();
          if (!isHealthy) {
            throw new Error('Database health check failed');
          }
          // Which version answers: a release switches over only once its own does.
          return new fetchAPI.Response(null, {
            headers: { 'x-release': env.logging.release ?? 'unknown' },
          });
        },
      }),
    ],
    context: (yogaContext): AccounterContext => {
      return {
        ...yogaContext,
        env,
        pool,
      };
    },
  });

  // Each request runs in its own log context, so every line it writes carries its ids.
  const server = createServer((req, res) =>
    withLogContext(() =>
      oauthServer?.handles(req) ? oauthServer.handle(req, res) : yoga(req, res),
    ),
  );

  // Graceful shutdown handler
  let isShuttingDown = false;
  const gracefulShutdown = async (
    reason: string,
    err?: unknown,
    exitCode: number = 1,
  ): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    // A crash takes the process down (`fatal`); a signal is an ordinary stop. Told apart by the exit
    // code, not by `err`: a promise can reject with `undefined`, `null` or `0`.
    if (exitCode === 0) {
      shutdownLog('info', 'server-shutting-down', { reason });
    } else {
      shutdownLog('fatal', 'server-shutting-down', { reason, error: serializeError(err) });
    }

    // Stop accepting new connections
    await new Promise<void>(resolve => {
      server.close(() => resolve());
    });

    cleanupSchedule.cancel();
    oauthCleanupSchedule?.cancel();
    priceIndexSchedule?.cancel();
    companyRegistrySchedule?.cancel();
    exchangeRatesSchedule?.cancel();
    securityEodPricesSchedule?.cancel();
    dbClientWatchdog.stop();
    poolMonitor?.stop();

    // Allow in-flight requests some time to complete, then close the pool
    const FORCE_EXIT_TIMEOUT_MS = 10_000;
    const forceExitTimer = setTimeout(() => {
      shutdownLog('fatal', 'server-shutdown-timed-out', { timeoutMs: FORCE_EXIT_TIMEOUT_MS });
      process.exit(exitCode);
    }, FORCE_EXIT_TIMEOUT_MS);
    // Do not keep the event loop alive just for the timer
    forceExitTimer.unref();

    try {
      await pool.end();
    } catch (e) {
      shutdownLog('error', 'server-shutdown-pool-close-failed', { error: serializeError(e) });
    }

    try {
      await shutdownTelemetry();
    } catch (e) {
      shutdownLog('error', 'server-shutdown-telemetry-failed', { error: serializeError(e) });
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(exitCode);
    }
  };

  // Pool errors: log but don't shutdown on transient errors
  // The pool will attempt to recover from connection issues automatically
  pool.on('error', err => {
    // An idle connection's events run in the context of the request that opened it: not this one's.
    withoutLogContext(() =>
      dbLog('error', 'db-pool-idle-client-error', { error: serializeError(err) }),
    );
    // Only shutdown on critical errors that indicate the pool is permanently broken
    // For now, log and let the pool attempt recovery
    // If queries start failing consistently, they'll be caught by application error handlers
  });

  // OS signals
  process.on('SIGINT', () =>
    gracefulShutdown('SIGINT', undefined, 0).catch(e =>
      shutdownLog('fatal', 'server-shutdown-failed', { error: serializeError(e) }),
    ),
  );
  process.on('SIGTERM', () =>
    gracefulShutdown('SIGTERM', undefined, 0).catch(e =>
      shutdownLog('fatal', 'server-shutdown-failed', { error: serializeError(e) }),
    ),
  );

  // Unhandled errors
  process.on('unhandledRejection', reason =>
    gracefulShutdown('unhandledRejection', reason, 1).catch(e =>
      shutdownLog('fatal', 'server-shutdown-failed', { error: serializeError(e) }),
    ),
  );
  process.on('uncaughtException', err =>
    gracefulShutdown('uncaughtException', err, 1).catch(e =>
      shutdownLog('fatal', 'server-shutdown-failed', { error: serializeError(e) }),
    ),
  );

  server.listen(
    {
      port: env.general.serverPort,
    },
    () => {
      log('info', 'server-listening', {
        url: `http://localhost:${env.general.serverPort}/graphql`,
      });
    },
  );
}

main();
