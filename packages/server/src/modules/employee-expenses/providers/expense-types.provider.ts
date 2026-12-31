import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetExpenseTypesByIdsQuery,
  IGetExpenseTypesByOwnerQuery,
  IGetExpenseTypesByOwnerResult,
  IInsertExpenseTypesParams,
  IInsertExpenseTypesQuery,
  ILockExpenseTypesOfOwnerQuery,
  IUpdateExpenseTypeParams,
  IUpdateExpenseTypeQuery,
} from '../types.js';

const getExpenseTypesByOwner = sql<IGetExpenseTypesByOwnerQuery>`
  SELECT *
  FROM accounter_schema.employee_expense_types
  WHERE owner_id = $ownerId!
  ORDER BY position, name;`;

const getExpenseTypesByIds = sql<IGetExpenseTypesByIdsQuery>`
  SELECT *
  FROM accounter_schema.employee_expense_types
  WHERE id IN $$ids;`;

const insertExpenseTypes = sql<IInsertExpenseTypesQuery>`
  INSERT INTO accounter_schema.employee_expense_types (
    owner_id, name, scope, trip_category, tax_category_id, needs_receipt, is_active, position
  )
  VALUES $$types(
    ownerId!, name!, scope!, tripCategory, taxCategoryId, needsReceipt!, isActive!, position!
  )
  RETURNING *;`;

const updateExpenseType = sql<IUpdateExpenseTypeQuery>`
  UPDATE accounter_schema.employee_expense_types
  SET name = $name!,
    scope = $scope!,
    trip_category = $tripCategory,
    tax_category_id = $taxCategoryId,
    needs_receipt = $needsReceipt!,
    is_active = $isActive!,
    position = $position!
  WHERE id = $id!
    AND owner_id = $ownerId!
  RETURNING *;`;

// Two people who set up the list at once would otherwise both find it empty.
const lockExpenseTypesOfOwner = sql<ILockExpenseTypesOfOwnerQuery>`
  SELECT pg_advisory_xact_lock(
    hashtextextended(format('employee-expense-types:%s', $ownerId!::UUID), 0)
  ) AS locked;`;

export type ExpenseTypeRow = IGetExpenseTypesByOwnerResult;

/** The types of expense the employees of a business choose from. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ExpenseTypesProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** In the order they are offered, with those that are no longer offered. */
  public getTypes(ownerId: string, client?: PoolClient): Promise<ExpenseTypeRow[]> {
    return getExpenseTypesByOwner.run({ ownerId }, client ?? this.db);
  }

  public typeByIdLoader = new DataLoader(async (ids: readonly string[]) => {
    const rows = await getExpenseTypesByIds.run({ ids }, this.db);
    return findByKeys(ids, rows, row => row.id);
  });

  /** Holds back anyone else who is setting up the types of this business, until the scope ends. */
  public async lockSetup(ownerId: string, client: PoolClient): Promise<void> {
    await lockExpenseTypesOfOwner.run({ ownerId }, client);
  }

  public async insertTypes(
    types: IInsertExpenseTypesParams['types'],
    client?: PoolClient,
  ): Promise<ExpenseTypeRow[]> {
    return insertExpenseTypes.run({ types }, client ?? this.db);
  }

  public async updateType(
    params: IUpdateExpenseTypeParams,
    client?: PoolClient,
  ): Promise<ExpenseTypeRow | undefined> {
    const [row] = await updateExpenseType.run(params, client ?? this.db);
    if (row) {
      this.typeByIdLoader.clear(row.id);
    }
    return row;
  }

  public clearCache() {
    this.typeByIdLoader.clearAll();
  }
}
