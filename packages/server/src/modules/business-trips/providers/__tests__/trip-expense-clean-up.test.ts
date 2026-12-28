import { describe, expect, it } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { TransactionsProvider } from '../../../transactions/providers/transactions.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../business-trips-expenses-other.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../business-trips-expenses.provider.js';
import type { BusinessTripsProvider } from '../business-trips.provider.js';

/**
 * Changing a trip expense first reads what is cached about it, to know what to forget. The change
 * waits for those reads: nothing is written before they answer, and one that fails is not lost.
 */

const TRIP = 'trip';
const EXPENSE = 'expense';
const expenseRow = { id: EXPENSE, business_trip_id: TRIP };

const adminContext = {
  getVerifiedAdminContext: async () => ({ ownerId: 'owner' }),
} as unknown as AdminContextProvider;

/** Lists the statements it gets. A read is held until the test answers it. */
class HeldDatabase {
  readonly statements: string[] = [];
  private held: PromiseWithResolvers<{ rows: object[] }>[] = [];

  readonly client = {
    query: (text: string) => {
      const [verb] = text.trim().split(/\s/, 1);
      this.statements.push(verb);
      if (verb !== 'SELECT') {
        return Promise.resolve({ rows: [], rowCount: 0 });
      }
      const read = Promise.withResolvers<{ rows: object[] }>();
      this.held.push(read);
      return read.promise;
    },
  } as unknown as TenantAwareDBClient;

  /** The reads sent so far and not answered yet, once whatever does not wait for them has run. */
  async takeReads() {
    await new Promise(resolve => setImmediate(resolve));
    return this.held.splice(0);
  }

  async answerReads(rows: object[]) {
    const reads = await this.takeReads();
    for (const read of reads) {
      read.resolve({ rows });
    }
    return reads.length;
  }
}

function createExpensesProvider(db: TenantAwareDBClient) {
  return new BusinessTripExpensesProvider(
    db,
    adminContext,
    {} as BusinessTripsProvider,
    new BusinessTripFlightsExpensesProvider(db, adminContext),
    new BusinessTripAccommodationsExpensesProvider(db, adminContext),
    new BusinessTripTravelAndSubsistenceExpensesProvider(db, adminContext),
    new BusinessTripOtherExpensesProvider(db, adminContext),
    new BusinessTripCarRentalExpensesProvider(db, adminContext),
    {} as TransactionsProvider,
  );
}

const params = { businessTripExpenseId: EXPENSE };

describe.each<[string, (db: TenantAwareDBClient) => Promise<unknown>]>([
  [
    'flight',
    db =>
      new BusinessTripFlightsExpensesProvider(db, adminContext).updateBusinessTripFlightsExpense(
        params,
      ),
  ],
  [
    'accommodation',
    db =>
      new BusinessTripAccommodationsExpensesProvider(
        db,
        adminContext,
      ).updateBusinessTripAccommodationsExpense(params),
  ],
  [
    'travel and subsistence',
    db =>
      new BusinessTripTravelAndSubsistenceExpensesProvider(
        db,
        adminContext,
      ).updateBusinessTripTravelAndSubsistenceExpense(params),
  ],
  [
    'other',
    db =>
      new BusinessTripOtherExpensesProvider(db, adminContext).updateBusinessTripOtherExpense(
        params,
      ),
  ],
  [
    'car rental',
    db =>
      new BusinessTripCarRentalExpensesProvider(
        db,
        adminContext,
      ).updateBusinessTripCarRentalExpense(params),
  ],
])('updating the %s details of a trip expense', (_kind, update) => {
  it('writes once its clean-up read has answered', async () => {
    const db = new HeldDatabase();
    const updated = update(db.client);

    const reads = await db.takeReads();
    expect(db.statements).toEqual(['SELECT']);

    reads[0].resolve({ rows: [expenseRow] });
    await updated;
    expect(db.statements).toEqual(['SELECT', 'UPDATE']);
  });

  it('fails, with nothing written, when its clean-up read fails', async () => {
    const db = new HeldDatabase();
    const updated = update(db.client);

    const [read] = await db.takeReads();
    read.reject(new Error('the read failed'));

    await expect(updated).rejects.toThrow('the read failed');
    expect(db.statements).toEqual(['SELECT']);
  });
});

describe('deleting a trip expense', () => {
  it('writes once the clean-up reads of all five kinds have answered', async () => {
    const db = new HeldDatabase();
    const deleted = createExpensesProvider(db.client).deleteBusinessTripExpense(params);

    expect(await db.answerReads([expenseRow])).toBe(1);
    // each kind reads the expenses of the trip, then the expense
    expect(await db.answerReads([])).toBe(5);
    const [last, ...others] = await db.takeReads();
    expect(others).toHaveLength(4);
    others.map(read => read.resolve({ rows: [] }));
    expect(await db.takeReads()).toEqual([]);
    expect(new Set(db.statements)).toEqual(new Set(['SELECT']));

    last.resolve({ rows: [] });
    await deleted;
    expect(db.statements.at(-1)).toBe('DELETE');
  });

  it('fails, with nothing written, when the read of one kind fails', async () => {
    const db = new HeldDatabase();
    const deleted = createExpensesProvider(db.client).deleteBusinessTripExpense(params);

    await db.answerReads([expenseRow]);
    const [first, ...others] = await db.takeReads();
    first.reject(new Error('the read failed'));
    others.map(read => read.resolve({ rows: [] }));

    await expect(deleted).rejects.toThrow('the read failed');
    expect(new Set(db.statements)).toEqual(new Set(['SELECT']));
  });
});

describe('adding a trip expense', () => {
  it('waits for the clean-up reads, one for each kind however many expenses the trip has', async () => {
    const db = new HeldDatabase();
    const inserted = createExpensesProvider(db.client).insertBusinessTripExpense({
      businessTripId: TRIP,
      category: 'FLIGHT',
    });

    const expenses = ['a', 'b', 'c'].map(id => ({ id, business_trip_id: TRIP }));
    expect(await db.answerReads(expenses)).toBe(1);
    expect(await db.answerReads(expenses)).toBe(5);
    expect(new Set(db.statements)).toEqual(new Set(['SELECT']));
    expect(await db.answerReads(expenses)).toBe(5);

    await inserted;
    expect(db.statements.at(-1)).toBe('INSERT');
  });
});
