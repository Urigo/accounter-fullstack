import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { BusinessTripAttendeeStayInput } from '../../../__generated__/types.js';
import type { CountryCode } from '../../../shared/enums.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { TransactionsProvider } from '../../transactions/providers/transactions.provider.js';
import {
  assertNotFromEmployeeExpense,
  coreExpenseUpdate,
  createTravelAndSubsistenceExpense,
  deleteTripExpense,
  generateChargeForEmployeePayment,
  lockTripExpense,
  requireEmployeePaymentFields,
  requireOwnTripExpense,
  updateExistingTripExpense,
} from '../helpers/business-trips-expenses.helper.js';
import { moveTripExpense } from '../helpers/trip-expense-category.helper.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripEmployeePaymentsProvider } from '../providers/business-trips-employee-payments.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../providers/business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../providers/business-trips-expenses-other.provider.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../providers/business-trips-expenses-transactions-match.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import type { business_trip_transaction_type, BusinessTripsModule } from '../types.js';
import { commonBusinessTripExpenseFields } from './common.js';
import { creditShareholdersBusinessTripTravelAndSubsistence } from './credit-shareholders-business-trip-travel-and-subsistence.resolver.js';

/** Changes an expense of a trip and the details of its category, both or neither. */
async function updateTripExpense(
  injector: Injector,
  fields: Parameters<typeof coreExpenseUpdate>[1],
  category: business_trip_transaction_type,
  updateDetails: (() => Promise<unknown>) | null,
): Promise<void> {
  await injector.get(TenantAwareDBClient).transaction(async () => {
    await coreExpenseUpdate(injector, fields, category);
    await updateDetails?.();
  });
}

export const businessTripExpensesResolvers: BusinessTripsModule.Resolvers = {
  Mutation: {
    categorizeBusinessTripExpense: async (
      _,
      { fields: { businessTripId, transactionId, category, amount } },
      { injector },
    ) => {
      try {
        if (!category) {
          throw new GraphQLError(`Category is required`);
        }

        const [businessTripExpense] = await injector
          .get(BusinessTripExpensesProvider)
          .insertBusinessTripExpense({
            businessTripId,
            category,
          });
        const id = businessTripExpense.id;

        if (!amount) {
          const transaction = await injector
            .get(TransactionsProvider)
            .transactionByIdLoader.load(transactionId);
          if (transaction?.amount) {
            amount = Number(transaction.amount);
          }
        }

        await updateExistingTripExpense(injector, id, transactionId, category, amount);

        return id;
      } catch (e) {
        console.error(`Error updating business trip expense's category`, e);
        throw new GraphQLError("Error updating charge's business trip");
      }
    },
    categorizeIntoExistingBusinessTripExpense: async (
      _,
      { fields: { businessTripExpenseId, transactionId, amount } },
      { injector },
    ) => {
      try {
        if (!transactionId) {
          throw new GraphQLError(`Transaction ID is required`);
        }

        const businessTripExpense = await injector
          .get(BusinessTripExpensesProvider)
          .getBusinessTripsExpensesByIdLoader.load(businessTripExpenseId);

        if (!businessTripExpense) {
          throw new GraphQLError(
            `Business trip expense with id ${businessTripExpenseId} not found`,
          );
        }

        await assertNotFromEmployeeExpense(injector, businessTripExpenseId);

        // The match row needs an amount. Without one, match the whole transaction, as
        // categorizeBusinessTripExpense does.
        if (amount == null) {
          // The loader rejects for an unknown id
          const transaction = await injector
            .get(TransactionsProvider)
            .transactionByIdLoader.load(transactionId)
            .catch(() => null);
          if (!transaction || transaction instanceof Error) {
            throw new GraphQLError(`Transaction with id ${transactionId} not found`);
          }
          amount = Number(transaction.amount);
        }

        await injector
          .get(BusinessTripExpensesTransactionsMatchProvider)
          .insertBusinessTripExpenseMatch({
            businessTripExpenseId,
            transactionId,
            amount,
          });

        return businessTripExpense.id!;
      } catch (e) {
        console.error(`Error matching a transaction to a business trip expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error matching the transaction to the business trip expense');
      }
    },
    updateBusinessTripFlightsExpense: async (_, { fields }, { injector }) => {
      try {
        const { id, path, flightClass, attendeeIds, businessClassPriceUsd } = fields;
        const hasFlightFieldsToUpdate =
          path || flightClass || attendeeIds?.length || businessClassPriceUsd;
        await updateTripExpense(
          injector,
          fields,
          'FLIGHT',
          hasFlightFieldsToUpdate
            ? () =>
                injector.get(BusinessTripFlightsExpensesProvider).updateBusinessTripFlightsExpense({
                  businessTripExpenseId: id,
                  path: path ? [...path] : undefined,
                  class: flightClass,
                  attendeeIds: fields.attendeeIds as string[] | undefined,
                  businessClassPriceUsd,
                })
            : null,
        );

        return id;
      } catch (e) {
        console.error(`Error updating business trip flight expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error updating business trip flight expense');
      }
    },
    updateBusinessTripAccommodationsExpense: async (_, { fields }, { injector }) => {
      try {
        const { id, country, nightsCount, attendeesStay } = fields;
        const hasAccommodationFieldsToUpdate = country || nightsCount || attendeesStay;
        await updateTripExpense(
          injector,
          fields,
          'ACCOMMODATION',
          hasAccommodationFieldsToUpdate
            ? () =>
                injector
                  .get(BusinessTripAccommodationsExpensesProvider)
                  .updateBusinessTripAccommodationsExpense({
                    businessTripExpenseId: id,
                    country,
                    nightsCount,
                    attendeesStay: fields.attendeesStay as
                      BusinessTripAttendeeStayInput[] | undefined,
                  })
            : null,
        );

        return id;
      } catch (e) {
        console.error(`Error updating business trip accommodations expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error updating business trip accommodations expense');
      }
    },
    updateBusinessTripOtherExpense: async (_, { fields }, { injector }) => {
      try {
        const { id, description, deductibleExpense, educationChildMonths } = fields;
        const setEducationChildMonths = educationChildMonths !== undefined;
        const hasOtherFieldsToUpdate =
          description || deductibleExpense != null || setEducationChildMonths;
        await updateTripExpense(
          injector,
          fields,
          'OTHER',
          hasOtherFieldsToUpdate
            ? () =>
                injector.get(BusinessTripOtherExpensesProvider).updateBusinessTripOtherExpense({
                  businessTripExpenseId: id,
                  description,
                  deductibleExpense,
                  setEducationChildMonths,
                  educationChildMonths,
                })
            : null,
        );

        return id;
      } catch (e) {
        console.error(`Error updating business trip other expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error updating business trip other expense');
      }
    },
    updateBusinessTripTravelAndSubsistenceExpense: async (_, { fields }, { injector }) => {
      try {
        const { id, expenseType } = fields;
        await updateTripExpense(
          injector,
          fields,
          'TRAVEL_AND_SUBSISTENCE',
          expenseType
            ? () =>
                injector
                  .get(BusinessTripTravelAndSubsistenceExpensesProvider)
                  .updateBusinessTripTravelAndSubsistenceExpense({
                    businessTripExpenseId: id,
                    expenseType,
                  })
            : null,
        );

        return id;
      } catch (e) {
        console.error(`Error updating business trip travel&subsistence expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error updating business trip travel&subsistence expense');
      }
    },
    updateBusinessTripCarRentalExpense: async (_, { fields }, { injector }) => {
      try {
        const { id, days, isFuelExpense } = fields;
        const hasCarRentalFieldsToUpdate = isFuelExpense != null || days != null;
        await updateTripExpense(
          injector,
          fields,
          'CAR_RENTAL',
          hasCarRentalFieldsToUpdate
            ? () =>
                injector
                  .get(BusinessTripCarRentalExpensesProvider)
                  .updateBusinessTripCarRentalExpense({
                    businessTripExpenseId: id,
                    days,
                    isFuelExpense,
                  })
            : null,
        );

        return id;
      } catch (e) {
        console.error(`Error updating business trip car rental expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error updating business trip car rental expense');
      }
    },
    moveBusinessTripExpense: async (_, { businessTripExpenseId, category }, { injector }) => {
      await injector.get(TenantAwareDBClient).transaction(async client => {
        await lockTripExpense(injector, businessTripExpenseId, client);
        await moveTripExpense(injector, businessTripExpenseId, category, client);
      });
      return businessTripExpenseId;
    },
    deleteBusinessTripExpense: async (_, { businessTripExpenseId }, { injector }) => {
      try {
        return await injector.get(TenantAwareDBClient).transaction(async client => {
          await lockTripExpense(injector, businessTripExpenseId, client);
          await requireOwnTripExpense(injector, businessTripExpenseId);
          await deleteTripExpense(injector, businessTripExpenseId);
          return true;
        });
      } catch (e) {
        console.error(`Error deleting business trip expense`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error deleting business trip expense');
      }
    },
    uncategorizePartialBusinessTripExpense: async (
      _,
      { transactionId, businessTripExpenseId },
      { injector },
    ) => {
      try {
        return await injector.get(TenantAwareDBClient).transaction(async client => {
          await lockTripExpense(injector, businessTripExpenseId, client);
          const matchProvider = injector.get(BusinessTripExpensesTransactionsMatchProvider);
          const removed = await matchProvider.deleteSpecificBusinessTripExpenseMatch({
            businessTripExpenseId,
            transactionId,
          });
          if (removed.length === 0) {
            throw new GraphQLError(
              `Transaction with id ${transactionId} is not matched to business trip expense with id ${businessTripExpenseId}`,
            );
          }
          // An expense that nothing pays for any more would stay on the trip with no amount
          const left =
            await matchProvider.getBusinessTripsExpenseMatchesByExpenseIdLoader.load(
              businessTripExpenseId,
            );
          const isPaidByEmployee = await injector
            .get(BusinessTripEmployeePaymentsProvider)
            .hasEmployeePayment(businessTripExpenseId);
          if (left.length === 0 && !isPaidByEmployee) {
            await deleteTripExpense(injector, businessTripExpenseId);
          }
          return true;
        });
      } catch (e) {
        console.error(`Error deleting business trip expense part`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError('Error deleting business trip expense part');
      }
    },
    addBusinessTripFlightsExpense: async (_, { fields }, { injector }) => {
      const payment = requireEmployeePaymentFields(fields);
      try {
        const coreExpensePromise = injector
          .get(BusinessTripExpensesProvider)
          .insertBusinessTripExpense({
            businessTripId: fields.businessTripId,
            category: 'FLIGHT',
          })
          .then(res => res[0]);

        const chargeGenerationPromise = generateChargeForEmployeePayment(
          injector,
          fields.businessTripId,
        );

        const [coreExpense, chargeId] = await Promise.all([
          coreExpensePromise,
          chargeGenerationPromise,
        ]);

        await Promise.all([
          injector.get(BusinessTripFlightsExpensesProvider).insertBusinessTripFlightsExpense({
            id: coreExpense.id,
            path: fields.path ? [...fields.path] : undefined,
            class: fields.flightClass,
            attendeeIds: fields.attendeeIds as string[] | undefined,
            businessClassPriceUsd: fields.businessClassPriceUsd,
          }),
          injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
            businessTripExpenseId: coreExpense.id,
            chargeId,
            ...payment,
          }),
        ]);

        return coreExpense.id;
      } catch (e) {
        console.error(`Error adding new business trip flight expense`, e);
        throw new GraphQLError('Error adding new business trip flight expense');
      }
    },
    addBusinessTripAccommodationsExpense: async (_, { fields }, { injector }) => {
      const payment = requireEmployeePaymentFields(fields);
      try {
        const coreExpensePromise = injector
          .get(BusinessTripExpensesProvider)
          .insertBusinessTripExpense({
            businessTripId: fields.businessTripId,
            category: 'ACCOMMODATION',
          })
          .then(res => res[0]);

        const chargeGenerationPromise = generateChargeForEmployeePayment(
          injector,
          fields.businessTripId,
        );

        const [coreExpense, chargeId] = await Promise.all([
          coreExpensePromise,
          chargeGenerationPromise,
        ]);

        await Promise.all([
          injector
            .get(BusinessTripAccommodationsExpensesProvider)
            .insertBusinessTripAccommodationsExpense({
              id: coreExpense.id,
              country: fields.country,
              nightsCount: fields.nightsCount,
              attendeesStay: fields.attendeesStay as BusinessTripAttendeeStayInput[] | undefined,
            }),
          injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
            businessTripExpenseId: coreExpense.id,
            chargeId,
            ...payment,
          }),
        ]);

        return coreExpense.id;
      } catch (e) {
        console.error(`Error adding new business trip accommodation expense`, e);
        throw new GraphQLError('Error adding new business trip accommodation expense');
      }
    },
    addBusinessTripOtherExpense: async (_, { fields }, { injector }) => {
      const payment = requireEmployeePaymentFields(fields);
      try {
        const coreExpensePromise = injector
          .get(BusinessTripExpensesProvider)
          .insertBusinessTripExpense({
            businessTripId: fields.businessTripId,
            category: 'OTHER',
          })
          .then(res => res[0]);

        const chargeGenerationPromise = generateChargeForEmployeePayment(
          injector,
          fields.businessTripId,
        );

        const [coreExpense, chargeId] = await Promise.all([
          coreExpensePromise,
          chargeGenerationPromise,
        ]);

        await Promise.all([
          injector.get(BusinessTripOtherExpensesProvider).insertBusinessTripOtherExpense({
            id: coreExpense.id,
            description: fields.description,
            deductibleExpense: fields.deductibleExpense,
            educationChildMonths: fields.educationChildMonths,
          }),
          injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
            businessTripExpenseId: coreExpense.id,
            chargeId,
            ...payment,
          }),
        ]);

        return coreExpense.id;
      } catch (e) {
        console.error(`Error adding new business trip other expense`, e);
        throw new GraphQLError('Error adding new business trip other expense');
      }
    },
    addBusinessTripTravelAndSubsistenceExpense: async (_, { fields }, context) => {
      const adminContext = await context.injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      if (adminContext.ledgerLock) {
        if (fields.date && fields.date <= adminContext.ledgerLock) {
          throw new GraphQLError('Cannot add expense before ledger lock date');
        }
        if (fields.valueDate && fields.valueDate <= adminContext.ledgerLock) {
          throw new GraphQLError('Cannot add expense before ledger lock date');
        }
      }

      return createTravelAndSubsistenceExpense(context, fields);
    },
    addBusinessTripCarRentalExpense: async (_, { fields }, { injector }) => {
      const payment = requireEmployeePaymentFields(fields);
      try {
        const coreExpensePromise = injector
          .get(BusinessTripExpensesProvider)
          .insertBusinessTripExpense({
            businessTripId: fields.businessTripId,
            category: 'CAR_RENTAL',
          })
          .then(res => res[0]);

        const chargeGenerationPromise = generateChargeForEmployeePayment(
          injector,
          fields.businessTripId,
        );

        const [coreExpense, chargeId] = await Promise.all([
          coreExpensePromise,
          chargeGenerationPromise,
        ]);

        await Promise.all([
          injector.get(BusinessTripCarRentalExpensesProvider).insertBusinessTripCarRentalExpense({
            id: coreExpense.id,
            days: fields.days ?? 0,
            isFuelExpense: fields.isFuelExpense ?? false,
          }),
          injector.get(BusinessTripEmployeePaymentsProvider).insertBusinessTripEmployeePayment({
            businessTripExpenseId: coreExpense.id,
            chargeId,
            ...payment,
          }),
        ]);

        return coreExpense.id;
      } catch (e) {
        console.error(`Error adding new business trip car rental expense`, e);
        throw new GraphQLError('Error adding new business trip car rental expense');
      }
    },
    creditShareholdersBusinessTripTravelAndSubsistence,
  },
  BusinessTripAccommodationExpense: {
    __isTypeOf: DbExpense => DbExpense.category === 'ACCOMMODATION',
    ...commonBusinessTripExpenseFields,
    country: dbExpense => dbExpense.country as CountryCode | null,
    nightsCount: dbExpense => dbExpense.nights_count,
    attendeesStay: async (dbExpense, _, { injector }) => {
      if (dbExpense.attendees_stay.length === 0 || !dbExpense.business_trip_id) {
        return [];
      }
      const attendeesStay = dbExpense.attendees_stay.filter(
        Boolean,
      ) as BusinessTripAttendeeStayInput[];
      const attendeesStayIds = attendeesStay.map(({ attendeeId }) => attendeeId);
      const attendees = await injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(dbExpense.business_trip_id);
      return attendees
        .filter(attendee => attendeesStayIds.includes(attendee.id))
        .map(attendee => ({
          id: attendee.id,
          attendee,
          nightsCount:
            attendeesStay.find(({ attendeeId }) => attendeeId === attendee.id)?.nightsCount ?? 0,
        }));
    },
  },
  BusinessTripFlightExpense: {
    __isTypeOf: DbExpense => DbExpense.category === 'FLIGHT',
    ...commonBusinessTripExpenseFields,
    path: dbExpense => dbExpense.path,
    class: dbExpense => dbExpense.class,
    businessClassPriceUsd: dbExpense =>
      dbExpense.business_class_price_usd === null
        ? null
        : Number(dbExpense.business_class_price_usd),
    attendees: async (dbExpense, _, { injector }) => {
      if (dbExpense.attendees.length === 0 || !dbExpense.business_trip_id) {
        return [];
      }
      const attendees = await injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(dbExpense.business_trip_id);
      return attendees.filter(attendee => dbExpense.attendees.includes(attendee.id));
    },
  },
  BusinessTripTravelAndSubsistenceExpense: {
    __isTypeOf: DbExpense => DbExpense.category === 'TRAVEL_AND_SUBSISTENCE',
    ...commonBusinessTripExpenseFields,
    expenseType: dbExpense => dbExpense.expense_type,
  },
  BusinessTripCarRentalExpense: {
    __isTypeOf: DbExpense => DbExpense.category === 'CAR_RENTAL',
    ...commonBusinessTripExpenseFields,
    days: dbExpense => dbExpense.days,
    isFuelExpense: dbExpense => dbExpense.is_fuel_expense,
  },
  BusinessTripOtherExpense: {
    __isTypeOf: DbExpense => DbExpense.category === 'OTHER',
    ...commonBusinessTripExpenseFields,
    description: dbExpense => dbExpense.description,
    deductibleExpense: dbExpense => dbExpense.deductible_expense,
    educationChildMonths: dbExpense => dbExpense.education_child_months,
  },
};
