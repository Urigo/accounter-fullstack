import { readRecords, REPLAY_USER_ID, type ServerTarget } from './database.js';
import { GRAPHQL_URL, type ReplayServer } from './server.js';
import { MISSING_INFO_REASONS, type ChargeOutcome, type MissingInfoReason } from './types.js';

/**
 * Runs one side of the replay: every charge's ledger is generated again by the server under test,
 * through the same mutation the app's "regenerate" button sends, and the charge is then read back
 * the way the app reads it. Only the GraphQL API is used, so any version of the code can be
 * replayed, as long as it has these fields.
 */

const BATCH = 20;
const PARALLEL = 4;

type GraphQLResponse<T> = { data?: T | null; errors?: { message: string }[] };

class ServerDown extends Error {}

async function request<T>(
  server: ReplayServer,
  ownerId: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<GraphQLResponse<T>> {
  let response: Response;
  try {
    response = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-dev-auth': REPLAY_USER_ID,
        'x-business-scope': ownerId,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new ServerDown();
  }
  if (response.status >= 500 && !server.isUp()) {
    throw new ServerDown();
  }
  return (await response.json()) as GraphQLResponse<T>;
}

/**
 * Sends `ids` in one request and, when that fails as a whole, in halves, down to single charges: a
 * charge that breaks its batch (or the server) is pinned down without losing the others.
 */
async function bisect<T>(
  server: ReplayServer,
  ids: string[],
  attempt: (ids: string[]) => Promise<Map<string, T>>,
  onFailure: (id: string, message: string, crashed: boolean) => T,
): Promise<Map<string, T>> {
  let crashed = false;
  let message = '';
  for (let tries = 0; tries < 2; tries += 1) {
    try {
      await server.ensureUp();
      return await attempt(ids);
    } catch (error) {
      crashed = error instanceof ServerDown;
      message = crashed ? 'the server died' : (error as Error).message;
      if (!crashed) {
        break;
      }
    }
  }
  if (ids.length === 1) {
    return new Map([[ids[0], onFailure(ids[0], message, crashed)]]);
  }
  const middle = Math.ceil(ids.length / 2);
  const [first, second] = [ids.slice(0, middle), ids.slice(middle)];
  const left = await bisect(server, first, attempt, onFailure);
  const right = await bisect(server, second, attempt, onFailure);
  return new Map([...left, ...right]);
}

const REGENERATE = /* GraphQL */ `
  mutation ReplayRegenerate($ids: [UUID!]!) {
    regenerateLedgerRecords(chargeIds: $ids) {
      __typename
      ... on CommonError {
        message
      }
      ... on Ledger {
        balance {
          isBalanced
          unbalancedEntities {
            entity {
              id
            }
            balance {
              raw
            }
          }
        }
        validate {
          errors
        }
      }
    }
  }
`;

type RegenerateResult =
  | { __typename: 'CommonError'; message: string }
  | {
      __typename: 'Ledger';
      balance: {
        isBalanced: boolean;
        unbalancedEntities: { entity: { id: string }; balance: { raw: number } }[];
      } | null;
      validate: { errors: string[] };
    };

type Generated = Pick<
  ChargeOutcome,
  'status' | 'message' | 'ledgerErrors' | 'isBalanced' | 'unbalanced'
>;

async function regenerate(
  server: ReplayServer,
  ownerId: string,
  ids: string[],
): Promise<Map<string, Generated>> {
  return bisect<Generated>(
    server,
    ids,
    async batch => {
      const response = await request<{ regenerateLedgerRecords: RegenerateResult[] }>(
        server,
        ownerId,
        REGENERATE,
        { ids: batch },
      );
      const results = response.data?.regenerateLedgerRecords;
      if (!results || results.length !== batch.length) {
        throw new Error(response.errors?.[0]?.message ?? 'no result');
      }
      return new Map(
        batch.map((id, index): [string, Generated] => {
          const result = results[index];
          if (result.__typename === 'CommonError') {
            return [
              id,
              {
                status: 'error',
                message: result.message,
                ledgerErrors: [],
                isBalanced: null,
                unbalanced: [],
              },
            ];
          }
          return [
            id,
            {
              status: 'ok',
              message: null,
              ledgerErrors: [...result.validate.errors].sort(),
              isBalanced: result.balance?.isBalanced ?? null,
              unbalanced: (result.balance?.unbalancedEntities ?? [])
                .map(entry => ({ entityId: entry.entity.id, amount: entry.balance.raw }))
                .sort((a, b) => a.entityId.localeCompare(b.entityId)),
            },
          ];
        }),
      );
    },
    (_id, message, crashed) => ({
      status: crashed ? 'crash' : 'error',
      message,
      ledgerErrors: [],
      isBalanced: null,
      unbalanced: [],
    }),
  );
}

const VALIDATION = /* GraphQL */ `
  query ReplayValidation($ids: [UUID!]!) {
    chargesByIDs(chargeIDs: $ids) {
      id
      validationData {
        missingInfo
      }
    }
  }
`;

async function readMissingInfo(
  server: ReplayServer,
  ownerId: string,
  ids: string[],
): Promise<Map<string, MissingInfoReason[] | null>> {
  return bisect<MissingInfoReason[] | null>(
    server,
    ids,
    async batch => {
      const response = await request<{
        chargesByIDs: { id: string; validationData: { missingInfo: MissingInfoReason[] } | null }[];
      }>(server, ownerId, VALIDATION, { ids: batch });
      const charges = response.data?.chargesByIDs;
      if (!charges) {
        throw new Error(response.errors?.[0]?.message ?? 'no result');
      }
      const byId = new Map(charges.map(charge => [charge.id, charge]));
      return new Map(
        batch.map(id => {
          const missing = byId.get(id)?.validationData?.missingInfo;
          return [id, missing ? [...missing].sort() : null];
        }),
      );
    },
    () => null,
  );
}

const MISSING_INFO_FILTER = /* GraphQL */ `
  query ReplayMissingInfoFilter($owner: UUID!, $reason: MissingChargeInfo!) {
    allCharges(filters: { byOwners: [$owner], missingInfo: [$reason] }) {
      nodes {
        id
      }
    }
  }
`;

/**
 * The All Charges missing-info filter, reason by reason: which charges it lists as missing what.
 * Null when this side's API has no such filter, or it fails.
 */
async function readSqlMissingInfo(
  server: ReplayServer,
  ownerId: string,
): Promise<Map<string, MissingInfoReason[]> | null> {
  const byCharge = new Map<string, MissingInfoReason[]>();
  for (const reason of MISSING_INFO_REASONS) {
    let response: GraphQLResponse<{ allCharges: { nodes: { id: string }[] } }> | null = null;
    for (let tries = 0; tries < 2 && !response; tries += 1) {
      try {
        await server.ensureUp();
        response = await request(server, ownerId, MISSING_INFO_FILTER, { owner: ownerId, reason });
      } catch {
        response = null;
      }
    }
    const nodes = response?.data?.allCharges?.nodes;
    if (!nodes) {
      return null;
    }
    for (const { id } of nodes) {
      const list = byCharge.get(id) ?? [];
      list.push(reason);
      byCharge.set(id, list);
    }
  }
  return byCharge;
}

async function inParallel<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next];
        next += 1;
        await fn(item);
      }
    }),
  );
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}

export type SnapshotProgress = (done: number, total: number) => void;

export async function snapshotSide(params: {
  server: ReplayServer;
  admin: ServerTarget;
  database: string;
  chargesByOwner: Map<string, string[]>;
  onProgress?: SnapshotProgress;
}): Promise<{ outcomes: Map<string, ChargeOutcome>; sqlMissingInfoAvailable: boolean }> {
  const { server, admin, database, chargesByOwner, onProgress } = params;
  const total = [...chargesByOwner.values()].reduce((sum, ids) => sum + ids.length, 0);
  let done = 0;

  const generated = new Map<string, Generated>();
  const missingInfo = new Map<string, MissingInfoReason[] | null>();
  const sqlMissingInfo = new Map<string, Map<string, MissingInfoReason[]> | null>();

  for (const [ownerId, ids] of chargesByOwner) {
    await inParallel(chunks(ids, BATCH), PARALLEL, async batch => {
      for (const [id, result] of await regenerate(server, ownerId, batch)) {
        generated.set(id, result);
      }
      done += batch.length;
      onProgress?.(done, total);
    });
    // Read after every ledger of the owner is in place: validation reads the stored ledger.
    await inParallel(chunks(ids, BATCH * 5), PARALLEL, async batch => {
      for (const [id, result] of await readMissingInfo(server, ownerId, batch)) {
        missingInfo.set(id, result);
      }
    });
    sqlMissingInfo.set(ownerId, await readSqlMissingInfo(server, ownerId));
  }

  const owners = [...chargesByOwner.keys()];
  const records = await readRecords(admin, database, owners);
  const sqlMissingInfoAvailable = [...sqlMissingInfo.values()].every(value => value !== null);

  const outcomes = new Map<string, ChargeOutcome>();
  for (const [ownerId, ids] of chargesByOwner) {
    const sql = sqlMissingInfo.get(ownerId) ?? null;
    for (const chargeId of ids) {
      const result = generated.get(chargeId) ?? {
        status: 'crash' as const,
        message: 'no result',
        ledgerErrors: [],
        isBalanced: null,
        unbalanced: [],
      };
      outcomes.set(chargeId, {
        chargeId,
        ownerId,
        ...result,
        records: records.get(chargeId) ?? [],
        missingInfo: missingInfo.get(chargeId) ?? null,
        sqlMissingInfo: sql ? [...(sql.get(chargeId) ?? [])].sort() : null,
      });
    }
  }
  return { outcomes, sqlMissingInfoAvailable };
}
