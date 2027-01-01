import DataLoader from 'dataloader';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type {
  IAddExpenseEmployeeQuery,
  IGetExpenseEmployeeOfUserQuery,
  IGetExpenseEmployeesQuery,
  IGetExpenseEmployeesResult,
  IGetTripNamesStartingWithQuery,
  IGetTripsOfEmployeesQuery,
  IGetTripsOfEmployeesResult,
  IHoldTravellerQuery,
  ILinkExpenseEmployeeToUserQuery,
  ISetExpenseManagerQuery,
  ISetInvitationOfExpenseEmployeeQuery,
  ISetPettyCashReportingQuery,
} from '../types.js';

/**
 * The people whose expenses the business pays back. A worker of the payroll has a row in
 * `employees`, with their login; anyone else has what `expense_employees` keeps.
 */
const getExpenseEmployees = sql<IGetExpenseEmployeesQuery>`
  SELECT fe.id,
    fe.owner_id AS "owner_id!",
    fe.name,
    w.first_name AS "first_name?",
    w.last_name AS "last_name?",
    COALESCE(w.email, b.email) AS "email?",
    (w.business_id IS NOT NULL) AS "is_worker!",
    (
      COALESCE(w.user_id, x.user_id) IS NOT NULL
      OR i.accepted_at IS NOT NULL
    ) AS "has_login!",
    (
      COALESCE(w.user_id, x.user_id) IS NULL
      AND i.id IS NOT NULL
      AND i.accepted_at IS NULL
      AND i.expires_at > now()
    ) AS "invitation_pending!",
    x.manager_id AS "manager_id?",
    manager.name AS "manager_name?"
  FROM accounter_schema.financial_entities fe
  JOIN accounter_schema.businesses b
    ON b.id = fe.id
  LEFT JOIN accounter_schema.employees w
    ON w.business_id = fe.id AND w.owner_id = fe.owner_id
  LEFT JOIN accounter_schema.expense_employees x
    ON x.employee_id = fe.id
  LEFT JOIN accounter_schema.invitations i
    ON i.id = COALESCE(w.invitation_id, x.invitation_id)
  LEFT JOIN accounter_schema.financial_entities manager
    ON manager.id = x.manager_id
  WHERE fe.owner_id = $ownerId!
    AND ($ids::UUID[] IS NULL OR fe.id = ANY ($ids::UUID[]))
    AND (
      w.business_id IS NOT NULL
      OR x.employee_id IS NOT NULL
      OR EXISTS (
        SELECT 1
        FROM accounter_schema.netsuite_links l
        WHERE l.owner_id = fe.owner_id AND l.record_type = 'employee' AND l.business_id = fe.id
      )
      OR EXISTS (
        SELECT 1
        FROM accounter_schema.business_trips_attendees a
        WHERE a.attendee_business_id = fe.id
      )
      OR EXISTS (
        SELECT 1
        FROM accounter_schema.employee_expenses e
        WHERE e.employee_id = fe.id
      )
    )
  ORDER BY fe.name, fe.id;`;

const addExpenseEmployee = sql<IAddExpenseEmployeeQuery>`
  INSERT INTO accounter_schema.expense_employees (employee_id, owner_id)
  VALUES ($employeeId!, $ownerId!)
  ON CONFLICT (employee_id) DO NOTHING;`;

const setExpenseManager = sql<ISetExpenseManagerQuery>`
  INSERT INTO accounter_schema.expense_employees (employee_id, owner_id, manager_id)
  VALUES ($employeeId!, $ownerId!, $managerId)
  ON CONFLICT (employee_id) DO UPDATE SET manager_id = EXCLUDED.manager_id;`;

const setInvitationOfExpenseEmployee = sql<ISetInvitationOfExpenseEmployeeQuery>`
  INSERT INTO accounter_schema.expense_employees (employee_id, owner_id, invitation_id)
  VALUES ($employeeId!, $ownerId!, $invitationId!)
  ON CONFLICT (employee_id) DO UPDATE SET invitation_id = EXCLUDED.invitation_id;`;

const linkExpenseEmployeeToUser = sql<ILinkExpenseEmployeeToUserQuery>`
  INSERT INTO accounter_schema.expense_employees (employee_id, owner_id, user_id)
  VALUES ($employeeId!, $ownerId!, $userId!)
  ON CONFLICT (employee_id) DO UPDATE SET user_id = EXCLUDED.user_id
    WHERE expense_employees.user_id IS NULL;`;

// Accepting an invitation runs outside any tenant, so it cannot write the link: until the first
// time the new login is used here, the accepted invitation stands for it.
const getExpenseEmployeeOfUser = sql<IGetExpenseEmployeeOfUserQuery>`
  SELECT x.employee_id, (x.user_id IS NOT NULL) AS "is_linked!"
  FROM accounter_schema.expense_employees x
  LEFT JOIN accounter_schema.invitations i
    ON i.id = x.invitation_id
  WHERE x.owner_id = $ownerId!
    AND (
      x.user_id = $userId!
      OR (
        x.user_id IS NULL
        AND i.business_id = $ownerId!
        AND i.user_id = $userId!
        AND i.accepted_at IS NOT NULL
      )
    )
  ORDER BY (x.user_id IS NULL), x.created_at
  LIMIT 1;`;

// Only where nobody chose a type for them: see `reportAsPettyCash`.
const setPettyCashReporting = sql<ISetPettyCashReportingQuery>`
  UPDATE accounter_schema.businesses
  SET pcn874_record_type_override = 'K'
  WHERE id = $employeeId!
    AND owner_id = $ownerId!
    AND pcn874_record_type_override IS NULL;`;

const getTripNamesStartingWith = sql<IGetTripNamesStartingWithQuery>`
  SELECT name
  FROM accounter_schema.business_trips
  WHERE owner_id = $ownerId!
    AND starts_with(name, $start!);`;

const getTripsOfEmployees = sql<IGetTripsOfEmployeesQuery>`
  SELECT bt.id,
    a.attendee_business_id AS "employee_id!",
    bt.name,
    bt.destination,
    bt.destination_city,
    bt.trip_purpose,
    a.arrival,
    a.departure
  FROM accounter_schema.business_trips bt
  JOIN accounter_schema.business_trips_attendees a
    ON a.business_trip_id = bt.id
  WHERE bt.owner_id = $ownerId!
    AND a.attendee_business_id = ANY ($employeeIds!::UUID[])
    AND ($tripId::UUID IS NULL OR bt.id = $tripId::UUID)
  ORDER BY a.arrival DESC NULLS FIRST, bt.name;`;

const holdTraveller = sql<IHoldTravellerQuery>`
  SELECT attendee_business_id
  FROM accounter_schema.business_trips_attendees
  WHERE business_trip_id = $tripId!
    AND attendee_business_id = $employeeId!
  FOR SHARE;`;

export type ExpenseEmployeeRow = IGetExpenseEmployeesResult;
export type EmployeeTripRow = IGetTripsOfEmployeesResult;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ExpenseEmployeesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private businesses: BusinessesProvider,
  ) {}

  public getEmployees(ownerId: string): Promise<ExpenseEmployeeRow[]> {
    return getExpenseEmployees.run({ ownerId, ids: null }, this.db);
  }

  /** The employee of this business with the id; fails when the business has none. */
  public async requireEmployee(
    ownerId: string,
    employeeId: string,
    client?: PoolClient,
  ): Promise<ExpenseEmployeeRow> {
    const [employee] = await getExpenseEmployees.run(
      { ownerId, ids: [employeeId] },
      client ?? this.db,
    );
    if (!employee) {
      throw new GraphQLError('This employee was not found in the business', {
        extensions: { code: 'NOT_FOUND' },
      });
    }
    return employee;
  }

  public employeeByIdLoader = new DataLoader<
    { ownerId: string; employeeId: string },
    ExpenseEmployeeRow | undefined,
    string
  >(
    async keys => {
      const byOwner = Map.groupBy(keys, key => key.ownerId);
      const rows = (
        await Promise.all(
          [...byOwner].map(([ownerId, ownKeys]) =>
            getExpenseEmployees.run({ ownerId, ids: ownKeys.map(key => key.employeeId) }, this.db),
          ),
        )
      ).flat();
      return findByKeys(
        keys.map(key => key.employeeId),
        rows,
        row => row.id,
      );
    },
    { cacheKeyFn: key => `${key.ownerId}:${key.employeeId}` },
  );

  /** Lists a business among the people whose expenses are paid back. */
  public async addEmployee(
    params: { ownerId: string; employeeId: string },
    client?: PoolClient,
  ): Promise<void> {
    await addExpenseEmployee.run(params, client ?? this.db);
  }

  public async setManager(
    params: { ownerId: string; employeeId: string; managerId: string | null },
    client?: PoolClient,
  ): Promise<void> {
    await setExpenseManager.run(params, client ?? this.db);
  }

  /**
   * The employee a login belongs to, for people who are not workers of the payroll (whose login is
   * in `employees`); null when it belongs to none. `readOnly`: the caller may store nothing, so a
   * new login's link is left for later.
   */
  public async getEmployeeIdOfUser(params: {
    ownerId: string;
    userId: string;
    readOnly?: boolean;
  }): Promise<string | null> {
    const { ownerId, userId, readOnly } = params;
    const [found] = await getExpenseEmployeeOfUser.run({ ownerId, userId }, this.db);
    if (!found) {
      return null;
    }
    if (!found.is_linked && !readOnly) {
      await this.linkToUser({ ownerId, userId, employeeId: found.employee_id });
    }
    return found.employee_id;
  }

  /** Gives a person who is not a worker of the payroll the login of a member of the business. */
  public async linkToUser(params: {
    ownerId: string;
    employeeId: string;
    userId: string;
  }): Promise<void> {
    await linkExpenseEmployeeToUser.run(params, this.db);
  }

  public async setInvitation(params: {
    ownerId: string;
    employeeId: string;
    invitationId: string;
  }): Promise<void> {
    await setInvitationOfExpenseEmployee.run(params, this.db);
  }

  /**
   * An employee gives no tax invoice of their own, so the VAT of what they bought is reported as
   * petty cash (`K` in the detailed VAT report). Without this the report would hold a regular
   * invoice with no VAT number, which the Tax Authority refuses. A type somebody chose stays.
   */
  public async reportAsPettyCash(
    params: { ownerId: string; employeeId: string },
    client?: PoolClient,
  ): Promise<void> {
    await setPettyCashReporting.run(params, client ?? this.db);
    this.businesses.invalidateBusinessById(params.employeeId);
  }

  public async getTripNamesStartingWith(
    ownerId: string,
    start: string,
    client?: PoolClient,
  ): Promise<Set<string>> {
    const rows = await getTripNamesStartingWith.run({ ownerId, start }, client ?? this.db);
    return new Set(rows.map(row => row.name));
  }

  /** The trips each employee travels on, latest first. */
  public tripsByEmployeeLoader = new DataLoader<
    { ownerId: string; employeeId: string },
    EmployeeTripRow[],
    string
  >(
    async keys => {
      const byOwner = Map.groupBy(keys, key => key.ownerId);
      const rows = (
        await Promise.all(
          [...byOwner].map(([ownerId, ownKeys]) =>
            getTripsOfEmployees.run(
              { ownerId, employeeIds: ownKeys.map(key => key.employeeId), tripId: null },
              this.db,
            ),
          ),
        )
      ).flat();
      return filterByKeys(
        keys.map(key => key.employeeId),
        rows,
        row => row.employee_id,
      );
    },
    { cacheKeyFn: key => `${key.ownerId}:${key.employeeId}` },
  );

  /**
   * Whether the employee travels on the trip. Nobody can take them off it before the transaction of
   * `client` ends.
   */
  public async holdTraveller(
    params: { employeeId: string; tripId: string },
    client: PoolClient,
  ): Promise<boolean> {
    const held = await holdTraveller.run(params, client);
    return held.length > 0;
  }

  /** The trip, when the employee travels on it. */
  public async getTrip(
    { ownerId, employeeId, tripId }: { ownerId: string; employeeId: string; tripId: string },
    client?: PoolClient,
  ): Promise<EmployeeTripRow | undefined> {
    const [trip] = await getTripsOfEmployees.run(
      { ownerId, employeeIds: [employeeId], tripId },
      client ?? this.db,
    );
    return trip;
  }
}
