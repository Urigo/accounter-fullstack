import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { BusinessSummary } from '../shared/types.js';
import { businessName, withoutBusiness } from './businesses.js';
import { checkApiKey } from './graphql/check-api-key.js';
import {
  describeBusiness,
  getSessionInfo,
  getVault,
  isCurrentSession,
  isLocked,
  updateVault,
} from './vault-store.js';
import type { Business } from './vault.js';

const Text = z.string().trim().min(1);
const AddSchema = z.object({
  apiKey: Text,
  /** Asked for only when Accounter doesn't say what the key's business is called. */
  name: Text.optional(),
});
const EditSchema = z.object({ apiKey: Text.optional(), name: Text.optional() });

type ById = { Params: { id: string } };

/** What the app may know about a business: everything but its API key. */
function summarize(business: Business): BusinessSummary {
  return {
    id: business.id,
    name: businessName(business),
    ...(business.accounterId && { accounterId: business.accounterId }),
    keyHint: business.apiKey.slice(-4),
  };
}

const listBusinesses = () => getVault().businesses.map(summarize);

export async function registerBusinessesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/businesses', async (_req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    return listBusinesses();
  });

  // Adding a business is adding its API key: Accounter says which business that is, so the user
  // doesn't name it, and a wrong key or address is caught here rather than in the middle of a run.
  app.post('/api/vault/businesses', async (req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    const parsed = AddSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Enter an API key.' });
    const { serverUrl } = getVault().settings;
    if (!serverUrl) {
      return reply.status(400).send({ error: 'Enter the Accounter server address first.' });
    }

    const { apiKey } = parsed.data;
    const { sessionId } = getSessionInfo();
    const check = await checkApiKey(serverUrl, apiKey);
    // Accounter may take its time to answer, and the vault may have been closed meanwhile.
    if (!isCurrentSession(sessionId)) return reply.status(409).send({ error: 'session-changed' });
    if (!check.ok) return reply.status(400).send({ error: check.error });

    const accounterId = check.business?.accounterId;
    const known = getVault().businesses.find(
      b => b.apiKey === apiKey || (accounterId !== undefined && b.accounterId === accounterId),
    );
    if (known) {
      return reply.status(409).send({
        error: `This key belongs to ${check.business?.name ?? businessName(known)}, which is already here. To use this key for it, replace its API key.`,
      });
    }
    const name = check.business?.name ?? parsed.data.name;
    if (!name) return reply.status(400).send({ error: 'name-needed' });

    const business: Business = {
      id: randomUUID(),
      name,
      apiKey,
      ...(accounterId && { accounterId }),
    };
    await updateVault(v => ({ ...v, businesses: [...v.businesses, business] }));
    return reply.status(201).send(listBusinesses());
  });

  app.put<ById>('/api/vault/businesses/:id', async (req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    const parsed = EditSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: 'Enter an API key.' });
    const { id } = req.params;
    const business = getVault().businesses.find(b => b.id === id);
    if (!business) return reply.status(404).send({ error: 'not-found' });

    const patch: Partial<Business> = {};
    const { apiKey, name } = parsed.data;
    if (name) patch.name = name;
    if (apiKey) {
      const { serverUrl } = getVault().settings;
      if (!serverUrl) {
        return reply.status(400).send({ error: 'Enter the Accounter server address first.' });
      }
      const { sessionId } = getSessionInfo();
      const check = await checkApiKey(serverUrl, apiKey);
      if (!isCurrentSession(sessionId)) return reply.status(409).send({ error: 'session-changed' });
      if (!check.ok) return reply.status(400).send({ error: check.error });
      // Its accounts would silently start going to another business's books.
      if (
        check.business &&
        business.accounterId &&
        check.business.accounterId !== business.accounterId
      ) {
        return reply.status(409).send({
          error: `This key belongs to ${check.business.name ?? 'another business'}, not to ${businessName(business)}. Add it as another business instead.`,
        });
      }
      Object.assign(patch, { apiKey }, check.business);
    }
    await updateVault(v => ({
      ...v,
      businesses: v.businesses.map(b => (b.id === id ? { ...b, ...patch } : b)),
    }));
    return listBusinesses();
  });

  app.delete<ById>('/api/vault/businesses/:id', async (req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    const { id } = req.params;
    if (!getVault().businesses.some(b => b.id === id)) {
      return reply.status(404).send({ error: 'not-found' });
    }
    await updateVault(v => withoutBusiness(v, id));
    return listBusinesses();
  });

  // Asks Accounter about the stored key: whether it still works, and what the business is called.
  app.post<ById>('/api/vault/businesses/:id/check', async (req, reply) => {
    if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
    const { id } = req.params;
    const { businesses, settings } = getVault();
    const business = businesses.find(b => b.id === id);
    if (!business) return reply.status(404).send({ error: 'not-found' });
    if (!settings.serverUrl) {
      return { ok: false, error: 'Enter the Accounter server address first.' };
    }
    const { sessionId } = getSessionInfo();
    const check = await checkApiKey(settings.serverUrl, business.apiKey);
    if (!check.ok) return check;
    if (check.business && isCurrentSession(sessionId)) await describeBusiness(id, check.business);
    return { ok: true, latencyMs: check.latencyMs };
  });
}
