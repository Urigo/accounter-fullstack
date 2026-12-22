import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteExpenseParams,
  IDeleteExpenseQuery,
  IGetExpensesByChargeIdsQuery,
  IGetExpensesByChargeIdsResult,
  IGetExpensesByChargeIdWithChargeLockQuery,
  IGetExpensesByFinancialEntityIdsQuery,
  IGetExpensesByIdsQuery,
  IInsertExpenseParams,
  IInsertExpenseQuery,
  IInsertExpensesParams,
  IInsertExpensesQuery,
  IReplaceMiscExpensesChargeIdParams,
  IReplaceMiscExpensesChargeIdQuery,
  IUpdateExpenseParams,
  IUpdateExpenseQuery,
} from '../types.js';

const getExpensesByChargeIds = sql<IGetExpensesByChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.misc_expenses
  WHERE charge_id IN $$chargeIds;`;

// the charge row is locked until the transaction ends, so writers checking its expenses before
// adding to them take turns
const getExpensesByChargeIdWithChargeLock = sql<IGetExpensesByChargeIdWithChargeLockQuery>`
  SELECT *
  FROM accounter_schema.misc_expenses
  WHERE charge_id = (
    SELECT id
    FROM accounter_schema.charges
    WHERE id = $chargeId!
    FOR UPDATE
  );`;

const getExpensesByIds = sql<IGetExpensesByIdsQuery>`
  SELECT *
  FROM accounter_schema.misc_expenses
  WHERE id IN $$ids;`;

const getExpensesByFinancialEntityIds = sql<IGetExpensesByFinancialEntityIdsQuery>`
SELECT *
FROM accounter_schema.misc_expenses
WHERE creditor_id IN $$financialEntityIds OR debtor_id IN $$financialEntityIds;`;

const updateExpense = sql<IUpdateExpenseQuery>`
  UPDATE accounter_schema.misc_expenses
  SET
  charge_id = COALESCE(
    $chargeId,
    charge_id
  ),
  creditor_id = COALESCE(
    $creditorId,
    creditor_id
  ),
  debtor_id = COALESCE(
    $debtorId,
    debtor_id
  ),
  amount = COALESCE(
    $amount,
    amount
  ),
  currency = COALESCE(
    $currency,
    currency
  ),
  description = COALESCE(
    $description,
    description
  ),
  invoice_date = COALESCE(
    $invoiceDate,
    invoice_date
  ),
  value_date = COALESCE(
    $valueDate,
    value_date
  )
  WHERE
    id = $miscExpenseId
  RETURNING *;`;

const replaceMiscExpensesChargeId = sql<IReplaceMiscExpensesChargeIdQuery>`
    UPDATE accounter_schema.misc_expenses
      SET
      charge_id = $assertChargeID
    WHERE
      charge_id = $replaceChargeID
    RETURNING *
  `;

const insertExpense = sql<IInsertExpenseQuery>`
  INSERT INTO accounter_schema.misc_expenses (charge_id, creditor_id, debtor_id, amount, currency, description, invoice_date, value_date, owner_id)
  VALUES ($chargeId, $creditorId, $debtorId, $amount, $currency, $description, $invoiceDate, $valueDate, $ownerId)
  RETURNING *;`;

const insertExpenses = sql<IInsertExpensesQuery>`
  INSERT INTO accounter_schema.misc_expenses (charge_id, creditor_id, debtor_id, amount, currency, description, invoice_date, value_date, owner_id)
  VALUES $$miscExpenses(chargeId, creditorId, debtorId, amount, currency, description, invoiceDate, valueDate, ownerId)
  RETURNING *;`;

const deleteExpense = sql<IDeleteExpenseQuery>`
  DELETE FROM accounter_schema.misc_expenses
  WHERE id = $id
  RETURNING id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class MiscExpensesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchExpensesByChargeIds(chargeIds: readonly string[]) {
    const expenses = await getExpensesByChargeIds.run({ chargeIds }, this.db);
    const expensesByChargeId = new Map<string, IGetExpensesByChargeIdsResult[]>();
    expenses.map(expense => {
      if (expensesByChargeId.has(expense.charge_id)) {
        expensesByChargeId.get(expense.charge_id)?.push(expense);
      } else {
        expensesByChargeId.set(expense.charge_id, [expense]);
      }
    });
    return chargeIds.map(id => expensesByChargeId.get(id) ?? []);
  }

  public getExpensesByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchExpensesByChargeIds(chargeIds),
  );

  /**
   * The misc expenses of a charge, read inside the caller's transaction with the charge row locked
   * until it ends: a check of the charge's expenses then holds until the caller's own insert
   * commits. Not cached.
   */
  public async getExpensesByChargeIdWithChargeLock(chargeId: string, client: PoolClient) {
    return getExpensesByChargeIdWithChargeLock.run({ chargeId }, client);
  }

  private async batchExpensesByFinancialEntityIds(financialEntityIds: readonly string[]) {
    const expenses = await getExpensesByFinancialEntityIds.run({ financialEntityIds }, this.db);
    const expensesByFinancialEntityId = new Map<string, IGetExpensesByChargeIdsResult[]>();
    expenses.map(expense => {
      if (expensesByFinancialEntityId.has(expense.creditor_id)) {
        expensesByFinancialEntityId.get(expense.creditor_id)?.push(expense);
      } else {
        expensesByFinancialEntityId.set(expense.creditor_id, [expense]);
      }
      if (expensesByFinancialEntityId.has(expense.debtor_id)) {
        expensesByFinancialEntityId.get(expense.debtor_id)?.push(expense);
      } else {
        expensesByFinancialEntityId.set(expense.debtor_id, [expense]);
      }
    });
    return financialEntityIds.map(id => expensesByFinancialEntityId.get(id) ?? []);
  }

  public getExpensesByFinancialEntityIdLoader = new DataLoader(
    (financialEntityIds: readonly string[]) =>
      this.batchExpensesByFinancialEntityIds(financialEntityIds),
  );

  private async batchExpensesByIds(ids: readonly string[]) {
    const expenses = await getExpensesByIds.run({ ids }, this.db);
    return findByKeys(ids, expenses, expense => expense.id);
  }

  public getExpensesByIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchExpensesByIds(ids),
  );

  public async updateExpense(params: IUpdateExpenseParams) {
    // Remember the pre-write keys so the old charge/entity loaders are cleared after the move.
    const previous = params.miscExpenseId
      ? await this.getExpensesByIdLoader.load(params.miscExpenseId).catch(() => undefined)
      : undefined;
    const result = await updateExpense.run(params, this.db);
    if (previous) this.clearExpenseCacheKeys(previous);
    if (result[0]) {
      this.clearExpenseCacheKeys(result[0]);
    } else if (params.miscExpenseId) {
      this.getExpensesByIdLoader.clear(params.miscExpenseId);
    }
    return result;
  }

  public async replaceMiscExpensesChargeId(
    params: IReplaceMiscExpensesChargeIdParams,
    client?: PoolClient,
  ) {
    const result = await replaceMiscExpensesChargeId.run(params, client ?? this.db);
    if (params.assertChargeID) {
      this.invalidateByChargeId(params.assertChargeID);
    }
    if (params.replaceChargeID) {
      this.invalidateByChargeId(params.replaceChargeID);
    }
    return result;
  }

  public async insertExpense(params: IInsertExpenseParams) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertExpense.run(reassureOwnerIdExists(params, ownerId), this.db);
    if (params.chargeId) this.invalidateByChargeId(params.chargeId);
    if (result[0]) this.clearExpenseCacheKeys(result[0]);
    return result;
  }

  public async insertExpenses(params: IInsertExpensesParams, client?: PoolClient) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertExpenses.run(
      {
        miscExpenses: params.miscExpenses.map(expense => ({
          ...expense,
          ownerId: expense.ownerId || ownerId,
        })),
      },
      client ?? this.db,
    );
    const chargeIds = new Set(params.miscExpenses.map(({ chargeId }) => chargeId).filter(Boolean));
    for (const chargeId of chargeIds) {
      if (chargeId) this.invalidateByChargeId(chargeId);
    }
    for (const expense of result) {
      this.clearExpenseCacheKeys(expense);
    }
    return result;
  }

  public async deleteMiscExpense(params: IDeleteExpenseParams) {
    const previous = params.id
      ? await this.getExpensesByIdLoader.load(params.id).catch(() => undefined)
      : undefined;
    const result = await deleteExpense.run(params, this.db);
    if (previous) {
      this.clearExpenseCacheKeys(previous);
    } else if (params.id) {
      this.getExpensesByIdLoader.clear(params.id);
    }
    return result;
  }

  /** Clears every loader key a misc-expense row can be cached under. */
  private clearExpenseCacheKeys(expense: {
    id?: string | null;
    charge_id?: string | null;
    creditor_id?: string | null;
    debtor_id?: string | null;
  }) {
    if (expense.id) this.getExpensesByIdLoader.clear(expense.id);
    if (expense.charge_id) this.getExpensesByChargeIdLoader.clear(expense.charge_id);
    if (expense.creditor_id) {
      this.getExpensesByFinancialEntityIdLoader.clear(expense.creditor_id);
    }
    if (expense.debtor_id) this.getExpensesByFinancialEntityIdLoader.clear(expense.debtor_id);
  }

  public async invalidateByChargeId(chargeId: string) {
    this.getExpensesByChargeIdLoader.clear(chargeId);
  }

  public async invalidateByFinancialEntityId(financialEntityId: string) {
    this.getExpensesByFinancialEntityIdLoader.clear(financialEntityId);
  }

  public async invalidateById(id: string) {
    const expense = await this.getExpensesByIdLoader.load(id).catch(() => undefined);
    if (expense) {
      this.clearExpenseCacheKeys(expense);
    } else {
      this.getExpensesByIdLoader.clear(id);
    }
  }

  public clearCache() {
    this.getExpensesByIdLoader.clearAll();
    this.getExpensesByChargeIdLoader.clearAll();
    this.getExpensesByFinancialEntityIdLoader.clearAll();
  }
}
