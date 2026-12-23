import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteBusinessTripTravelAndSubsistenceExpenseParams,
  IDeleteBusinessTripTravelAndSubsistenceExpenseQuery,
  IGetBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdsQuery,
  IGetBusinessTripsTravelAndSubsistenceExpensesByIdsQuery,
  IInsertBusinessTripTravelAndSubsistenceExpenseParams,
  IInsertBusinessTripTravelAndSubsistenceExpenseQuery,
  IUpdateBusinessTripTravelAndSubsistenceExpenseParams,
  IUpdateBusinessTripTravelAndSubsistenceExpenseQuery,
} from '../types.js';

const getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIds = sql<IGetBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips_transactions_tns a
  LEFT JOIN accounter_schema.extended_business_trip_transactions t
    USING (id)
  WHERE t.business_trip_id = ANY($businessTripIds!::UUID[]);`;

const getBusinessTripsTravelAndSubsistenceExpensesByIds = sql<IGetBusinessTripsTravelAndSubsistenceExpensesByIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips_transactions_tns a
  LEFT JOIN accounter_schema.extended_business_trip_transactions t
    USING (id)
  WHERE t.id = ANY($expenseIds!::UUID[]);`;

const updateBusinessTripTravelAndSubsistenceExpense = sql<IUpdateBusinessTripTravelAndSubsistenceExpenseQuery>`
  UPDATE accounter_schema.business_trips_transactions_tns
  SET
  expense_type = COALESCE(
    $expenseType,
    expense_type
  )
  WHERE
    id = $businessTripExpenseId
  RETURNING *;
`;

const insertBusinessTripTravelAndSubsistenceExpense = sql<IInsertBusinessTripTravelAndSubsistenceExpenseQuery>`
  INSERT INTO accounter_schema.business_trips_transactions_tns (id, expense_type, owner_id)
  VALUES($id!, $expenseType, $ownerId!)
  RETURNING *;`;

const deleteBusinessTripTravelAndSubsistenceExpense = sql<IDeleteBusinessTripTravelAndSubsistenceExpenseQuery>`
  DELETE FROM accounter_schema.business_trips_transactions_tns
  WHERE id = $businessTripExpenseId
  RETURNING id;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripTravelAndSubsistenceExpensesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIds(
    businessTripIds: readonly string[],
  ) {
    const businessTripsTravelAndSubsistenceExpenses =
      await getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIds.run(
        {
          businessTripIds: [...businessTripIds],
        },
        this.db,
      );
    return filterByKeys(
      businessTripIds,
      businessTripsTravelAndSubsistenceExpenses,
      record => record.business_trip_id,
    );
  }

  public getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader = new DataLoader(
    (ids: readonly string[]) =>
      this.batchBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIds(ids),
  );

  private async batchBusinessTripsTravelAndSubsistenceExpensesByIds(expenseIds: readonly string[]) {
    const businessTripsTravelAndSubsistenceExpenses =
      await getBusinessTripsTravelAndSubsistenceExpensesByIds.run(
        {
          expenseIds: [...expenseIds],
        },
        this.db,
      );
    return findByKeys(expenseIds, businessTripsTravelAndSubsistenceExpenses, record => record.id);
  }

  public getBusinessTripsTravelAndSubsistenceExpensesByIdLoader = new DataLoader(
    (ids: readonly string[]) => this.batchBusinessTripsTravelAndSubsistenceExpensesByIds(ids),
  );

  public async updateBusinessTripTravelAndSubsistenceExpense(
    params: IUpdateBusinessTripTravelAndSubsistenceExpenseParams,
  ) {
    const previous = params.businessTripExpenseId
      ? await this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader
          .load(params.businessTripExpenseId)
          .catch(() => undefined)
      : undefined;
    const result = await updateBusinessTripTravelAndSubsistenceExpense.run(params, this.db);
    if (previous) this.clearExpenseCacheKeys(previous.id, previous.business_trip_id);
    for (const expense of result) {
      this.clearExpenseCacheKeys(expense.id, expense.business_trip_id);
    }
    if (params.businessTripExpenseId) {
      this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader.clear(
        params.businessTripExpenseId,
      );
    }
    return result;
  }

  public async insertBusinessTripTravelAndSubsistenceExpense(
    params: OptionalOwnerId<IInsertBusinessTripTravelAndSubsistenceExpenseParams>,
  ) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertBusinessTripTravelAndSubsistenceExpense.run(
      reassureOwnerIdExists(params, ownerId),
      this.db,
    );
    for (const expense of result) {
      this.clearExpenseCacheKeys(expense.id, expense.business_trip_id);
    }
    return result;
  }

  public async deleteBusinessTripTravelAndSubsistenceExpense(
    params: IDeleteBusinessTripTravelAndSubsistenceExpenseParams,
  ) {
    const previous = params.businessTripExpenseId
      ? await this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader
          .load(params.businessTripExpenseId)
          .catch(() => undefined)
      : undefined;
    const result = await deleteBusinessTripTravelAndSubsistenceExpense.run(params, this.db);
    if (previous) {
      this.clearExpenseCacheKeys(previous.id, previous.business_trip_id);
    } else if (params.businessTripExpenseId) {
      this.clearExpenseCacheKeys(params.businessTripExpenseId);
    }
    return result;
  }

  private clearExpenseCacheKeys(expenseId?: string | null, businessTripId?: string | null) {
    if (businessTripId) {
      this.getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader.clear(businessTripId);
    }
    if (expenseId) {
      this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader.clear(expenseId);
    }
  }

  public async invalidateById(expenseId: string) {
    const expense = await this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader
      .load(expenseId)
      .catch(() => undefined);
    this.clearExpenseCacheKeys(expenseId, expense?.business_trip_id);
  }

  public async invalidateByBusinessTripId(businessTripId: string) {
    const expenses =
      await this.getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader.load(
        businessTripId,
      );
    for (const expense of expenses ?? []) {
      this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader.clear(expense.id);
    }
    this.getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader.clear(businessTripId);
  }

  public clearCache() {
    this.getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader.clearAll();
    this.getBusinessTripsTravelAndSubsistenceExpensesByIdLoader.clearAll();
  }
}
