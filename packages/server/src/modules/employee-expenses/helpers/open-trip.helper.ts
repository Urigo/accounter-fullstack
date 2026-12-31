import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { OpenMyBusinessTripInput } from '../../../__generated__/types.js';
import { CountryCode } from '../../../shared/enums.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { BusinessTripAttendeesProvider } from '../../business-trips/providers/business-trips-attendees.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import {
  ExpenseEmployeesProvider,
  type EmployeeTripRow,
  type ExpenseEmployeeRow,
} from '../providers/expense-employees.provider.js';
import { tripName } from './expense-rules.helper.js';

const COUNTRY_CODES: ReadonlySet<string> = new Set(Object.values(CountryCode));

function badInput(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });
}

/** Opens a trip with one traveller, named after them and the day they leave. */
export async function openTripFor(
  injector: Injector,
  ownerId: string,
  traveller: ExpenseEmployeeRow,
  input: OpenMyBusinessTripInput,
): Promise<EmployeeTripRow> {
  if (!COUNTRY_CODES.has(input.destinationCode)) {
    throw badInput('Choose the country of the trip');
  }
  if (!input.purpose.trim()) {
    throw badInput('Write what the trip is for');
  }
  if (input.toDate < input.fromDate) {
    throw badInput('A trip cannot end before it starts');
  }
  const people = injector.get(ExpenseEmployeesProvider);
  const name = {
    firstName: traveller.first_name,
    lastName: traveller.last_name,
    fullName: traveller.name,
    fromDate: input.fromDate,
  };
  return injector.get(TenantAwareDBClient).transaction(async client => {
    const base = tripName({ ...name, taken: new Set() });
    const taken = await people.getTripNamesStartingWith(ownerId, base, client);
    const [trip] = await injector.get(BusinessTripsProvider).insertBusinessTrip({
      name: tripName({ ...name, taken }),
      destinationCode: input.destinationCode,
      destinationCity: input.destinationCity?.trim() || null,
      tripPurpose: input.purpose.trim(),
      kind: 'BUSINESS',
    });
    if (!trip) {
      throw new Error('Failed to open a business trip');
    }
    await injector.get(BusinessTripAttendeesProvider).addBusinessTripAttendees({
      businessTripId: trip.id,
      businessId: traveller.id,
      arrival: input.fromDate,
      departure: input.toDate,
    });
    const opened = await people.getTrip(
      { ownerId, employeeId: traveller.id, tripId: trip.id },
      client,
    );
    if (!opened) {
      throw new Error('Failed to read the business trip that was opened');
    }
    return opened;
  });
}
