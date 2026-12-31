import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { DividendsProvider } from '../../dividends/providers/dividends.provider.js';
import { EmployeeExpensesProvider } from '../../employee-expenses/providers/employee-expenses.provider.js';
import { BalanceCancellationProvider } from '../../ledger/providers/balance-cancellation.provider.js';
import { UnbalancedBusinessesProvider } from '../../ledger/providers/unbalanced-businesses.provider.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { FundsProvider } from '../../salaries/providers/funds.provider.js';
import type { IDeleteBusinessQuery } from '../types.js';
import { BusinessesProvider } from './businesses.provider.js';
import { ClientsProvider } from './clients.provider.js';
import { TaxCategoriesProvider } from './tax-categories.provider.js';

const deleteBusiness = sql<IDeleteBusinessQuery>`
  DELETE FROM accounter_schema.businesses
  WHERE id = $businessId
  RETURNING id;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessesOperationProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private businessesProvider: BusinessesProvider,
    private taxCategoryProvider: TaxCategoriesProvider,
    private clientsProvider: ClientsProvider,
    private employeesProvider: EmployeesProvider,
    private fundsProvider: FundsProvider,
    private dividendsProvider: DividendsProvider,
    private businessTripAttendeesProvider: BusinessTripAttendeesProvider,
    private balanceCancellationProvider: BalanceCancellationProvider,
    private unbalancedBusinessesProvider: UnbalancedBusinessesProvider,
    private employeeExpensesProvider: EmployeeExpensesProvider,
  ) {}

  public async deleteBusinessById(businessId: string) {
    this.businessesProvider.invalidateBusinessById(businessId);

    // remove employee
    const employeePromise = this.employeesProvider.getEmployeesByIdLoader
      .load(businessId)
      .then(employee => {
        if (employee) throw new Error('Cannot delete business as it represent an employee');
      });

    // remove pension funds
    const fundPromise = this.fundsProvider.getAllFunds().then(funds => {
      const fund = funds.find(f => f.id === businessId);
      if (fund) throw new Error('Cannot delete business as it represent a pension/training fund');
    });

    // remove business trips attendees
    const tripsPromise = this.businessTripAttendeesProvider
      .getBusinessTripsByAttendeeId(businessId)
      .then(trips => {
        if (trips.length)
          throw new Error('Cannot delete business as it represent business trip attendee');
      });

    // remove from dividends
    const dividendsPromise = this.dividendsProvider.getDividendsByBusinessIdLoader
      .load(businessId)
      .then(dividends => {
        if (dividends.length)
          throw new Error('Cannot delete business as it represent dividends receiver');
      });

    // some validations before deleting the business
    const [{ ownerId }] = await Promise.all([
      this.adminContextProvider.getVerifiedAdminContext(),
      employeePromise,
      tripsPromise,
      fundPromise,
      dividendsPromise,
    ]);

    const expenses = await this.employeeExpensesProvider.getExpenses(ownerId, {
      employeeIds: [businessId],
    });
    if (expenses.length > 0) {
      throw new GraphQLError(
        'This business is a person with expenses in Employee expenses, so it cannot be deleted',
      );
    }

    // One transaction: a business that something else still refers to is refused at the end, and
    // then keeps all that is removed here.
    await this.db.transaction(async () => {
      // remove from charge unbalanced ledger businesses
      await this.unbalancedBusinessesProvider.deleteChargeUnbalancedBusinessesByBusinessId(
        businessId,
      );

      // remove from charge balance cancellation
      await this.balanceCancellationProvider.deleteBalanceCancellationByBusinessId(businessId);

      // remove from business green invoice match
      await this.clientsProvider.deleteClient(businessId);

      // TODO: remove when corporate: corporate-tax-variables
      // TODO: remove when owner: financial entities, charges, business-tax-category, ledger

      // TODO: should remove transactions, documents?

      // remove business-tax-category matches
      await this.taxCategoryProvider.deleteBusinessTaxCategory({ businessId, ownerId });

      // delete businesses
      await deleteBusiness.run({ businessId }, this.db);
    });
  }
}
