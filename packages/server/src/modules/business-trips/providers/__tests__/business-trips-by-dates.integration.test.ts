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

type TripTools = {
  /** Books a charge of the trip with one ledger record dated `invoiceDate` */
  addLedger: (trip: string, invoiceDate: string, owner?: 'owner' | 'other') => Promise<void>;
  /** The names `getBusinessTripsCrossingDates` gives for the year */
  crossingTripsOfYear: (year: number) => Promise<string[]>;
  /** The names `getUndatedBusinessTripsWithLedgerByDates` gives for the year */
  undatedTripsOfYear: (year: number) => Promise<string[]>;
};

async function withTrips(
  trips: Record<string, Stay[]>,
  fn: (tripsOfYear: (year: number) => Promise<string[]>, tools: TripTools) => Promise<void>,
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
    const otherUndatedId = await insertTrip(otherOwnerId, 'other business, undated', []);
    const idByName = new Map([...nameById].map(([id, name]) => [name, id]));
    const addLedger: TripTools['addLedger'] = async (trip, invoiceDate, owner = 'owner') => {
      const tripOwner = owner === 'owner' ? ownerId : otherOwnerId;
      const tripId = owner === 'owner' ? idByName.get(trip) : otherUndatedId;
      const {
        rows: [{ id: chargeId }],
      } = await client.query<{ id: string }>(
        `INSERT INTO accounter_schema.charges (owner_id, user_description) VALUES ($1, $2)
         RETURNING id`,
        [tripOwner, `${trip} ${run}`],
      );
      await client.query(
        `INSERT INTO accounter_schema.business_trip_charges (charge_id, business_trip_id, owner_id)
         VALUES ($1, $2, $3)`,
        [chargeId, tripId, tripOwner],
      );
      await client.query(
        `INSERT INTO accounter_schema.ledger_records
           (owner_id, charge_id, debit_entity1, debit_local_amount1, credit_entity1,
            credit_local_amount1, currency, invoice_date, value_date)
         VALUES ($1, $2, $3, 100, $4, 100, 'ILS', $5, $5)`,
        [tripOwner, chargeId, attendees[1], tripOwner, invoiceDate],
      );
    };

    const provider = new BusinessTripsProvider(
      asTenantClient(client),
      {} as unknown as AdminContextProvider,
    );
    const yearOf = (year: number) => ({
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
      ownerId,
    });
    await fn(
      async year => {
        const rows = await provider.getBusinessTripsByDates(yearOf(year));
        return rows.map(row => nameById.get(row.id) ?? `unexpected ${row.id}`).sort();
      },
      {
        addLedger,
        crossingTripsOfYear: async year => {
          const rows = await provider.getBusinessTripsCrossingDates(yearOf(year));
          return rows.map(row => nameById.get(row.id) ?? `unexpected ${row.id}`).sort();
        },
        undatedTripsOfYear: async year => {
          const rows = await provider.getUndatedBusinessTripsWithLedgerByDates(yearOf(year));
          // the name as stored, less the run's suffix
          rows.map(row => expect(row.name).toBe(`${nameById.get(row.id)} ${run}`));
          return rows.map(row => nameById.get(row.id) ?? `unexpected ${row.id}`).sort();
        },
      },
    );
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

  // A trip that crosses the year end belongs to both years, each for its days. It is not one of a
  // year's whole trips: `getBusinessTripsCrossingDates` gives it, for both years.
  it('leaves a trip that crosses the year end to the crossing query, which gives it for both years', async () => {
    await withTrips(
      {
        'crosses the year end': [[`${YEAR}-12-28`, `${YEAR + 1}-01-03`]],
        'ends 31 Dec': [[`${YEAR}-12-28`, `${YEAR}-12-31`]],
        'starts 1 Jan of the next year': [[`${YEAR + 1}-01-01`, `${YEAR + 1}-01-03`]],
      },
      async (tripsOfYear, { crossingTripsOfYear }) => {
        expect(await tripsOfYear(YEAR)).toEqual(['ends 31 Dec']);
        expect(await tripsOfYear(YEAR + 1)).toEqual(['starts 1 Jan of the next year']);
        expect(await crossingTripsOfYear(YEAR)).toEqual(['crosses the year end']);
        expect(await crossingTripsOfYear(YEAR + 1)).toEqual(['crosses the year end']);
        expect(await crossingTripsOfYear(YEAR - 1)).toEqual([]);
        expect(await crossingTripsOfYear(YEAR + 2)).toEqual([]);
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

/**
 * The trips `getBusinessTripsByDates` leaves out for lack of dates are in no tax year, so nothing
 * summarises them. The tax computation names the ones that have ledger in the year, which
 * `getUndatedBusinessTripsWithLedgerByDates` finds.
 */
describe('getUndatedBusinessTripsWithLedgerByDates for a tax year', () => {
  it('gives the trips without a date range that have ledger in the year', async () => {
    await withTrips(
      {
        'no attendees': [],
        'no departure': [[`${YEAR}-03-01`, null]],
        'no arrival': [[null, `${YEAR}-03-05`]],
        'one attendee without dates': [
          [`${YEAR}-04-01`, `${YEAR}-04-05`],
          [null, null],
        ],
        'no attendees, ledger next year': [],
        'no attendees, no ledger': [],
        dated: [[`${YEAR}-06-01`, `${YEAR}-06-05`]],
      },
      async (tripsOfYear, { addLedger, undatedTripsOfYear }) => {
        await addLedger('no attendees', `${YEAR}-01-01`);
        await addLedger('no departure', `${YEAR}-12-31`);
        await addLedger('no arrival', `${YEAR}-07-15`);
        await addLedger('one attendee without dates', `${YEAR}-04-03`);
        await addLedger('no attendees, ledger next year', `${YEAR + 1}-01-01`);
        await addLedger('dated', `${YEAR}-06-03`);
        // another business's undated trip with ledger in the year is not this business's
        await addLedger('other business, undated', `${YEAR}-06-03`, 'other');

        // a trip is dated by the attendees that have dates: one of them is enough
        expect(await tripsOfYear(YEAR)).toEqual(['dated', 'one attendee without dates']);
        expect(await undatedTripsOfYear(YEAR)).toEqual([
          'no arrival',
          'no attendees',
          'no departure',
        ]);
        expect(await undatedTripsOfYear(YEAR + 1)).toEqual(['no attendees, ledger next year']);
        expect(await undatedTripsOfYear(YEAR - 1)).toEqual([]);
      },
    );
  });

  it('gives a trip with several charges in the year once', async () => {
    await withTrips({ 'no attendees': [] }, async (_tripsOfYear, { addLedger, undatedTripsOfYear }) => {
      await addLedger('no attendees', `${YEAR}-02-01`);
      await addLedger('no attendees', `${YEAR}-09-01`);
      expect(await undatedTripsOfYear(YEAR)).toEqual(['no attendees']);
    });
  });
});

describe('getBusinessTripsCrossingDates for a tax year', () => {
  it('gives the trips with days inside the year and days outside it, of this business only', async () => {
    await withTrips(
      {
        'crosses the start': [[`${YEAR - 1}-12-30`, `${YEAR}-01-02`]],
        'crosses the end': [[`${YEAR}-12-30`, `${YEAR + 1}-01-02`]],
        'longer than the year': [[`${YEAR - 1}-12-01`, `${YEAR + 1}-01-15`]],
        // one attendee stays within the year, the other goes on into the next
        'second attendee crosses the end': [
          [`${YEAR}-12-20`, `${YEAR}-12-24`],
          [`${YEAR}-12-20`, `${YEAR + 1}-01-01`],
        ],
        'within the year': [[`${YEAR}-06-01`, `${YEAR}-06-05`]],
        'whole year': [[`${YEAR}-01-01`, `${YEAR}-12-31`]],
        'before the year': [[`${YEAR - 1}-06-01`, `${YEAR - 1}-12-31`]],
        'after the year': [[`${YEAR + 1}-01-01`, `${YEAR + 1}-01-05`]],
        'no departure': [[`${YEAR}-12-30`, null]],
        'no attendees': [],
      },
      async (_tripsOfYear, { crossingTripsOfYear }) => {
        expect(await crossingTripsOfYear(YEAR)).toEqual([
          'crosses the end',
          'crosses the start',
          'longer than the year',
          'second attendee crosses the end',
        ]);
      },
    );
  });
});
