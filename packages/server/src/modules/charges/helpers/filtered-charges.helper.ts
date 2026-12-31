import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { ChargeFilter } from '../../../__generated__/types.js';
import { ChargeSortByField, ChargeTypeEnum } from '../../../shared/enums.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { ChargesProvider, type ChargesSortColumn } from '../providers/charges.provider.js';
import type { accountant_statusArray, IGetChargesByFiltersResult } from '../types.js';
import { getChargeType, normalizeDbType } from './charge-type.js';

type PaginatedChargesResult = {
  __typename: 'PaginatedCharges';
  nodes: IGetChargesByFiltersResult[];
  pageInfo: {
    totalPages: number;
    totalRecords: number;
  };
};

type FetchFilteredChargesParams = ChargesListParams & {
  page: number;
  limit: number;
};

type ChargesListParams = {
  filters?: ChargeFilter | null;
  /**
   * Narrows the result to these charge ids (on top of `filters`). An empty
   * array means "no charge qualifies" and short-circuits — the provider reads
   * an empty id list as "no id filter at all" and would return everything.
   */
  restrictToIds?: string[];
};

/**
 * Shared charge listing: maps a `ChargeFilter` onto the provider parameters,
 * applies the post-fetch concrete-type narrowing and paginates. Used by both
 * `allCharges` and `chargesWithMissingRequiredInfo` so the two screens offer
 * the exact same filter set.
 *
 * `page` is zero-based: page 0 is the first page.
 */
export async function fetchFilteredCharges(
  injector: Injector,
  { filters, page, limit, restrictToIds }: FetchFilteredChargesParams,
): Promise<PaginatedChargesResult> {
  // Both reach SQL as OFFSET / LIMIT, where a negative value is a query error and a zero limit
  // would return no row to read the total from.
  if (page < 0 || limit < 1) {
    throw new GraphQLError('`page` must be 0 or more and `limit` must be 1 or more', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }

  const { charges, totalRecords } = await fetchChargesWindow(injector, {
    filters,
    restrictToIds,
    offset: page * limit,
    limit,
  });
  return {
    __typename: 'PaginatedCharges',
    nodes: charges,
    pageInfo: {
      totalPages: Math.ceil(totalRecords / limit),
      totalRecords,
    },
  };
}

/** The most charges one `Query.charges` request may ask for. */
export const MAX_CHARGES_CONNECTION_SIZE = 500;

type ChargesConnectionResult = {
  edges: { cursor: string; node: IGetChargesByFiltersResult }[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  totalCount: number;
};

type FetchChargesConnectionParams = ChargesListParams & {
  first: number;
  after?: string | null;
};

const CURSOR_PREFIX = 'charge-position:';

/**
 * A cursor names a position in the filtered, sorted list (0 is the first charge). It is opaque to
 * clients. A position is not a row: when charges are added or removed between two requests, the
 * next window can repeat or skip one, as the numbered pages of `allCharges` do.
 */
export function encodeChargeCursor(position: number): string {
  return Buffer.from(`${CURSOR_PREFIX}${position}`, 'utf8').toString('base64url');
}

function decodeChargeCursor(cursor: string): number {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const position = decoded.startsWith(CURSOR_PREFIX)
    ? Number(decoded.slice(CURSOR_PREFIX.length))
    : Number.NaN;
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new GraphQLError('`after` is not a cursor this list returned', {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  return position;
}

/**
 * The same listing as `fetchFilteredCharges`, as a cursor connection: the `first` charges after
 * the `after` cursor (from the start without one).
 */
export async function fetchChargesConnection(
  injector: Injector,
  { filters, first, after, restrictToIds }: FetchChargesConnectionParams,
): Promise<ChargesConnectionResult> {
  if (!Number.isInteger(first) || first < 0 || first > MAX_CHARGES_CONNECTION_SIZE) {
    throw new GraphQLError(`\`first\` must be between 0 and ${MAX_CHARGES_CONNECTION_SIZE}`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
  const offset = after == null ? 0 : decodeChargeCursor(after) + 1;

  // `first: 0` asks how many charges match and for none of them. The total rides on the rows,
  // so one row is still read, and dropped. It asks for no window, so there is no next page of
  // it either: a count that came back with `hasNextPage: true` read as a count that was cut.
  const window = await fetchChargesWindow(injector, {
    filters,
    restrictToIds,
    offset,
    limit: Math.max(first, 1),
  });
  const totalRecords = window.totalRecords;
  const charges = first === 0 ? [] : window.charges;
  const edges = charges.map((node, index) => ({
    cursor: encodeChargeCursor(offset + index),
    node,
  }));
  return {
    edges,
    pageInfo: {
      hasNextPage: first > 0 && offset + charges.length < totalRecords,
      // A window past the end of the list still has charges before it.
      hasPreviousPage: offset > 0 && totalRecords > 0,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
    totalCount: totalRecords,
  };
}

type ChargesWindow = {
  charges: IGetChargesByFiltersResult[];
  /** How many charges match, in the window or not. */
  totalRecords: number;
};

/**
 * Every charge the filters match, unpaged, in the filters' sort order: the same filter set as the
 * charge lists, for a caller that works through the whole result (ledger validation).
 */
export async function fetchAllFilteredCharges(
  injector: Injector,
  params: ChargesListParams,
): Promise<IGetChargesByFiltersResult[]> {
  const { charges } = await fetchChargesWindow(injector, params);
  return charges;
}

/**
 * `limit` matching charges starting at position `offset`, with the total. Without a `limit`,
 * every matching charge.
 */
async function fetchChargesWindow(
  injector: Injector,
  {
    filters,
    restrictToIds,
    offset = 0,
    limit,
  }: ChargesListParams & { offset?: number; limit?: number },
): Promise<ChargesWindow> {
  if (restrictToIds?.length === 0) {
    return { charges: [], totalRecords: 0 };
  }

  // handle sort column
  let sortColumn: ChargesSortColumn = 'event_date';
  switch (filters?.sortBy?.field) {
    case ChargeSortByField.Amount:
      sortColumn = 'event_amount';
      break;
    case ChargeSortByField.AbsAmount:
      sortColumn = 'abs_event_amount';
      break;
    case ChargeSortByField.Date:
      sortColumn = 'event_date';
      break;
    case ChargeSortByField.BusinessTrip:
      sortColumn = 'business_trip';
      break;
    case ChargeSortByField.TripTraveller:
      sortColumn = 'trip_traveller';
      break;
  }

  // The concrete-type filter is decided per charge in memory, after the query, so it needs every
  // matching charge and pages them here. Otherwise the database returns just the page.
  const isTypeFiltered = !!filters?.byChargeTypes?.length;
  const paging = isTypeFiltered || limit === undefined ? {} : { limit, offset };

  const fetchCharges = (window: { limit?: number; offset?: number }) =>
    injector
      .get(ChargesProvider)
      .getChargesByFilters({
        ...window,
        IDs: restrictToIds,
        ownerIds: filters?.byOwners,
        // Both date families are forwarded: `fromDate`/`toDate` test the
        // charge's main date (documents min/max, else transaction event
        // dates) — containment — while `fromAnyDate`/`toAnyDate` test whether
        // the charge's span across *all* date sources overlaps the range. The
        // SQL has always supported both; only the `*AnyDate` pair was wired
        // up here, so a caller passing `fromDate`/`toDate` (as the MCP charge
        // tools now can) got an unfiltered result instead of a narrower one.
        fromDate: filters?.fromDate,
        toDate: filters?.toDate,
        fromAnyDate: filters?.fromAnyDate,
        toAnyDate: filters?.toAnyDate,
        sortColumn,
        asc: filters?.sortBy?.asc !== false,
        chargeType: filters?.chargesType,
        businessIds: filters?.byBusinesses,
        businessTripIds: filters?.byBusinessTrips,
        tripTravellerIds: filters?.byTripTravellers,
        accountIds: filters?.byFinancialAccounts,
        withMissingCounterparty: filters?.withMissingCounterparty,
        withInvoicePaymentCurrencyDiff: filters?.withInvoicePaymentCurrencyDiff,
        withIncompleteTransfers: filters?.withIncompleteTransfers,
        withoutInvoice: filters?.withoutInvoice,
        withoutReceipt: filters?.withoutReceipt,
        withPaymentsAwaitingReceipt: filters?.withPaymentsAwaitingReceipt,
        withoutDocuments: filters?.withoutDocuments,
        withOpenDocuments: filters?.withOpenDocuments,
        withOpenIssues: filters?.withOpenIssues,
        withoutTransactions: filters?.withoutTransactions,
        withoutLedger: filters?.withoutLedger,
        withoutTags: filters?.withoutTags,
        missingInfo: filters?.missingInfo,
        // `|| undefined` so a whitespace-only value never leaves the mapping layer as
        // an empty string, which SQL would read as ILIKE '%%'. The provider normalizes
        // again as the authoritative guard.
        freeText: filters?.freeText?.trim().toLowerCase() || undefined,
        tags: filters?.byTags,
        // Exclusions. A value present in both an include and its exclude list is
        // dropped: the predicates are ANDed, so exclude wins.
        excludedBusinessIds: filters?.excludedBusinesses,
        excludedAccountIds: filters?.excludedFinancialAccounts,
        excludedTags: filters?.excludedTags,
        excludedFreeText: filters?.excludedFreeText?.trim().toLowerCase() || undefined,
        accountantStatuses: filters?.accountantStatus as accountant_statusArray | undefined,
      })
      .catch(error => {
        throw errorSimplifier('Error fetching charges', error);
      });

  const charges = await fetchCharges(paging);

  if (!isTypeFiltered) {
    let totalRecords = charges[0]?.total_count ?? 0;
    // The total rides on the window's rows, so a window past the end (a stale `?page=` in the
    // URL) has none. Look the total up, so the list still shows its pages to go back to.
    if (!charges.length && offset > 0) {
      const [first] = await fetchCharges({ limit: 1, offset: 0 });
      totalRecords = first?.total_count ?? 0;
    }
    return { charges, totalRecords };
  }

  // charge __typename is resolved dynamically, so filter by concrete type post-fetch
  const wantedTypes = new Set<ChargeTypeEnum>(filters!.byChargeTypes!.map(normalizeDbType));
  const chargeTypes = await Promise.all(
    charges.map(charge =>
      getChargeType(charge, injector).catch(error => {
        throw errorSimplifier('Failed to determine charge type', error);
      }),
    ),
  );
  const filteredCharges = charges.filter((_, index) => wantedTypes.has(chargeTypes[index]));

  return {
    charges: limit === undefined ? filteredCharges : filteredCharges.slice(offset, offset + limit),
    totalRecords: filteredCharges.length,
  };
}
