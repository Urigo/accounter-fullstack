import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { getLogger, serializeError } from '../../../observability/log.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import {
  IsraeliCorporationsRegistryClient,
  type IsraeliCorporation,
} from '../../app-providers/israeli-corporations-registry.js';
import { withTenantContext } from '../../email-ingestion/helpers/email-ingestion-tenant-context.helper.js';
import { currentFacts } from '../helpers/current-rows.helper.js';
import {
  COMPANY_REGISTRY_VIEW,
  registryChanged,
  registryFacts,
  registryRows,
} from '../helpers/registry.helper.js';
import type {
  IGetRegistryCorporationNumberQuery,
  IListRegistryTenantsQuery,
  ITryLockCompanyRegistrySyncQuery,
} from '../types.js';
import {
  ensureAccount,
  readOwnerRecords,
  replaceOlderSnapshots,
  writeSnapshot,
  type AuthoritySnapshotRecord,
} from './authority-records.provider.js';

const { log } = getLogger(import.meta.url);

// Every tenant has a membership or an invitation, and neither table has row level security.
const listRegistryTenants = sql<IListRegistryTenantsQuery>`
  SELECT DISTINCT tenant.business_id AS "business_id!"
  FROM (
    SELECT business_id FROM accounter_schema.business_users
    UNION
    SELECT business_id FROM accounter_schema.invitations
  ) AS tenant
  WHERE tenant.business_id IS NOT NULL
  ORDER BY 1;`;

const getRegistryCorporationNumber = sql<IGetRegistryCorporationNumberQuery>`
  SELECT ab.company_tax_id, b.vat_number
  FROM accounter_schema.businesses_admin ab
  LEFT JOIN accounter_schema.businesses b ON b.id = ab.id
  WHERE ab.id = $ownerId!;`;

// Held until the transaction ends, so two runs never store the same record twice
const tryLockCompanyRegistrySync = sql<ITryLockCompanyRegistrySyncQuery>`
  SELECT pg_try_advisory_xact_lock(
    hashtext('accounter.company_registry_sync'),
    hashtext($ownerId!)
  ) AS locked;`;

type Queryable = Parameters<typeof getRegistryCorporationNumber.run>[1];

/** A record that did not change is stored again after this many days, to say it was looked at. */
export const REGISTRY_RECHECK_DAYS = 30;

const DAY = 24 * 60 * 60 * 1000;
const daysBetween = (from: string, to: string): number =>
  Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export type RegistryStoreOutcome =
  | { outcome: 'STORED'; snapshot: AuthoritySnapshotRecord }
  | { outcome: 'UNCHANGED'; snapshot: AuthoritySnapshotRecord }
  | { outcome: 'BUSY' };

/**
 * Stores the registrar's record of a business as a confirmed snapshot, on a connection the
 * caller opened a transaction on. A record that says what the standing snapshot says is not
 * stored again, unless that snapshot is older than `recheckDays`.
 *
 * Nobody confirms this snapshot by hand: it is the registrar's own published data, copied field
 * by field.
 */
export async function storeRegistryRecord(
  db: Queryable,
  options: {
    ownerId: string;
    corporation: IsraeliCorporation;
    today: string;
    userId: string | null;
    recheckDays: number;
  },
): Promise<RegistryStoreOutcome> {
  const { ownerId, corporation, today, userId, recheckDays } = options;
  const [{ locked } = { locked: false }] = await tryLockCompanyRegistrySync.run({ ownerId }, db);
  if (!locked) return { outcome: 'BUSY' };

  const account = await ensureAccount(db, ownerId, 'COMPANY_RECORD');
  const records = await readOwnerRecords(db, ownerId);
  const snapshots = records.snapshots.filter(
    snapshot => snapshot.accountId === account.id && snapshot.viewKey === COMPANY_REGISTRY_VIEW,
  );
  const standing = snapshots.find(snapshot => snapshot.status === 'CONFIRMED');
  const fetched = registryFacts(corporation);
  if (
    standing &&
    daysBetween(standing.asOfDate, today) < recheckDays &&
    !registryChanged(currentFacts([standing], records.facts), fetched)
  ) {
    return { outcome: 'UNCHANGED', snapshot: standing };
  }

  const snapshot = await writeSnapshot(
    db,
    {
      ownerId,
      accountId: account.id,
      viewKey: COMPANY_REGISTRY_VIEW,
      captureMethod: 'API',
      note: null,
      periodFrom: null,
      periodTo: null,
      userId,
      rows: registryRows(corporation, today),
    },
    'CONFIRMED',
  );
  await replaceOlderSnapshots(db, snapshot);
  return { outcome: 'STORED', snapshot };
}

export interface CompanyRegistrySyncResult {
  tenants: number;
  stored: number;
  unchanged: number;
  /** businesses without a corporation number, or that the registrar does not list */
  notListed: number;
  failed: number;
}

/**
 * Keeps the Companies Registrar's record of every business up to date. The registrar publishes
 * it as open data, so this is the one authority Accounter reads without anybody exporting
 * anything.
 *
 * Runs outside a request (the server's scheduled job), so it depends only on `DBProvider` and
 * the registrar's client. Each business is read and written in a transaction pinned to it: the
 * tables have row level security, and nothing here reads across businesses.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class CompanyRegistrySyncProvider {
  constructor(
    private dbProvider: DBProvider,
    private registry: IsraeliCorporationsRegistryClient,
  ) {}

  public async sync(options: { today?: string } = {}): Promise<CompanyRegistrySyncResult> {
    const today = options.today ?? todayTimelessDate();
    const tenants = await listRegistryTenants.run(undefined, this.dbProvider);
    const result: CompanyRegistrySyncResult = {
      tenants: tenants.length,
      stored: 0,
      unchanged: 0,
      notListed: 0,
      failed: 0,
    };
    for (const { business_id: ownerId } of tenants) {
      try {
        const outcome = await this.syncBusiness(ownerId, today);
        if (outcome === 'STORED') result.stored++;
        else if (outcome === 'NOT_LISTED') result.notListed++;
        else result.unchanged++;
      } catch (error) {
        // One business that fails (the registrar is down, a number it rejects) does not stop
        // the others. The next run tries it again.
        result.failed++;
        log('warn', 'company-registry-sync-business-failed', {
          ownerId,
          error: serializeError(error),
        });
      }
    }
    return result;
  }

  private async syncBusiness(
    ownerId: string,
    today: string,
  ): Promise<'STORED' | 'UNCHANGED' | 'NOT_LISTED'> {
    const pool = this.dbProvider.pool;
    const number = await withTenantContext(pool, ownerId, async client => {
      const [row] = await getRegistryCorporationNumber.run({ ownerId }, client);
      return row?.company_tax_id?.trim() || row?.vat_number?.trim() || null;
    });
    if (!number) return 'NOT_LISTED';

    // The registrar is asked outside any transaction: a connection must not wait on it.
    const corporation = await this.registry.getCorporationByNumber(number);
    if (!corporation) return 'NOT_LISTED';

    const stored = await withTenantContext(pool, ownerId, client =>
      storeRegistryRecord(client, {
        ownerId,
        corporation,
        today,
        userId: null,
        recheckDays: REGISTRY_RECHECK_DAYS,
      }),
    );
    return stored.outcome === 'STORED' ? 'STORED' : 'UNCHANGED';
  }
}
