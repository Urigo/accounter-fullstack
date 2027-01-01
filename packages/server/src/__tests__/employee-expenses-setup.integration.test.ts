import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { payrollBusiness } from './helpers/payroll-business.js';

/**
 * A business that starts with employee expenses from nothing: its owner sets them up once, and
 * what the approval of a trip's expense needs is there. All names are made up.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy(
      {},
      {
        has: () => true,
        get: (_, key) =>
          key === 'then'
            ? undefined
            : () => {
                throw new Error(`${String(key)} is stubbed in the expenses set-up test`);
              },
      },
    ),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const business = payrollBusiness('employee-expenses-setup');
const { OWNER, ACCOUNTANT, OWNER_ID, execute, rows } = business;

const TRIP_ROLE = `{ adminContext { businessTripTaxCategory { id name } } }`;
type TripRole = {
  adminContext: { businessTripTaxCategory: { id: string; name: string } | null };
};

beforeAll(async () => {
  await business.start(async () => {});
}, 120_000);

afterAll(async () => {
  await business.stop();
});

describe('setting expenses up in a business with no tax category for trips', () => {
  it('creates the category for the owner, once, and logs it', async () => {
    const before = await execute<TripRole>(OWNER, TRIP_ROLE);
    expect(before.adminContext.businessTripTaxCategory).toBeNull();

    await execute(OWNER, `mutation { setUpEmployeeExpenses(language: ENGLISH) { id } }`);
    const after = await execute<TripRole>(ACCOUNTANT, TRIP_ROLE);
    expect(after.adminContext.businessTripTaxCategory).toEqual({
      id: expect.any(String),
      name: 'Business trips abroad',
    });

    // a second set-up changes nothing
    await execute(OWNER, `mutation { setUpEmployeeExpenses(language: HEBREW) { id } }`);
    expect(await execute<TripRole>(OWNER, TRIP_ROLE)).toEqual(after);

    const logged = await rows<{ details: { mutation?: string } }>(
      `SELECT details FROM accounter_schema.audit_logs
       WHERE business_id = $1 AND action = 'ADMIN_CONTEXT_UPDATED'`,
      [OWNER_ID],
    );
    expect(logged.map(({ details }) => details.mutation)).toEqual(['setUpEmployeeExpenses']);
  });
});
