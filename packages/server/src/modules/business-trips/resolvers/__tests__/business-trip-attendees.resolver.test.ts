import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { BusinessTripAttendeesProvider } from '../../providers/business-trips-attendees.provider.js';
import { businessTripAttendeesResolvers } from '../business-trip-attendees.resolver.js';

const ATTENDEE_ENTITY_ID = 'attendee-entity';
const BUSINESS_TRIP_ID = 'business-trip';
const ARRIVAL_DATE = '2026-01-01';
const DEPARTURE_DATE = '2026-01-05';

type MutationResolver<TResult> = (
  parent: unknown,
  args: { fields: Record<string, unknown> },
  context: { injector: Injector },
) => Promise<TResult>;

const insertAttendee = businessTripAttendeesResolvers.Mutation!
  .insertBusinessTripAttendee as unknown as MutationResolver<string>;
const updateAttendee = businessTripAttendeesResolvers.Mutation!
  .updateBusinessTripAttendee as unknown as MutationResolver<string>;
const deleteAttendee = businessTripAttendeesResolvers.Mutation!
  .deleteBusinessTripAttendee as unknown as MutationResolver<boolean>;

interface MakeInjectorOptions {
  insertResult?: Array<{ attendee_business_id: string }>;
  updateResult?: Array<{ attendee_business_id: string }>;
  deleteResult?: Array<{ attendee_business_id: string }>;
}

const SUCCESS = [{ attendee_business_id: ATTENDEE_ENTITY_ID }];

function makeInjector(options: MakeInjectorOptions = {}) {
  const addBusinessTripAttendees = vi.fn(async () => options.insertResult ?? SUCCESS);
  const updateBusinessTripAttendee = vi.fn(async () => options.updateResult ?? SUCCESS);
  const removeBusinessTripAttendees = vi.fn(async () => options.deleteResult ?? SUCCESS);
  const injector = {
    get: (token: unknown) =>
      token === BusinessTripAttendeesProvider
        ? {
            addBusinessTripAttendees,
            updateBusinessTripAttendee,
            removeBusinessTripAttendees,
          }
        : undefined,
  } as unknown as Injector;
  return {
    injector,
    addBusinessTripAttendees,
    updateBusinessTripAttendee,
    removeBusinessTripAttendees,
  };
}

describe('business trip attendee mutations', () => {
  describe('insertBusinessTripAttendee', () => {
    it('returns the attendee business id and maps the input fields', async () => {
      const { injector, addBusinessTripAttendees } = makeInjector();

      await expect(
        insertAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
              arrivalDate: ARRIVAL_DATE,
              departureDate: DEPARTURE_DATE,
            },
          },
          { injector },
        ),
      ).resolves.toBe(ATTENDEE_ENTITY_ID);

      expect(addBusinessTripAttendees).toHaveBeenCalledWith({
        businessId: ATTENDEE_ENTITY_ID,
        businessTripId: BUSINESS_TRIP_ID,
        arrival: ARRIVAL_DATE,
        departure: DEPARTURE_DATE,
      });
    });

    it('throws a clear error when the attendee is already on the trip', async () => {
      const { injector } = makeInjector({ insertResult: [] });

      await expect(
        insertAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
            },
          },
          { injector },
        ),
      ).rejects.toThrow('Attendee is already part of this business trip');
    });
  });

  describe('updateBusinessTripAttendee', () => {
    it('returns the attendee business id and maps the input fields', async () => {
      const { injector, updateBusinessTripAttendee } = makeInjector();

      await expect(
        updateAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
              arrivalDate: ARRIVAL_DATE,
              departureDate: DEPARTURE_DATE,
            },
          },
          { injector },
        ),
      ).resolves.toBe(ATTENDEE_ENTITY_ID);

      expect(updateBusinessTripAttendee).toHaveBeenCalledWith({
        attendeeBusinessId: ATTENDEE_ENTITY_ID,
        businessTripId: BUSINESS_TRIP_ID,
        arrival: ARRIVAL_DATE,
        departure: DEPARTURE_DATE,
      });
    });

    it('throws a clear error when the attendee is not on the trip', async () => {
      const { injector } = makeInjector({ updateResult: [] });

      await expect(
        updateAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
              arrivalDate: ARRIVAL_DATE,
            },
          },
          { injector },
        ),
      ).rejects.toThrow('Attendee not found on this business trip');
    });
  });

  describe('deleteBusinessTripAttendee', () => {
    it('returns true and maps the input fields', async () => {
      const { injector, removeBusinessTripAttendees } = makeInjector();

      await expect(
        deleteAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
            },
          },
          { injector },
        ),
      ).resolves.toBe(true);

      expect(removeBusinessTripAttendees).toHaveBeenCalledWith({
        businessId: ATTENDEE_ENTITY_ID,
        businessTripId: BUSINESS_TRIP_ID,
      });
    });

    it('throws a clear error when the attendee is not on the trip', async () => {
      const { injector } = makeInjector({ deleteResult: [] });

      await expect(
        deleteAttendee(
          {},
          {
            fields: {
              attendeeId: ATTENDEE_ENTITY_ID,
              businessTripId: BUSINESS_TRIP_ID,
            },
          },
          { injector },
        ),
      ).rejects.toThrow('Attendee not found on this business trip');
    });
  });
});
