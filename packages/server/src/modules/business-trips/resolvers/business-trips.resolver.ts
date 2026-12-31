import { GraphQLError } from 'graphql';
import type { BusinessTripKind } from '../../../__generated__/types.js';
import { CountryCode } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { XLSX_MIME_TYPE, xlsxFileName } from '../../reports/helpers/report-xlsx.helper.js';
import { getTransactionMatchedAmount } from '../helpers/business-trips-expenses.helper.js';
import { buildTravellerReportXlsx } from '../helpers/traveller-report-xlsx.helper.js';
import { buildTravellerReport } from '../helpers/traveller-report.helper.js';
import { BusinessTripAttendeesProvider } from '../providers/business-trips-attendees.provider.js';
import { BusinessTripAccommodationsExpensesProvider } from '../providers/business-trips-expenses-accommodations.provider.js';
import { BusinessTripCarRentalExpensesProvider } from '../providers/business-trips-expenses-car-rental.provider.js';
import { BusinessTripFlightsExpensesProvider } from '../providers/business-trips-expenses-flights.provider.js';
import { BusinessTripOtherExpensesProvider } from '../providers/business-trips-expenses-other.provider.js';
import { BusinessTripTravelAndSubsistenceExpensesProvider } from '../providers/business-trips-expenses-travel-and-subsistence.provider.js';
import { BusinessTripExpensesProvider } from '../providers/business-trips-expenses.provider.js';
import { BusinessTripsProvider } from '../providers/business-trips.provider.js';
import type { BusinessTripsModule } from '../types.js';
import { businessTripSummary } from './business-trip-summary.resolver.js';

export const businessTripsResolvers: BusinessTripsModule.Resolvers = {
  Query: {
    allBusinessTrips: async (_, __, { injector }) => {
      try {
        return injector.get(BusinessTripsProvider).getAllBusinessTrips();
      } catch (e) {
        console.error('Error fetching business trips', e);
        throw new GraphQLError((e as Error)?.message ?? 'Error fetching business trips');
      }
    },
    businessTrip: async (_, { id }, { injector }) => {
      try {
        return injector
          .get(BusinessTripsProvider)
          .getBusinessTripsByIdLoader.load(id)
          .then(businessTrip => businessTrip ?? null);
      } catch (e) {
        console.error('Error fetching business trips', e);
        throw new GraphQLError((e as Error)?.message ?? 'Error fetching business trips');
      }
    },
    businessTripTravellerReportXlsx: async (_, { businessTripId, attendeeId }, { injector }) => {
      const report = await buildTravellerReport(injector, businessTripId, attendeeId);
      const file = await buildTravellerReportXlsx(report);
      return {
        id: `business-trip-report-${businessTripId}-${attendeeId}`,
        fileName: xlsxFileName('trip_report', report.tripNumber, report.traveller),
        mimeType: XLSX_MIME_TYPE,
        encodedContent: file.toString('base64'),
      };
    },
  },
  Mutation: {
    updateChargeBusinessTrip: async (_, { chargeId, businessTripId = null }, { injector }) => {
      try {
        const [updatedChargeId] = await injector
          .get(BusinessTripsProvider)
          .updateChargeBusinessTrip(chargeId, businessTripId);
        if (updatedChargeId) {
          return injector
            .get(ChargesProvider)
            .getChargeByIdLoader.load(updatedChargeId.charge_id)
            .then(charge => {
              if (charge) {
                return charge;
              }
              throw new Error(`Updated charge with id ${updatedChargeId} not found`);
            });
        }
        throw new Error('Error updating charge business trip');
      } catch (e) {
        console.error(`Error updating charge's business trip`, e);
        throw new GraphQLError((e as Error)?.message ?? `Error updating charge's business trip`);
      }
    },
    insertBusinessTrip: async (_, { fields }, { injector }) => {
      // fields validation
      if (!fields.name) {
        throw new GraphQLError(`Business trip name is required`);
      }

      try {
        return injector
          .get(BusinessTripsProvider)
          .insertBusinessTrip(fields)
          .then(result => result[0]?.id);
      } catch (e) {
        console.error(`Error inserting business trip`, e);
        throw new GraphQLError((e as Error)?.message ?? `Error inserting business trip`);
      }
    },
    updateBusinessTrip: async (_, { fields }, { injector }) => {
      const { id, name, destinationCode, destinationCity, tripPurpose, kind, stops } = fields;
      if (name != null && !name.trim()) {
        throw new GraphQLError('A business trip needs a name');
      }
      if (stops?.some(({ fromDate, toDate }) => toDate < fromDate)) {
        throw new GraphQLError('A stop of a business trip cannot end before it starts');
      }
      if (stops?.some(({ businessDays }) => businessDays != null && businessDays < 0)) {
        throw new GraphQLError('The business days of a stop cannot be negative');
      }
      const trips = injector.get(BusinessTripsProvider);
      try {
        return await injector.get(TenantAwareDBClient).transaction(async () => {
          const [updated] = await trips.updateBusinessTrip({
            businessTripId: id,
            name,
            destinationCode,
            destinationCity,
            tripPurpose,
            kind,
          });
          if (!updated) {
            throw new GraphQLError(`Business trip with id ${id} not found`);
          }
          if (stops) {
            await trips.setStops(
              id,
              stops.map(stop => ({
                countryCode: stop.countryCode,
                city: stop.city ?? null,
                fromDate: stop.fromDate,
                toDate: stop.toDate,
                businessDays: stop.businessDays ?? null,
              })),
            );
          }
          return updated.id;
        });
      } catch (e) {
        console.error(`Error updating business trip`, e);
        if (e instanceof GraphQLError) {
          throw e;
        }
        throw new GraphQLError(
          'Error updating the business trip. Check that no other trip has this name and that the destination is a known country code',
        );
      }
    },
  },
  BusinessTrip: {
    id: dbBusinessTrip => dbBusinessTrip.id,
    name: dbBusinessTrip => dbBusinessTrip.name,
    owner: async (dbBusinessTrip, _, { injector }) => {
      const owner = await injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(dbBusinessTrip.owner_id);
      if (!owner) {
        throw new GraphQLError(`Business with id ${dbBusinessTrip.owner_id} not found`);
      }
      return owner;
    },
    dates: async (dbBusinessTrip, _, { injector }) => {
      const attendees = await injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(dbBusinessTrip.id);

      if (!attendees?.length) {
        return null;
      }

      let fromDate: TimelessDateString | undefined;
      let toDate: TimelessDateString | undefined;

      attendees.map(attendee => {
        const { arrival, departure } = attendee;

        if (arrival && (!fromDate || arrival < fromDate)) {
          fromDate = arrival;
        }

        if (departure && (!toDate || departure > toDate)) {
          toDate = departure;
        }
      });

      if (!fromDate || !toDate) {
        return null;
      }

      return {
        start: fromDate,
        end: toDate,
      };
    },
    purpose: dbBusinessTrip => dbBusinessTrip.trip_purpose,
    destination: dbBusinessTrip => (dbBusinessTrip.destination as CountryCode) ?? null,
    destinationCity: dbBusinessTrip => dbBusinessTrip.destination_city,
    kind: dbBusinessTrip => dbBusinessTrip.kind as BusinessTripKind,
    stops: async (dbBusinessTrip, _, { injector }) =>
      injector.get(BusinessTripsProvider).getStopsByBusinessTripIdLoader.load(dbBusinessTrip.id),
    attendees: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripAttendeesProvider)
        .getBusinessTripsAttendeesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    flightExpenses: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripFlightsExpensesProvider)
        .getBusinessTripsFlightsExpensesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    accommodationExpenses: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripAccommodationsExpensesProvider)
        .getBusinessTripsAccommodationsExpensesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    travelAndSubsistenceExpenses: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripTravelAndSubsistenceExpensesProvider)
        .getBusinessTripsTravelAndSubsistenceExpensesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    otherExpenses: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripOtherExpensesProvider)
        .getBusinessTripsOtherExpensesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    carRentalExpenses: async (dbBusinessTrip, _, { injector }) => {
      return injector
        .get(BusinessTripCarRentalExpensesProvider)
        .getBusinessTripsCarRentalExpensesByBusinessTripIdLoader.load(dbBusinessTrip.id);
    },
    summary: async (dbBusinessTrip, _, { injector }) =>
      businessTripSummary(injector, dbBusinessTrip),
    uncategorizedTransactions: async (dbBusinessTrip, _, { injector }) => {
      const transactions = await injector
        .get(BusinessTripExpensesProvider)
        .getTransactionsByBusinessTripId(dbBusinessTrip.id);

      const transactionCategorizeInfo = await Promise.all(
        transactions.map(async transaction => {
          const matchInfo = await getTransactionMatchedAmount(injector, transaction).catch(_ => ({
            isFullyMatched: false,
            amount: 0,
            errors: ["Error matching transaction's amount"],
          }));
          return {
            transaction,
            matchInfo,
          };
        }),
      );

      const uncategorizedTransactions = transactionCategorizeInfo.filter(({ matchInfo }) => {
        return !matchInfo.isFullyMatched;
      });

      return uncategorizedTransactions.map(({ transaction, matchInfo }) => ({
        transaction: transaction.id,
        categorizedAmount: formatFinancialAmount(matchInfo.amount, transaction.currency),
        errors: matchInfo.errors ?? [],
      }));
    },
  },
  BusinessTripStop: {
    id: stop => stop.id,
    country: stop => stop.country_code as CountryCode,
    city: stop => stop.city,
    fromDate: stop => stop.from_date,
    toDate: stop => stop.to_date,
    businessDays: stop => stop.business_days,
  },
  BusinessTripCharge: {
    businessTrip: async (dbCharge, _, { injector }) => {
      try {
        return injector
          .get(BusinessTripsProvider)
          .getBusinessTripsByChargeIdLoader.load(dbCharge.id)
          .then(businessTrip => businessTrip ?? null);
      } catch (e) {
        console.error(`Error finding business trip for charge id ${dbCharge.id}:`, e);
        throw new GraphQLError(`Error finding business trip for charge id ${dbCharge.id}`);
      }
    },
  },
};
