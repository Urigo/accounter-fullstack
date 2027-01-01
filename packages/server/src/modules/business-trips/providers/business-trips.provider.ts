import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { filterByKeys, findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists, type OptionalOwnerId } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  BusinessTripProto,
  IDeleteChargeBusinessTripQuery,
  IDeleteChargesBusinessTripsQuery,
  IDeleteStopsOfBusinessTripQuery,
  IGetAllBusinessTripsQuery,
  IGetBusinessTripsByChargeIdsQuery,
  IGetBusinessTripsByDatesParams,
  IGetBusinessTripsByDatesQuery,
  IGetBusinessTripsByIdsQuery,
  IGetBusinessTripsCrossingDatesParams,
  IGetBusinessTripsCrossingDatesQuery,
  IGetChargeIdsByBusinessTripIdQuery,
  IGetCountryOfTripDayQuery,
  IGetStopsByBusinessTripIdsQuery,
  IGetUndatedBusinessTripsWithLedgerByDatesParams,
  IGetUndatedBusinessTripsWithLedgerByDatesQuery,
  IInsertBusinessTripParams,
  IInsertBusinessTripQuery,
  IInsertBusinessTripStopsQuery,
  ILinkChargeToTripOfChargeQuery,
  IUpdateAccountantApprovalParams,
  IUpdateAccountantApprovalQuery,
  IUpdateBusinessTripParams,
  IUpdateBusinessTripQuery,
  IUpdateChargeBusinessTripQuery,
} from '../types.js';

const getAllBusinessTrips = sql<IGetAllBusinessTripsQuery>`
  SELECT *
  FROM accounter_schema.business_trips`;

const getBusinessTripsByIds = sql<IGetBusinessTripsByIdsQuery>`
  SELECT *
  FROM accounter_schema.business_trips
  WHERE  id IN $$businessTripsIds;`;

const getBusinessTripsByChargeIds = sql<IGetBusinessTripsByChargeIdsQuery>`
  SELECT btc.charge_id, bt.*
  FROM accounter_schema.business_trip_charges btc
  LEFT JOIN accounter_schema.business_trips bt
    ON btc.business_trip_id = bt.id
  WHERE btc.charge_id IN $$chargeIds;`;

const getChargeIdsByBusinessTripId = sql<IGetChargeIdsByBusinessTripIdQuery>`
  SELECT charge_id, business_trip_id
  FROM accounter_schema.business_trip_charges
  WHERE business_trip_id IN $$businessTripsIds;`;

const getBusinessTripsByDates = sql<IGetBusinessTripsByDatesQuery>`
  WITH business_trips_dates AS (SELECT business_trips_attendees.business_trip_id AS id,
      min(business_trips_attendees.arrival)     AS from_date,
      max(business_trips_attendees.departure)   AS to_date
    FROM accounter_schema.business_trips_attendees
    GROUP BY business_trips_attendees.business_trip_id)
  SELECT DISTINCT ON (bt.id) bt.*,
    btc.charge_id AS "charge_id?",
    business_trips_dates.from_date,
    business_trips_dates.to_date
  FROM accounter_schema.business_trips bt
  LEFT JOIN accounter_schema.business_trip_charges btc
    ON bt.id = btc.business_trip_id
  LEFT JOIN business_trips_dates
    ON business_trips_dates.id = bt.id
  WHERE business_trips_dates.from_date >= $fromDate AND business_trips_dates.to_date <= $toDate
    AND ($ownerId::UUID IS NULL OR bt.owner_id = $ownerId);`;

const getBusinessTripsCrossingDates = sql<IGetBusinessTripsCrossingDatesQuery>`
  WITH business_trips_dates AS (SELECT business_trips_attendees.business_trip_id AS id,
      min(business_trips_attendees.arrival)     AS from_date,
      max(business_trips_attendees.departure)   AS to_date
    FROM accounter_schema.business_trips_attendees
    GROUP BY business_trips_attendees.business_trip_id)
  SELECT bt.*
  FROM accounter_schema.business_trips bt
  JOIN business_trips_dates
    ON business_trips_dates.id = bt.id
  WHERE business_trips_dates.from_date <= $toDate AND business_trips_dates.to_date >= $fromDate
    AND NOT (business_trips_dates.from_date >= $fromDate AND business_trips_dates.to_date <= $toDate)
    AND ($ownerId::UUID IS NULL OR bt.owner_id = $ownerId)
  ORDER BY bt.name, bt.id;`;

const getUndatedBusinessTripsWithLedgerByDates = sql<IGetUndatedBusinessTripsWithLedgerByDatesQuery>`
  WITH business_trips_dates AS (SELECT business_trips_attendees.business_trip_id AS id,
      min(business_trips_attendees.arrival)     AS from_date,
      max(business_trips_attendees.departure)   AS to_date
    FROM accounter_schema.business_trips_attendees
    GROUP BY business_trips_attendees.business_trip_id)
  SELECT bt.id, bt.name
  FROM accounter_schema.business_trips bt
  LEFT JOIN business_trips_dates
    ON business_trips_dates.id = bt.id
  WHERE (business_trips_dates.from_date IS NULL OR business_trips_dates.to_date IS NULL)
    AND ($ownerId::UUID IS NULL OR bt.owner_id = $ownerId)
    AND EXISTS (
      SELECT 1
      FROM accounter_schema.business_trip_charges btc
      JOIN accounter_schema.ledger_records lr
        ON lr.charge_id = btc.charge_id
      WHERE btc.business_trip_id = bt.id
        AND lr.invoice_date >= $fromDate AND lr.invoice_date <= $toDate)
  ORDER BY bt.name;`;

const updateChargeBusinessTrip = sql<IUpdateChargeBusinessTripQuery>`
  INSERT INTO accounter_schema.business_trip_charges (charge_id, business_trip_id, owner_id)
  VALUES($chargeId!, $businessTripId, $ownerId!)
  ON CONFLICT (charge_id) 
  DO 
    UPDATE SET business_trip_id = $businessTripId
  RETURNING *;`;

const linkChargeToTripOfCharge = sql<ILinkChargeToTripOfChargeQuery>`
  INSERT INTO accounter_schema.business_trip_charges (charge_id, business_trip_id, owner_id)
  SELECT $chargeId!, business_trip_id, owner_id
  FROM accounter_schema.business_trip_charges
  WHERE charge_id = $exampleChargeId!
  ON CONFLICT (charge_id) DO NOTHING
  RETURNING business_trip_id;`;

const deleteChargeBusinessTrip = sql<IDeleteChargeBusinessTripQuery>`
  DELETE FROM accounter_schema.business_trip_charges
  WHERE charge_id = $chargeId;`;

const deleteChargesBusinessTrips = sql<IDeleteChargesBusinessTripsQuery>`
  DELETE FROM accounter_schema.business_trip_charges
  WHERE charge_id IN $$chargeIds;`;

const updateBusinessTrip = sql<IUpdateBusinessTripQuery>`
  UPDATE accounter_schema.business_trips
  SET
  name = COALESCE(
    $name,
    name
  ),
  destination = COALESCE(
    $destinationCode,
    destination
  ),
  trip_purpose = NULLIF(COALESCE(
    $tripPurpose,
    trip_purpose
  ), ''),
  accountant_status = COALESCE(
    $accountantStatus,
    accountant_status
  ),
  destination_city = NULLIF(COALESCE(
    $destinationCity,
    destination_city
  ), ''),
  kind = COALESCE(
    $kind,
    kind
  )
  WHERE
    id = $businessTripId
  RETURNING id;
`;

const insertBusinessTrip = sql<IInsertBusinessTripQuery>`
  INSERT INTO accounter_schema.business_trips (
    name, destination, destination_city, trip_purpose, kind, owner_id
  )
  VALUES(
    $name!, $destinationCode, $destinationCity, $tripPurpose, COALESCE($kind, 'BUSINESS'), $ownerId!
  )
  RETURNING id;`;

const getStopsByBusinessTripIds = sql<IGetStopsByBusinessTripIdsQuery>`
  SELECT id, business_trip_id, country_code, city, from_date, to_date, business_days
  FROM accounter_schema.business_trips_destinations
  WHERE business_trip_id IN $$businessTripIds
  ORDER BY from_date, to_date, id;`;

const getCountryOfTripDay = sql<IGetCountryOfTripDayQuery>`
  SELECT COALESCE(
    (
      SELECT stop.country_code
      FROM accounter_schema.business_trips_destinations stop
      WHERE stop.business_trip_id = trip.id
        AND $date!::DATE BETWEEN stop.from_date AND stop.to_date
      ORDER BY stop.from_date, stop.to_date
      LIMIT 1
    ),
    trip.destination
  ) AS "country"
  FROM accounter_schema.business_trips trip
  WHERE trip.id = $businessTripId!;`;

const deleteStopsOfBusinessTrip = sql<IDeleteStopsOfBusinessTripQuery>`
  DELETE FROM accounter_schema.business_trips_destinations
  WHERE business_trip_id = $businessTripId!;`;

const insertBusinessTripStops = sql<IInsertBusinessTripStopsQuery>`
  INSERT INTO accounter_schema.business_trips_destinations (
    owner_id, business_trip_id, country_code, city, from_date, to_date, business_days
  )
  VALUES $$stops(
    ownerId!, businessTripId!, countryCode!, city, fromDate!, toDate!, businessDays
  );`;

const updateAccountantApproval = sql<IUpdateAccountantApprovalQuery>`
  UPDATE accounter_schema.business_trips
  SET
    accountant_status = $accountantStatus
  WHERE
    id = $businessTripId
  RETURNING *;
`;

/** A place a trip stopped in, for a trip to more than one */
export type BusinessTripStop = {
  countryCode: string;
  city: string | null;
  fromDate: TimelessDateString;
  toDate: TimelessDateString;
  /** null counts every day of the stop */
  businessDays: number | null;
};

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class BusinessTripsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  public getAllBusinessTrips() {
    return getAllBusinessTrips.run(undefined, this.db) as Promise<BusinessTripProto[]>;
  }

  private async batchBusinessTripsByIds(businessTripsIds: readonly string[]) {
    const businessTrips = await getBusinessTripsByIds.run(
      {
        businessTripsIds,
      },
      this.db,
    );
    return findByKeys(businessTripsIds, businessTrips, record => record.id);
  }

  public getBusinessTripsByIdLoader = new DataLoader(
    (ids: readonly string[]) =>
      this.batchBusinessTripsByIds(ids) as Promise<(BusinessTripProto | undefined)[]>,
  );

  private async batchBusinessTripByChargeIds(chargeIds: readonly string[]) {
    const businessTrips = await getBusinessTripsByChargeIds.run(
      {
        chargeIds,
      },
      this.db,
    );
    return findByKeys(chargeIds, businessTrips, record => record.charge_id);
  }

  public getBusinessTripsByChargeIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchBusinessTripByChargeIds(ids),
  );

  private async batchChargeIdsByBusinessTripIds(businessTripsIds: readonly string[]) {
    const businessTripsChargeIds = await getChargeIdsByBusinessTripId.run(
      {
        businessTripsIds,
      },
      this.db,
    );
    return businessTripsIds.map(tripId =>
      businessTripsChargeIds
        .filter(({ business_trip_id }) => business_trip_id === tripId)
        .map(match => match.charge_id),
    );
  }

  public getChargeIdsByBusinessTripIdLoader = new DataLoader((ids: readonly string[]) =>
    this.batchChargeIdsByBusinessTripIds(ids),
  );

  /**
   * Trips that lie wholly within [fromDate, toDate], both days included: the earliest arrival of
   * the attendees is on or after `fromDate` and their latest departure on or before `toDate`. A
   * trip that crosses either date is not returned, and neither is a trip without attendee dates.
   * Without `ownerId` these are the trips of every business in the request's read scope; pass it
   * to read one business's trips (the tax computation does, so that a scope of several businesses
   * does not mix them).
   */
  public getBusinessTripsByDates(params: IGetBusinessTripsByDatesParams) {
    return getBusinessTripsByDates.run(params, this.db);
  }

  /**
   * Trips that have days within [fromDate, toDate] and days outside it: the trips of a tax year
   * that cross its start or its end. `getBusinessTripsByDates` gives such a trip for no year, and
   * the tax computation gives each year its part of the trip. `ownerId` as in
   * `getBusinessTripsByDates`.
   */
  public getBusinessTripsCrossingDates(params: IGetBusinessTripsCrossingDatesParams) {
    return getBusinessTripsCrossingDates.run(params, this.db);
  }

  /**
   * Trips without a usable date range (no attendees, or no arrival or no departure on any of
   * them) that have a charge with a ledger record dated within [fromDate, toDate]. Such a trip is
   * in no year for `getBusinessTripsByDates`, so nothing summarises it and its excess expenses are
   * in no tax computation: the tax computation names these trips in a warning. `ownerId` as in
   * `getBusinessTripsByDates`.
   */
  public getUndatedBusinessTripsWithLedgerByDates(
    params: IGetUndatedBusinessTripsWithLedgerByDatesParams,
  ) {
    return getUndatedBusinessTripsWithLedgerByDates.run(params, this.db);
  }

  public async updateChargeBusinessTrip(chargeId: string, businessTripId: string | null) {
    const previousTrip = await this.getBusinessTripsByChargeIdLoader
      .load(chargeId)
      .catch(() => undefined);
    const result = businessTripId
      ? await updateChargeBusinessTrip.run(
          reassureOwnerIdExists(
            {
              chargeId,
              businessTripId,
              ownerId: null,
            },
            (await this.adminContextProvider.getVerifiedAdminContext()).ownerId,
          ),
          this.db,
        )
      : await deleteChargeBusinessTrip.run({ chargeId }, this.db);
    this.getBusinessTripsByChargeIdLoader.clear(chargeId);
    if (previousTrip) {
      this.getBusinessTripsByIdLoader.clear(previousTrip.id);
      this.getChargeIdsByBusinessTripIdLoader.clear(previousTrip.id);
    }
    if (businessTripId) {
      this.getBusinessTripsByIdLoader.clear(businessTripId);
      this.getChargeIdsByBusinessTripIdLoader.clear(businessTripId);
    }
    return result;
  }

  /**
   * Unlinks the given charges from their business trips. Reads nothing first, so that it can run
   * inside a caller's `transaction()` scope on its `client` without a DataLoader read. The
   * trip-level caches are cleared after the delete resolves.
   */
  public async unlinkChargesFromBusinessTrips(chargeIds: readonly string[], client?: PoolClient) {
    if (chargeIds.length === 0) {
      return;
    }
    await deleteChargesBusinessTrips.run({ chargeIds }, client ?? this.db);
    for (const chargeId of chargeIds) {
      this.getBusinessTripsByChargeIdLoader.clear(chargeId);
    }
    this.getBusinessTripsByIdLoader.clearAll();
    this.getChargeIdsByBusinessTripIdLoader.clearAll();
  }

  /**
   * Links a charge to a business trip, moving it from any trip it was on. Like
   * `unlinkChargesFromBusinessTrips`, it reads nothing first, so that it can run inside a caller's
   * `transaction()` scope without a DataLoader read.
   */
  public async linkChargeToBusinessTrip(chargeId: string, businessTripId: string) {
    this.getBusinessTripsByChargeIdLoader.clear(chargeId);
    this.getBusinessTripsByIdLoader.clearAll();
    this.getChargeIdsByBusinessTripIdLoader.clearAll();
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    return updateChargeBusinessTrip.run({ chargeId, businessTripId, ownerId }, this.db);
  }

  /**
   * Links a charge that is on no trip to the trip of another charge. Tells whether it did. Like
   * `linkChargeToBusinessTrip`, it can run inside a caller's `transaction()` scope.
   */
  public async linkChargeToTripOfCharge(
    params: { chargeId: string; exampleChargeId: string },
    client: PoolClient,
  ): Promise<boolean> {
    this.getBusinessTripsByChargeIdLoader.clear(params.chargeId);
    this.getBusinessTripsByIdLoader.clearAll();
    this.getChargeIdsByBusinessTripIdLoader.clearAll();
    const linked = await linkChargeToTripOfCharge.run(params, client);
    return linked.length > 0;
  }

  public async updateBusinessTrip(params: IUpdateBusinessTripParams) {
    const chargeIds = params.businessTripId
      ? await this.getChargeIdsByBusinessTripIdLoader.load(params.businessTripId).catch(() => [])
      : [];
    const result = await updateBusinessTrip.run(params, this.db);
    if (params.businessTripId) {
      this.getBusinessTripsByIdLoader.clear(params.businessTripId);
      this.getChargeIdsByBusinessTripIdLoader.clear(params.businessTripId);
      for (const chargeId of chargeIds ?? []) {
        this.getBusinessTripsByChargeIdLoader.clear(chargeId);
      }
    }
    return result;
  }

  public async insertBusinessTrip(params: OptionalOwnerId<IInsertBusinessTripParams>) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertBusinessTrip.run(reassureOwnerIdExists(params, ownerId), this.db);
    this.clearCache();
    return result;
  }

  private async batchStopsByBusinessTripIds(businessTripIds: readonly string[]) {
    const stops = await getStopsByBusinessTripIds.run({ businessTripIds }, this.db);
    return filterByKeys(businessTripIds, stops, stop => stop.business_trip_id);
  }

  public getStopsByBusinessTripIdLoader = new DataLoader((businessTripIds: readonly string[]) =>
    this.batchStopsByBusinessTripIds(businessTripIds),
  );

  /**
   * Where a trip was on a day: the stop of that day, or its destination. On a day between two stops
   * it is the first of them, the one that is left (a hotel bill has the date of the check-out).
   */
  public async getCountryOfDay(
    businessTripId: string,
    date: TimelessDateString,
  ): Promise<string | null> {
    const [day] = await getCountryOfTripDay.run({ businessTripId, date }, this.db);
    return day?.country ?? null;
  }

  /** Replaces the stops of a trip */
  public async setStops(businessTripId: string, stops: readonly BusinessTripStop[]) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await this.db.transaction(async client => {
      await deleteStopsOfBusinessTrip.run({ businessTripId }, client);
      if (stops.length > 0) {
        await insertBusinessTripStops.run(
          { stops: stops.map(stop => ({ ...stop, businessTripId, ownerId })) },
          client,
        );
      }
    });
    this.getStopsByBusinessTripIdLoader.clear(businessTripId);
  }

  public async updateAccountantApproval(params: IUpdateAccountantApprovalParams) {
    const chargeIds = params.businessTripId
      ? await this.getChargeIdsByBusinessTripIdLoader.load(params.businessTripId).catch(() => [])
      : [];
    const result = await updateAccountantApproval.run(params, this.db);
    if (params.businessTripId) {
      this.getBusinessTripsByIdLoader.clear(params.businessTripId);
      this.getChargeIdsByBusinessTripIdLoader.clear(params.businessTripId);
      for (const chargeId of chargeIds ?? []) {
        this.getBusinessTripsByChargeIdLoader.clear(chargeId);
      }
    }
    return result;
  }

  public clearCache() {
    this.getBusinessTripsByIdLoader.clearAll();
    this.getBusinessTripsByChargeIdLoader.clearAll();
    this.getChargeIdsByBusinessTripIdLoader.clearAll();
    this.getStopsByBusinessTripIdLoader.clearAll();
  }
}
