import type { FastifyInstance } from 'fastify';
import { persistSessionHistory } from './history.js';
import { getVault, isLocked, updateVault } from './vault-store.js';
import { SettingsSchema, type Settings } from './vault.js';

/** API keys belong to businesses (`businesses-routes.ts`), so none is set or read here. */
const SettingsPatchSchema = SettingsSchema.omit({ apiKey: true }).partial();

function guardLocked(reply: { status(code: number): { send(body: unknown): unknown } }) {
  if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
  return null;
}

export async function registerSettingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/settings', async (_req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;
    return getVault().settings;
  });

  app.put<{ Body: Partial<Settings> }>('/api/vault/settings', async (req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;

    const parsed = SettingsPatchSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.issues });

    // Zod 4's `.partial()` still fills in field defaults, so the parsed object carries every
    // defaulted key. Apply only the keys the client sent, or saving one toggle resets the others.
    const sent = new Set(Object.keys(req.body ?? {}));
    const patch = Object.fromEntries(
      Object.entries(parsed.data).filter(([key]) => sent.has(key)),
    ) as Partial<Settings>;

    const wasPersisting = getVault().settings.persistHistory;
    await updateVault(v => ({ ...v, settings: { ...v.settings, ...patch } }));

    // Opting in keeps the runs already made this session, not just the ones that follow.
    const { persistHistory, historyFilePath } = getVault().settings;
    if (persistHistory && !wasPersisting) {
      try {
        await persistSessionHistory(historyFilePath);
      } catch (err) {
        req.log.error(err, 'failed to write session history');
      }
    }
    return getVault().settings;
  });
}
