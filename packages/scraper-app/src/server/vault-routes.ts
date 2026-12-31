import type { FastifyInstance } from 'fastify';
import type { VaultStatusResponse } from '../shared/types.js';
import { registerAccountsRoutes } from './accounts-routes.js';
import { registerBusinessesRoutes } from './businesses-routes.js';
import { checkApiKey } from './graphql/check-api-key.js';
import { isRunning } from './scrape-runner.js';
import { registerSettingsRoutes } from './settings-routes.js';
import { registerSourcesRoutes } from './sources-routes.js';
import {
  closeVault,
  createVault,
  exportVault,
  getChanges,
  getSessionInfo,
  isCurrentSession,
  isLocked,
  markSaved,
  openVault,
} from './vault-store.js';

type OpenBody = { blob: string; password: string; fileName?: string };
type CreateBody = { password: string; serverUrl?: string; apiKey?: string };
type ExportBody = { sessionId: string };
type CloseBody = { sessionId: string; discardChanges?: boolean };
type SavedBody = { sessionId: string; revision: number; fileName?: string };

const STALE_SESSION = { error: 'session-changed' };

export async function registerVaultRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/status', async (): Promise<VaultStatusResponse> => {
    if (isLocked()) return { state: 'empty' };
    return { state: 'unlocked', ...getSessionInfo(), changes: getChanges() };
  });

  // The vault file never touches this machine's disk: the browser sends its contents (already
  // base64 text) and the server keeps the decrypted vault in memory for the session.
  app.post<{ Body: OpenBody }>(
    '/api/vault/open',
    {
      bodyLimit: 10 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['blob', 'password'],
          properties: {
            blob: { type: 'string' },
            password: { type: 'string' },
            fileName: { type: 'string' },
          },
        },
      },
    },
    async (req, reply) => {
      const { blob, password, fileName } = req.body;
      const result = await openVault(blob, password, fileName ?? '');
      if (result === 'ok') return { ok: true, sessionId: getSessionInfo().sessionId };
      if (result === 'already-open') return reply.status(409).send({ error: 'vault-already-open' });
      const status = result === 'wrong-password' ? 401 : 400;
      return reply.status(status).send({ error: result });
    },
  );

  app.post<{ Body: CreateBody }>(
    '/api/vault/create',
    {
      schema: {
        body: {
          type: 'object',
          required: ['password'],
          properties: {
            password: { type: 'string' },
            serverUrl: { type: 'string' },
            apiKey: { type: 'string' },
          },
        },
      },
    },
    async (req, reply) => {
      const { password } = req.body;
      const serverUrl = req.body.serverUrl?.trim() ?? '';
      const apiKey = req.body.apiKey?.trim() ?? '';
      const alreadyOpen = () => reply.status(409).send({ error: 'vault-already-open' });
      if (!isLocked()) return alreadyOpen();

      // A key is checked before the vault exists, so a mistyped one is corrected in the form.
      // Without one the vault starts empty, and a business is added later.
      let business: { apiKey: string; accounterId?: string; name?: string } | undefined;
      if (apiKey) {
        if (!serverUrl) {
          return reply.status(400).send({ error: 'Enter the Accounter server address too.' });
        }
        const check = await checkApiKey(serverUrl, apiKey);
        if (!check.ok) return reply.status(400).send({ error: check.error });
        business = { apiKey, ...check.business };
      }
      if (!createVault(password, { serverUrl, ...(business && { business }) })) {
        return alreadyOpen();
      }
      return reply.status(201).send({ ok: true, sessionId: getSessionInfo().sessionId });
    },
  );

  app.get('/api/vault/changes', async (_req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    return getChanges();
  });

  // Both export and saved name the session the client is saving for. A tab holding a file handle
  // from a session that has since been closed (say, in another tab) must not write a different
  // vault into that file.
  const sessionBody = {
    type: 'object',
    required: ['sessionId'],
    properties: { sessionId: { type: 'string' } },
  } as const;

  app.post<{ Body: ExportBody }>(
    '/api/vault/export',
    { schema: { body: sessionBody } },
    async (req, reply) => {
      if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
      if (!isCurrentSession(req.body.sessionId)) return reply.status(409).send(STALE_SESSION);
      return exportVault();
    },
  );

  app.post<{ Body: SavedBody }>(
    '/api/vault/saved',
    {
      schema: {
        body: {
          type: 'object',
          required: ['sessionId', 'revision'],
          properties: {
            sessionId: { type: 'string' },
            revision: { type: 'integer' },
            fileName: { type: 'string' },
          },
        },
      },
    },
    async (req, reply) => {
      if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
      if (!isCurrentSession(req.body.sessionId)) return reply.status(409).send(STALE_SESSION);
      // The baseline becomes exactly what was exported, so edits made while the save dialog was
      // open still show as unsaved. A revision that was never exported is ignored.
      const ok = markSaved(req.body.revision, req.body.fileName);
      return { ok, changes: getChanges() };
    },
  );

  app.post<{ Body: CloseBody }>(
    '/api/vault/close',
    {
      schema: {
        body: {
          type: 'object',
          required: ['sessionId'],
          properties: { sessionId: { type: 'string' }, discardChanges: { type: 'boolean' } },
        },
      },
    },
    async (req, reply) => {
      if (isLocked()) return { ok: true };
      // A tab left over from a vault closed elsewhere must not close the one open now.
      if (!isCurrentSession(req.body.sessionId)) return reply.status(409).send(STALE_SESSION);
      // A running scrape reads and updates the vault (account discovery). Closing under it would
      // fail the run, or write its accounts into whichever vault is opened next.
      if (isRunning()) return reply.status(409).send({ error: 'run-in-progress' });
      // Checked here rather than trusted from the tab: another tab may have just made changes.
      if (getChanges().dirty && !req.body.discardChanges) {
        return reply.status(409).send({ error: 'unsaved-changes' });
      }
      closeVault();
      return { ok: true };
    },
  );

  await registerSourcesRoutes(app);
  await registerSettingsRoutes(app);
  await registerBusinessesRoutes(app);
  await registerAccountsRoutes(app);
}
