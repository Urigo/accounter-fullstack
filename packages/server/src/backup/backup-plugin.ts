import type { Plugin } from 'graphql-yoga';
import zod from 'zod';
import { clientInfoOf } from '../auth/client-info.js';
import { readBody } from '../auth/http.js';
import type { DBProvider } from '../modules/app-providers/db.provider.js';
import { AuthContextProvider } from '../modules/auth/providers/auth-context.provider.js';
import { writeAuditEntry } from '../modules/common/providers/insert-audit-log.provider.js';
import { getLogger, serializeError } from '../observability/log.js';
import { findCredentials } from '../plugins/auth-plugin.js';
import type { AuthType } from '../shared/types/auth.js';
import type { Environment } from '../shared/types/index.js';
import { NobodyWaits, streamOf, type Sink } from './stream.js';
import { writeBackup } from './write-backup.js';

const { log } = getLogger(import.meta.url);

export const BACKUP_PATH = '/backup';

/** Whoever reads all of the books in the web app. */
const ROLES: ReadonlySet<string> = new Set(['business_owner', 'accountant']);

/** Only a person at a page of the web app, never a program or an assistant that acts for one. */
const IN_PERSON: ReadonlySet<AuthType | null> = new Set<AuthType>(['session', 'devBypass']);

/**
 * How much waits in memory for a slow connection. Most backups fit, and so give their database
 * connection back at once, however long the download takes.
 */
const MAX_WAITING_BYTES = 32 * 1024 * 1024;

/** How long a slow connection may take nothing at all. Its place is needed for the next one. */
const MAX_WAIT_MS = 60_000;

/** Each takes a database connection, and the memory above. */
const MAX_AT_ONCE = 2;

const requestBody = zod.object({ businessId: zod.uuid() });

const REFUSALS = {
  BAD_REQUEST: [400, 'This request does not say which business to back up.'],
  SIGNED_OUT: [401, 'Sign in to download a backup.'],
  NOT_ALLOWED: [403, 'Only an owner or an accountant of a business can download its backup.'],
  BUSY: [429, 'Another backup is being made. Try again in a minute.'],
  UNAVAILABLE: [503, 'The backup could not be made. Try again in a minute.'],
} as const;

/**
 * `POST /backup` with `{ "businessId": … }` answers with the backup of that business, as a ZIP file
 * that is made while it is sent. Not GraphQL, because the file can be larger than a JSON answer
 * should be.
 *
 * When something fails after the first bytes, the answer breaks off: there is no whole file then, and
 * the browser reports an error.
 */
export function backupPlugin(
  env: Environment,
  db: DBProvider,
  { maxWaitingBytes = MAX_WAITING_BYTES, maxWaitMs = MAX_WAIT_MS } = {},
): Plugin {
  const beingMade = new Set<string>();

  async function answer(request: Request, serverContext: unknown): Promise<Response> {
    const { rawAuth } = await findCredentials(request, db.pool, {
      allowDevAuth: env.devAuth.enabled,
      signIn: env.signIn,
    });
    if (!IN_PERSON.has(rawAuth.authType)) {
      return refuse('SIGNED_OUT');
    }
    const context = { ...(serverContext as GraphQLModules.GlobalContext), request };
    const caller = await new AuthContextProvider(env, rawAuth, db, context).getAuthContext();
    if (!caller?.user) {
      return refuse('SIGNED_OUT');
    }
    const body = await readBody(request, requestBody).catch(() => null);
    if (!body) {
      return refuse('BAD_REQUEST');
    }
    const { businessId } = body;
    const { userId } = caller.user;
    const { ipAddress } = clientInfoOf(request, serverContext);
    const membership = caller.memberships?.find(({ businessId: id }) => id === businessId);
    if (!membership || !ROLES.has(membership.roleId)) {
      log('info', 'backup-refused', { businessId, userId, ipAddress });
      return refuse('NOT_ALLOWED');
    }
    if (beingMade.has(businessId) || beingMade.size >= MAX_AT_ONCE) {
      return refuse('BUSY');
    }

    beingMade.add(businessId);
    try {
      // Before the first byte: whoever breaks off a download has what came until then.
      await writeAuditEntry(
        { action: 'BACKUP_DOWNLOADED', ownerId: businessId, userId, ipAddress },
        db,
      );
    } catch (error) {
      beingMade.delete(businessId);
      throw error;
    }

    const madeAt = new Date();
    const end = (level: 'info' | 'error', message: string, details: object = {}) => {
      beingMade.delete(businessId);
      const durationMs = Date.now() - madeAt.getTime();
      log(level, message, { businessId, userId, durationMs, ...details });
    };
    const make = (sink: Sink) => writeBackup(db, { businessId, madeAt, sink });
    const stream = await streamOf(make, {
      signal: request.signal,
      maxWaitingBytes,
      maxWaitMs,
      onDone: made => end('info', 'backup-made', made),
      onFailed: error =>
        error instanceof NobodyWaits
          ? end('info', 'backup-cancelled')
          : end('error', 'backup-failed', { error: serializeError(error) }),
    }).catch(() => null);
    if (!stream) {
      return refuse('UNAVAILABLE');
    }
    return new Response(stream, {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': `attachment; filename="accounter-backup-${madeAt.toISOString().slice(0, 10)}.zip"`,
        'cache-control': 'no-store',
      },
    });
  }

  return {
    async onRequest({ request, url, serverContext, endResponse }) {
      // Preflights were answered by the CORS plugin, which runs first.
      if (url.pathname !== BACKUP_PATH || request.method !== 'POST') {
        return;
      }
      endResponse(
        await answer(request, serverContext).catch(error => {
          log('error', 'backup-not-started', { error: serializeError(error) });
          return refuse('UNAVAILABLE');
        }),
      );
    },
  };
}

function refuse(code: keyof typeof REFUSALS): Response {
  const [status, message] = REFUSALS[code];
  const headers = { 'cache-control': 'no-store' };
  return Response.json({ error: { code, message } }, { status, headers });
}
