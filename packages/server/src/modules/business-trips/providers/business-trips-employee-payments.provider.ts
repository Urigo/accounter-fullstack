import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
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
  VALUES($businessTripExpenseId, $chargeId, $date, $valueDate, $amount, $currency, $employeeBusinessId, $ownerId)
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
    const [payment] = await getBusinessTripEmployeePaymentById.run(params, this.db);
    if (!payment) {
      throw new Error('Business trip employee payment not found');
    }
    const result = await updateBusinessTripEmployeePayment.run(params, this.db);
    this.clearPaymentChargeCaches(payment.charge_id, params.chargeId);
    for (const row of result) {
      if (row.charge_id) this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(row.charge_id);
    }
    return result;
  }

  public async replaceBusinessTripsEmployeePaymentsChargeId(
    params: IReplaceBusinessTripsEmployeePaymentsChargeIdParams,
    client?: PoolClient,
  ) {
    const result = await replaceBusinessTripsEmployeePaymentsChargeId.run(
      params,
      client ?? this.db,
    );
    this.clearPaymentChargeCaches(params.assertChargeID, params.replaceChargeID);
    return result;
  }

  public async insertBusinessTripEmployeePayment(params: IInsertBusinessTripEmployeePaymentParams) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertBusinessTripEmployeePayment.run(
      reassureOwnerIdExists(params, ownerId),
      this.db,
    );
    if (params.chargeId) {
      this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(params.chargeId);
    }
    for (const row of result) {
      if (row.charge_id) this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(row.charge_id);
    }
    return result;
  }

  public async deleteBusinessTripEmployeePayment(params: IDeleteBusinessTripEmployeePaymentParams) {
    const [payment] = await getBusinessTripEmployeePaymentById.run(params, this.db);
    if (!payment) {
      throw new Error('Business trip employee payment not found');
    }
    const result = await deleteBusinessTripEmployeePayment.run(params, this.db);
    this.clearPaymentChargeCaches(payment.charge_id);
    return result;
  }

  /** Clears the loader entries for the given (possibly absent) charge ids. */
  private clearPaymentChargeCaches(...chargeIds: Array<string | null | undefined>) {
    for (const chargeId of chargeIds) {
      if (chargeId) this.getBusinessTripEmployeePaymentsByChargeIdLoader.clear(chargeId);
    }
  }

  public clearCache() {
    this.getBusinessTripEmployeePaymentsByChargeIdLoader.clearAll();
  }
}
