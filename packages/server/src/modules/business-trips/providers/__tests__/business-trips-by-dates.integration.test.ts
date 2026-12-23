import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeTestDb, connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import {
  ensureBusinessForEntity,
  ensureFinancialEntity,
} from '../../../../__tests__/helpers/seed-helpers.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripsProvider } from '../business-trips.provider.js';

/**
 * Which trips `getBusinessTripsByDates` gives for a tax year, as the tax computation asks for them
 * (1 January to 31 December of the year, for one business). The trip's dates are the earliest
 * arrival and the latest departure of its attendees.
 *
 * Each case writes its business and trips in a transaction and rolls it back.
 */

const YEAR = 2015;

let pool: Pool;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
});

afterAll(async () => {
  await closeTestDb();
});

type Stay = [arrival: string | null, departure: string | null];

async function withTrips(
  trips: Record<string, Stay[]>,
  fn: (tripsOfYear: (year: number) => Promise<string[]>) => Promise<void>,
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const run = randomUUID();
    const business = async (name: string) => {
      const { id } = await ensureFinancialEntity(client, { name: `${name} ${run}`, type: 'business' });
      await ensureBusinessForEntity(client, id, { ownerId: id });
      return id;
    };
    const ownerId = await business('trips-by-dates owner');
    const otherOwnerId = await business('trips-by-dates other owner');
    const attendees = [ownerId, await business('trips-by-dates second attendee')];

    const insertTrip = async (owner: string, name: string, stays: Stay[]) => {
      const {
        rows: [{ id }],
      } = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.business_trips (name, owner_id) VALUES ($1, $2) RETURNING id`,
        [`${name} ${run}`, owner],
      );
      for (const [index, [arrival, departure]] of stays.entries()) {
        await client.query(
          `INSERT INTO accounter_schema.business_trips_attendees
             (business_trip_id, attendee_business_id, arrival, departure, owner_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, attendees[index], arrival, departure, owner],
        );
      }
      return id;
    };

    const nameById = new Map<string, string>();
    for (const [name, stays] of Object.entries(trips)) {
      nameById.set(await insertTrip(ownerId, name, stays), name);
    }
    // another business's trip in the middle of the year never counts
    await insertTrip(otherOwnerId, 'other business', [[`${YEAR}-06-01`, `${YEAR}-06-05`]]);

    const provider = new BusinessTripsProvider(
      asTenantClient(client),
      {} as unknown as AdminContextProvider,
    );
    await fn(async year => {
      const rows = await provider.getBusinessTripsByDates({
        fromDate: `${year}-01-01` as TimelessDateString,
        toDate: `${year}-12-31` as TimelessDateString,
        ownerId,
      });
      return rows.map(row => nameById.get(row.id) ?? `unexpected ${row.id}`).sort();
    });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** The provider only runs its queries on the client, so the transaction's connection will do */
function asTenantClient(client: PoolClient) {
  return {
    query: (text: string, values?: unknown[]) => client.query(text, values),
  } as unknown as TenantAwareDBClient;
}

describe('getBusinessTripsByDates for a tax year', () => {
  it('includes a trip that ends on 31 December', async () => {
    await withTrips(
      {
        'ends 30 Dec': [[`${YEAR}-12-27`, `${YEAR}-12-30`]],
        'ends 31 Dec': [[`${YEAR}-12-28`, `${YEAR}-12-31`]],
        'one day, 31 Dec': [[`${YEAR}-12-31`, `${YEAR}-12-31`]],
      },
      async tripsOfYear => {
        expect(await tripsOfYear(YEAR)).toEqual(['ends 30 Dec', 'ends 31 Dec', 'one day, 31 Dec']);
        expect(await tripsOfYear(YEAR + 1)).toEqual([]);
        expect(await tripsOfYear(YEAR - 1)).toEqual([]);
      },
    );
  });

  it('includes a trip that starts on 1 January, in that year only', async () => {
    await withTrips(
      {
        'starts 1 Jan': [[`${YEAR}-01-01`, `${YEAR}-01-05`]],
        'one day, 1 Jan': [[`${YEAR}-01-01`, `${YEAR}-01-01`]],
      },
      async tripsOfYear => {
        expect(await tripsOfYear(YEAR)).toEqual(['one day, 1 Jan', 'starts 1 Jan']);
        expect(await tripsOfYear(YEAR - 1)).toEqual([]);
      },
    );
  });

  it('takes the latest departure of the attendees as the end of the trip', async () => {
    await withTrips(
      {
        'second attendee leaves on 31 Dec': [
          [`${YEAR}-12-20`, `${YEAR}-12-24`],
          [`${YEAR}-12-22`, `${YEAR}-12-31`],
        ],
      },
      async tripsOfYear => {
        expect(await tripsOfYear(YEAR)).toEqual(['second attendee leaves on 31 Dec']);
      },
    );
  });

  // Not decided here: which year the excess of a trip that crosses the year end belongs to is a
  // tax question. Until it is answered such a trip is in neither year, as before.
  it('still leaves a trip that crosses the year end out of both years', async () => {
    await withTrips(
      {
        'crosses the year end': [[`${YEAR}-12-28`, `${YEAR + 1}-01-03`]],
        'ends 31 Dec': [[`${YEAR}-12-28`, `${YEAR}-12-31`]],
        'starts 1 Jan of the next year': [[`${YEAR + 1}-01-01`, `${YEAR + 1}-01-03`]],
      },
      async tripsOfYear => {
        expect(await tripsOfYear(YEAR)).toEqual(['ends 31 Dec']);
        expect(await tripsOfYear(YEAR + 1)).toEqual(['starts 1 Jan of the next year']);
      },
    );
  });

  it('leaves out a trip without attendee dates', async () => {
    await withTrips(
      {
        'no attendees': [],
        'no departure': [[`${YEAR}-03-01`, null]],
      },
      async tripsOfYear => {
        expect(await tripsOfYear(YEAR)).toEqual([]);
      },
    );
  });
});
