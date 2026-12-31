import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getVault, isLocked, updateVault } from './vault-store.js';
import type { AccountRecord, Vault } from './vault.js';

/** What the user decides about an account: the business it is uploaded to, or to ignore it. */
const DecisionSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('accepted'), businessId: z.string() }),
  z.object({ status: z.literal('ignored') }),
]);

function guardLocked(reply: { status(code: number): { send(body: unknown): unknown } }) {
  if (isLocked()) return reply.status(401).send({ error: 'vault-locked' });
  return null;
}

const SOURCE_TYPE_TO_VAULT_KEY: Record<AccountRecord['sourceType'], keyof Vault | null> = {
  poalim: 'poalimAccounts',
  discount: 'discountAccounts',
  isracard: 'isracardAccounts',
  amex: 'amexAccounts',
  cal: 'calAccounts',
  max: 'maxAccounts',
  'otsar-hahayal': 'otsarHahayalAccounts',
  'otsar-hahayal-credit-card': 'otsarHahayalAccounts',
  leumi: 'leumiAccounts',
  'leumi-credit-card': 'leumiAccounts',
  payoneer: 'payoneerAccounts',
};

/** Every account, each with the name of the login it was found under. */
function listAccounts() {
  const vault = getVault();
  return vault.accountRecords.map(record => {
    const vaultKey = SOURCE_TYPE_TO_VAULT_KEY[record.sourceType];
    const sources = vaultKey ? (vault[vaultKey] as { id: string; nickname?: string }[]) : undefined;
    return { ...record, nickname: sources?.find(s => s.id === record.sourceId)?.nickname };
  });
}

export async function registerAccountsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/accounts', async (_req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;
    return listAccounts();
  });

  app.put<{ Params: { id: string } }>('/api/vault/accounts/:id', async (req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;

    const { id } = req.params;
    const decision = DecisionSchema.safeParse(req.body);
    if (!decision.success) {
      return reply
        .status(400)
        .send({ error: 'Send the business the account goes to, or the status ignored.' });
    }

    const vault = getVault();
    if (!vault.accountRecords.some(a => a.id === id)) {
      return reply.status(404).send({ error: 'not-found' });
    }
    const { data } = decision;
    if (data.status === 'accepted' && !vault.businesses.some(b => b.id === data.businessId)) {
      return reply.status(400).send({ error: 'This business is not in the vault.' });
    }

    await updateVault(v => ({
      ...v,
      accountRecords: v.accountRecords.map(record => {
        if (record.id !== id) return record;
        // An ignored account goes nowhere, so it doesn't keep the business it went to.
        const { businessId: _previous, ...rest } = record;
        return { ...rest, ...data };
      }),
    }));

    return listAccounts();
  });

  app.delete<{ Params: { id: string } }>('/api/vault/accounts/:id', async (req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;

    const { id } = req.params;
    if (!getVault().accountRecords.some(a => a.id === id)) {
      return reply.status(404).send({ error: 'not-found' });
    }

    await updateVault(v => ({
      ...v,
      accountRecords: v.accountRecords.filter(a => a.id !== id),
    }));

    return listAccounts();
  });
}
