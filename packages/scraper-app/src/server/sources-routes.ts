import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { checkProfileDir } from './profile-dir.js';
import { getVault, isLocked, updateVault } from './vault-store.js';
import {
  CalAccountSchema,
  DiscountAccountSchema,
  IsracardAmexAccountSchema,
  LeumiAccountSchema,
  MaxAccountSchema,
  OtsarHahayalAccountSchema,
  PayoneerAccountSchema,
  PoalimAccountSchema,
  type Vault,
} from './vault.js';

const SourceConfigSchema = z.discriminatedUnion('type', [
  PoalimAccountSchema.extend({ type: z.literal('poalim') }),
  DiscountAccountSchema.extend({ type: z.literal('discount') }),
  IsracardAmexAccountSchema.extend({ type: z.literal('isracard') }),
  IsracardAmexAccountSchema.extend({ type: z.literal('amex') }),
  CalAccountSchema.extend({ type: z.literal('cal') }),
  MaxAccountSchema.extend({ type: z.literal('max') }),
  OtsarHahayalAccountSchema.extend({ type: z.literal('otsar-hahayal') }),
  LeumiAccountSchema.extend({ type: z.literal('leumi') }),
  PayoneerAccountSchema.extend({ type: z.literal('payoneer') }),
]);

export type SourceConfig = z.infer<typeof SourceConfigSchema>;
type SourceType = SourceConfig['type'];

function collectSources(vault: Vault): SourceConfig[] {
  return [
    ...vault.poalimAccounts.map(a => ({ ...a, type: 'poalim' as const })),
    ...vault.discountAccounts.map(a => ({ ...a, type: 'discount' as const })),
    ...vault.isracardAccounts.map(a => ({ ...a, type: 'isracard' as const })),
    ...vault.amexAccounts.map(a => ({ ...a, type: 'amex' as const })),
    ...vault.calAccounts.map(a => ({ ...a, type: 'cal' as const })),
    ...vault.maxAccounts.map(a => ({ ...a, type: 'max' as const })),
    ...vault.otsarHahayalAccounts.map(a => ({ ...a, type: 'otsar-hahayal' as const })),
    ...vault.leumiAccounts.map(a => ({ ...a, type: 'leumi' as const })),
    ...vault.payoneerAccounts.map(a => ({ ...a, type: 'payoneer' as const })),
  ];
}

function appendSource(vault: Vault, source: SourceConfig): Vault {
  const { type, ...rest } = source;
  const v = { ...vault };
  switch (type) {
    case 'poalim':
      v.poalimAccounts = [...vault.poalimAccounts, rest as (typeof vault.poalimAccounts)[number]];
      break;
    case 'discount':
      v.discountAccounts = [
        ...vault.discountAccounts,
        rest as (typeof vault.discountAccounts)[number],
      ];
      break;
    case 'isracard':
      v.isracardAccounts = [
        ...vault.isracardAccounts,
        rest as (typeof vault.isracardAccounts)[number],
      ];
      break;
    case 'amex':
      v.amexAccounts = [...vault.amexAccounts, rest as (typeof vault.amexAccounts)[number]];
      break;
    case 'cal':
      v.calAccounts = [...vault.calAccounts, rest as (typeof vault.calAccounts)[number]];
      break;
    case 'max':
      v.maxAccounts = [...vault.maxAccounts, rest as (typeof vault.maxAccounts)[number]];
      break;
    case 'otsar-hahayal':
      v.otsarHahayalAccounts = [
        ...vault.otsarHahayalAccounts,
        rest as (typeof vault.otsarHahayalAccounts)[number],
      ];
      break;
    case 'leumi':
      v.leumiAccounts = [...vault.leumiAccounts, rest as (typeof vault.leumiAccounts)[number]];
      break;
    case 'payoneer':
      v.payoneerAccounts = [
        ...vault.payoneerAccounts,
        rest as (typeof vault.payoneerAccounts)[number],
      ];
      break;
  }
  return v;
}

type ArrayKey = Extract<
  keyof Vault,
  | 'poalimAccounts'
  | 'discountAccounts'
  | 'isracardAccounts'
  | 'amexAccounts'
  | 'calAccounts'
  | 'maxAccounts'
  | 'otsarHahayalAccounts'
  | 'leumiAccounts'
  | 'payoneerAccounts'
>;

const typeToKey: Record<SourceType, ArrayKey> = {
  poalim: 'poalimAccounts',
  discount: 'discountAccounts',
  isracard: 'isracardAccounts',
  amex: 'amexAccounts',
  cal: 'calAccounts',
  max: 'maxAccounts',
  'otsar-hahayal': 'otsarHahayalAccounts',
  leumi: 'leumiAccounts',
  payoneer: 'payoneerAccounts',
};

const typeToPatchSchema: Record<SourceType, z.ZodType> = {
  poalim: PoalimAccountSchema.omit({ id: true }).partial(),
  discount: DiscountAccountSchema.omit({ id: true }).partial(),
  isracard: IsracardAmexAccountSchema.omit({ id: true }).partial(),
  amex: IsracardAmexAccountSchema.omit({ id: true }).partial(),
  cal: CalAccountSchema.omit({ id: true }).partial(),
  max: MaxAccountSchema.omit({ id: true }).partial(),
  'otsar-hahayal': OtsarHahayalAccountSchema.omit({ id: true }).partial(),
  leumi: LeumiAccountSchema.omit({ id: true }).partial(),
  payoneer: PayoneerAccountSchema.omit({ id: true }).partial(),
};

function findSourceKey(
  vault: Vault,
  id: string,
): { key: ArrayKey; idx: number; type: SourceType } | null {
  for (const [type, key] of Object.entries(typeToKey) as [SourceType, ArrayKey][]) {
    const arr = vault[key] as Array<{ id: string }>;
    const idx = arr.findIndex(a => a.id === id);
    if (idx !== -1) return { key, idx, type };
  }
  return null;
}

function patchSource(
  vault: Vault,
  found: { key: ArrayKey; idx: number },
  patch: Record<string, unknown>,
): Vault {
  const { key, idx } = found;
  const arr = vault[key] as Array<{ id: string }>;
  const newArr = [...arr];
  newArr[idx] = { ...arr[idx], ...patch } as (typeof newArr)[number];
  return { ...vault, [key]: newArr };
}

function removeSource(vault: Vault, id: string): Vault | null {
  const found = findSourceKey(vault, id);
  if (!found) return null;

  const { key } = found;
  const arr = vault[key] as Array<{ id: string }>;
  return { ...vault, [key]: arr.filter(a => a.id !== id) };
}

/**
 * A Payoneer source's browser profile folder, as it is stored: checked and made absolute (see
 * `checkProfileDir`). An empty folder is "no profile" and is dropped. Returns the error message
 * to answer with instead when the folder is refused.
 */
function withCheckedProfileDir(
  fields: Record<string, unknown>,
): { fields: Record<string, unknown>; clearProfileDir: boolean } | { error: string } {
  if (typeof fields.profileDir !== 'string') return { fields, clearProfileDir: false };
  const { profileDir, ...rest } = fields;
  if (profileDir.trim() === '') return { fields: rest, clearProfileDir: true };
  const checked = checkProfileDir(profileDir);
  if (!checked.ok) return { error: checked.message };
  return { fields: { ...rest, profileDir: checked.path }, clearProfileDir: false };
}

function guardLocked(reply: { status(code: number): { send(body: unknown): unknown } }) {
  if (isLocked()) {
    return reply.status(401).send({ error: 'vault-locked' });
  }
  return null;
}

export async function registerSourcesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/vault/sources', async (_req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;
    return collectSources(getVault());
  });

  app.post<{ Body: SourceConfig }>('/api/vault/sources', async (req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;

    const parsed = SourceConfigSchema.safeParse({ ...req.body, id: randomUUID() });
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.issues });

    let source: SourceConfig = parsed.data;
    if (source.type === 'payoneer') {
      const checked = withCheckedProfileDir(source);
      if ('error' in checked) return reply.status(400).send({ error: checked.error });
      source = checked.fields as SourceConfig;
    }

    await updateVault(v => appendSource(v, source));
    return collectSources(getVault());
  });

  app.put<{ Params: { id: string }; Body: unknown }>(
    '/api/vault/sources/:id',
    async (req, reply) => {
      const blocked = guardLocked(reply);
      if (blocked) return blocked;

      const found = findSourceKey(getVault(), req.params.id);
      if (!found) return reply.status(404).send({ error: 'not-found' });

      const parsed = typeToPatchSchema[found.type].safeParse(req.body);
      if (!parsed.success) return reply.status(400).send({ error: parsed.error.issues });

      let patch = parsed.data as Record<string, unknown>;
      let clearProfileDir = false;
      if (found.type === 'payoneer') {
        const checked = withCheckedProfileDir(patch);
        if ('error' in checked) return reply.status(400).send({ error: checked.error });
        ({ fields: patch, clearProfileDir } = checked);
      }

      await updateVault(v => {
        const patched = patchSource(v, found, patch);
        if (!clearProfileDir) return patched;
        // An emptied folder removes the profile setting rather than keeping the old one.
        const arr = patched[found.key] as Array<Record<string, unknown>>;
        const { profileDir: _cleared, ...kept } = arr[found.idx]!;
        const next = [...arr];
        next[found.idx] = kept;
        return { ...patched, [found.key]: next };
      });
      return collectSources(getVault());
    },
  );

  app.delete<{ Params: { id: string } }>('/api/vault/sources/:id', async (req, reply) => {
    const blocked = guardLocked(reply);
    if (blocked) return blocked;

    const updated = removeSource(getVault(), req.params.id);
    if (!updated) return reply.status(404).send({ error: 'not-found' });

    await updateVault(() => updated);
    return collectSources(getVault());
  });
}
