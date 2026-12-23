import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteBusinessTripAccommodationsExpenseParams,
  IDeleteBusinessTripAccommodationsExpenseQuery,
  IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsQuery,
  IGetBusinessTripsAccommodationsExpensesByIdsQuery,
  IInsertBusinessTripAccommodationsExpenseParams,
  IInsertBusinessTripAccommodationsExpenseQuery,
  IUpdateBusinessTripAccommodationsExpenseParams,
  IUpdateBusinessTripAccommodationsExpenseQuery,
} from '../types.js';

const getBusinessTripsAccommodationsExpensesByBusinessTripIds = sql<IGetBusinessTripsAccommodationsExpensesByBusinessTripIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips_transactions_accommodations a
  LEFT JOIN accounter_schema.extended_business_trip_transactions t
    USING (id)
  WHERE t.business_trip_id IN $$businessTripIds;`;

const getBusinessTripsAccommodationsExpensesByIds = sql<IGetBusinessTripsAccommodationsExpensesByIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips_transactions_accommodations a
  LEFT JOIN accounter_schema.extended_business_trip_transactions t
    USING (id)
  WHERE a.id IN $$expenseIds;`;

const updateBusinessTripAccommodationsExpense = sql<IUpdateBusinessTripAccommodationsExpenseQuery>`
  UPDATE accounter_schema.business_trips_transactions_accommodations
  SET
  country = COALESCE(
    $country,
    country
  ),
  nights_count = COALESCE(
    $nightsCount,
    nights_count
  ),
  attendees_stay = COALESCE(
    $attendeesStay,
    attendees_stay
  )
  WHERE
    id = $businessTripExpenseId
  RETURNING *;
`;

const insertBusinessTripAccommodationsExpense = sql<IInsertBusinessTripAccommodationsExpenseQuery>`
  INSERT INTO accounter_schema.business_trips_transactions_accommodations (id, country, nights_count, attendees_stay, owner_id)
  VALUES($id!, $country, $nightsCount, $attendeesStay, $ownerId!)
  RETURNING *;`;

const deleteBusinessTripAccommodationsExpense = sql<IDeleteBusinessTripAccommodationsExpenseQuery>`
  DELETE FROM accounter_schema.business_trips_transactions_accommodations
  WHERE id = $businessTripExpenseId
  RETURNING id;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripAccommodationsExpensesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchBusinessTripsAccommodationsExpensesByBusinessTripIds(
    businessTripIds: readonly string[],
  ) {
    const businessTripsAccommodationsExpenses =
      await getBusinessTripsAccommodationsExpensesByBusinessTripIds.run(
        {
          businessTripIds,
        },
        this.db,
      );
    return filterByKeys(
      businessTripIds,
      businessTripsAccommodationsExpenses,
      record => record.business_trip_id,
    );
  }

  public getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader = new DataLoader(
    (ids: readonly string[]) => this.batchBusinessTripsAccommodationsExpensesByBusinessTripIds(ids),
  );

  private async batchBusinessTripsAccommodationsExpensesByIds(expenseIds: readonly string[]) {
    const businessTripsAccommodationsExpenses =
      await getBusinessTripsAccommodationsExpensesByIds.run(
        {
          expenseIds,
        },
        this.db,
      );
    return findByKeys(expenseIds, businessTripsAccommodationsExpenses, record => record.id);
  }

  public getBusinessTripsAccommodationsExpensesByIdLoader = new DataLoader(
    (ids: readonly string[]) => this.batchBusinessTripsAccommodationsExpensesByIds(ids),
  );

  public async updateBusinessTripAccommodationsExpense(
    params: IUpdateBusinessTripAccommodationsExpenseParams,
  ) {
    const previous = params.businessTripExpenseId
      ? await this.getBusinessTripsAccommodationsExpensesByIdLoader
          .load(params.businessTripExpenseId)
          .catch(() => undefined)
      : undefined;
    const result = await updateBusinessTripAccommodationsExpense.run(params, this.db);
    if (previous) this.clearExpenseCacheKeys(previous.id, previous.business_trip_id);
    for (const expense of result) {
      this.clearExpenseCacheKeys(expense.id, expense.business_trip_id);
    }
    if (params.businessTripExpenseId) {
      this.getBusinessTripsAccommodationsExpensesByIdLoader.clear(params.businessTripExpenseId);
    }
    return result;
  }

  public async insertBusinessTripAccommodationsExpense(
    params: OptionalOwnerId<IInsertBusinessTripAccommodationsExpenseParams>,
  ) {
    params.attendeesStay ||= [];
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertBusinessTripAccommodationsExpense.run(
      reassureOwnerIdExists(params, ownerId),
      this.db,
    );
    for (const expense of result) {
      this.clearExpenseCacheKeys(expense.id, expense.business_trip_id);
    }
    return result;
  }

  public async deleteBusinessTripAccommodationsExpense(
    params: IDeleteBusinessTripAccommodationsExpenseParams,
  ) {
    const previous = params.businessTripExpenseId
      ? await this.getBusinessTripsAccommodationsExpensesByIdLoader
          .load(params.businessTripExpenseId)
          .catch(() => undefined)
      : undefined;
    const result = await deleteBusinessTripAccommodationsExpense.run(params, this.db);
    if (previous) {
      this.clearExpenseCacheKeys(previous.id, previous.business_trip_id);
    } else if (params.businessTripExpenseId) {
      this.clearExpenseCacheKeys(params.businessTripExpenseId);
    }
    return result;
  }

  private clearExpenseCacheKeys(expenseId?: string | null, businessTripId?: string | null) {
    if (businessTripId) {
      this.getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.clear(businessTripId);
    }
    if (expenseId) {
      this.getBusinessTripsAccommodationsExpensesByIdLoader.clear(expenseId);
    }
  }

  public async invalidateById(expenseId: string) {
    const expense = await this.getBusinessTripsAccommodationsExpensesByIdLoader
      .load(expenseId)
      .catch(() => undefined);
    this.clearExpenseCacheKeys(expenseId, expense?.business_trip_id);
  }

  public async invalidateByBusinessTripId(businessTripId: string) {
    const expenses =
      await this.getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.load(businessTripId);
    for (const expense of expenses ?? []) {
      this.getBusinessTripsAccommodationsExpensesByIdLoader.clear(expense.id);
    }
    this.getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.clear(businessTripId);
  }

  public clearCache() {
    this.getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.clearAll();
    this.getBusinessTripsAccommodationsExpensesByIdLoader.clearAll();
  }
}
