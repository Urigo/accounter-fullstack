import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteBusinessTripEmployeePaymentParams,
  IDeleteBusinessTripEmployeePaymentQuery,
  IGetBusinessTripEmployeePaymentByIdQuery,
  IGetBusinessTripEmployeePaymentsByChargeIdsQuery,
  IInsertBusinessTripEmployeePaymentParams,
  IInsertBusinessTripEmployeePaymentQuery,
  IReplaceBusinessTripsEmployeePaymentsChargeIdParams,
  IReplaceBusinessTripsEmployeePaymentsChargeIdQuery,
  IUpdateBusinessTripEmployeePaymentParams,
  IUpdateBusinessTripEmployeePaymentQuery,
} from '../types.js';

const getBusinessTripEmployeePaymentsByChargeIds = sql<IGetBusinessTripEmployeePaymentsByChargeIdsQuery>`
  SELECT btep.*, btt.business_trip_id, btt.category
  FROM accounter_schema.business_trips_employee_payments btep
  LEFT JOIN accounter_schema.business_trips_transactions btt
    ON btt.id = btep.id
  WHERE btep.charge_id IN $$chargeIds;`;

const getBusinessTripEmployeePaymentById = sql<IGetBusinessTripEmployeePaymentByIdQuery>`
  SELECT *
  FROM accounter_schema.business_trips_employee_payments
  WHERE id = $businessTripExpenseId;`;

const updateBusinessTripEmployeePayment = sql<IUpdateBusinessTripEmployeePaymentQuery>`
  UPDATE accounter_schema.business_trips_employee_payments
  SET
  charge_id = COALESCE(
    $chargeId,
    charge_id
  ),
  date = COALESCE(
    $date,
    date
  ),
  value_date = COALESCE(
    $valueDate,
    value_date
  ),
  amount = COALESCE(
    $amount,
    amount
  ),
  currency = COALESCE(
    $currency,
    currency
  ),
  employee_business_id = COALESCE(
    $employeeBusinessId,
    employee_business_id
  )
  WHERE
    id = $businessTripExpenseId
  RETURNING *;
`;

const insertBusinessTripEmployeePayment = sql<IInsertBusinessTripEmployeePaymentQuery>`
  INSERT INTO accounter_schema.business_trips_employee_payments (id, charge_id, date, value_date, amount, currency, employee_business_id, owner_id)
  VALUES($businessTripExpenseId!, $chargeId!, $date!, $valueDate, $amount!, $currency!, $employeeBusinessId!, $ownerId!)
  RETURNING *;`;

const deleteBusinessTripEmployeePayment = sql<IDeleteBusinessTripEmployeePaymentQuery>`
  DELETE FROM accounter_schema.business_trips_employee_payments
  WHERE id = $businessTripExpenseId
  RETURNING id;
`;

const replaceBusinessTripsEmployeePaymentsChargeId = sql<IReplaceBusinessTripsEmployeePaymentsChargeIdQuery>`
  UPDATE accounter_schema.business_trips_employee_payments
  SET charge_id = $assertChargeID
  WHERE charge_id = $replaceChargeID
  RETURNING *;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripEmployeePaymentsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchBusinessTripEmployeePaymentsByChargeIds(chargeIds: readonly string[]) {
    const businessTrips = await getBusinessTripEmployeePaymentsByChargeIds.run(
      {
        chargeIds,
      },
      this.db,
    );
    return filterByKeys(chargeIds, businessTrips, record => record.charge_id);
  }

  public getBusinessTripEmployeePaymentsByChargeIdLoader = new DataLoader(
    (ids: readonly string[]) => this.batchBusinessTripEmployeePaymentsByChargeIds(ids),
  );

  public async updateBusinessTripEmployeePayment(params: IUpdateBusinessTripEmployeePaymentParams) {
    // clear cache for old chargeId
    const [payment] = await getBusinessTripEmployeePaymentById.run(params, this.db);
    if (!payment) {
      throw new Error('Business trip employee payment not found');
    }
    this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(payment.charge_id);
    // clear cache for new chargeId
    if (params.chargeId) {
      this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(params.chargeId);
    }

    return updateBusinessTripEmployeePayment.run(params, this.db);
  }

  public async replaceBusinessTripsEmployeePaymentsChargeId(
    params: IReplaceBusinessTripsEmployeePaymentsChargeIdParams,
    client?: PoolClient,
  ) {
    if (params.assertChargeID) {
      this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(params.assertChargeID);
    }
    if (params.replaceChargeID) {
      this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(params.replaceChargeID);
    }
    return replaceBusinessTripsEmployeePaymentsChargeId.run(params, client ?? this.db);
  }

  public async insertBusinessTripEmployeePayment(
    params: OptionalOwnerId<IInsertBusinessTripEmployeePaymentParams>,
  ) {
    if (params.chargeId) {
      this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(params.chargeId);
    }
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return insertBusinessTripEmployeePayment.run(reassureOwnerIdExists(params, ownerId), this.db);
  }

  /** Whether an employee paid the expense out of pocket. */
  public async hasEmployeePayment(businessTripExpenseId: string) {
    const [payment] = await getBusinessTripEmployeePaymentById.run(
      { businessTripExpenseId },
      this.db,
    );
    return !!payment;
  }

  /** Deletes the employee payment of an expense. One that bank or card transactions paid has none. */
  public async deleteBusinessTripEmployeePayment(params: IDeleteBusinessTripEmployeePaymentParams) {
    // clear cache for old chargeId
    const [payment] = await getBusinessTripEmployeePaymentById.run(params, this.db);
    if (!payment) {
      return [];
    }
    this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(payment.charge_id);
    return deleteBusinessTripEmployeePayment.run(params, this.db);
  }

  public clearCache() {
    this.getBusinessTripEmployeePaymentsByChargeIdLoader.clearAll();
  }
}
