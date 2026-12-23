import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeTypeEnum } from '../../../../shared/enums.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import {
  encodeChargeCursor,
  fetchChargesConnection,
  fetchAllFilteredCharges,
  fetchFilteredCharges,
  MAX_CHARGES_CONNECTION_SIZE,
} from '../filtered-charges.helper.js';

/**
 * Where `fetchFilteredCharges` pages: in the database (one page of rows, the total from
 * `COUNT(*) OVER ()`) unless the concrete-type filter needs every charge in memory first.
 */

const { getChargeTypeMock } = vi.hoisted(() => ({ getChargeTypeMock: vi.fn() }));

vi.mock('../charge-type.js', () => ({
  getChargeType: getChargeTypeMock,
  // The filter's GraphQL values are already the enum values in these tests.
  normalizeDbType: (value: string) => value,
}));

type Window = { limit?: number; offset?: number };

const getChargesByFilters = vi.fn<(params: Window & Record<string, unknown>) => Promise<unknown[]>>();

const injector = {
  get: (token: unknown) => {
    if (token === ChargesProvider) {
      return { getChargesByFilters };
    }
    throw new Error('unexpected provider requested');
  },
} as unknown as Injector;

function rows(ids: string[], total: number) {
  return ids.map(id => ({ id, total_count: total }));
}

beforeEach(() => {
  getChargesByFilters.mockReset();
  getChargeTypeMock.mockReset();
});

describe('fetchFilteredCharges paging', () => {
  it('asks the database for just the page and reads the total off its rows', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c201', 'c202'], 250));

    const result = await fetchFilteredCharges(injector, {
      filters: { byOwners: ['owner-1'] },
      page: 2,
      limit: 100,
    });

    expect(getChargesByFilters).toHaveBeenCalledTimes(1);
    expect(getChargesByFilters.mock.calls[0]![0]).toMatchObject({ limit: 100, offset: 200 });
    expect(result.nodes.map(node => node.id)).toEqual(['c201', 'c202']);
    expect(result.pageInfo).toEqual({ totalPages: 3, totalRecords: 250 });
  });

  it('reports an empty list as no pages', async () => {
    getChargesByFilters.mockResolvedValue([]);

    const result = await fetchFilteredCharges(injector, { filters: {}, page: 0, limit: 100 });

    expect(getChargesByFilters).toHaveBeenCalledTimes(1);
    expect(result.pageInfo).toEqual({ totalPages: 0, totalRecords: 0 });
  });

  it('still reports the total for a page past the end, so the pager can go back', async () => {
    getChargesByFilters.mockResolvedValueOnce([]).mockResolvedValueOnce(rows(['c1'], 250));

    const result = await fetchFilteredCharges(injector, { filters: {}, page: 9, limit: 100 });

    expect(getChargesByFilters).toHaveBeenCalledTimes(2);
    expect(getChargesByFilters.mock.calls[1]![0]).toMatchObject({ limit: 1, offset: 0 });
    expect(result.nodes).toEqual([]);
    expect(result.pageInfo).toEqual({ totalPages: 3, totalRecords: 250 });
  });

  it('fetches every charge and pages in memory when filtering by concrete charge type', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c1', 'c2', 'c3', 'c4', 'c5'], 5));
    getChargeTypeMock.mockImplementation(async (charge: { id: string }) =>
      ['c2', 'c4', 'c5'].includes(charge.id) ? ChargeTypeEnum.Salary : ChargeTypeEnum.Common,
    );

    const result = await fetchFilteredCharges(injector, {
      filters: { byChargeTypes: [ChargeTypeEnum.Salary] } as never,
      page: 1,
      limit: 2,
    });

    const params = getChargesByFilters.mock.calls[0]![0];
    expect(params.limit).toBeUndefined();
    expect(params.offset).toBeUndefined();
    expect(result.nodes.map(node => node.id)).toEqual(['c5']);
    expect(result.pageInfo).toEqual({ totalPages: 2, totalRecords: 3 });
  });

  it.each([
    ['a negative page', { page: -1, limit: 100 }],
    ['a zero limit', { page: 0, limit: 0 }],
    ['a negative limit', { page: 0, limit: -5 }],
  ])('rejects %s as bad input without querying', async (_, window) => {
    await expect(fetchFilteredCharges(injector, { filters: {}, ...window })).rejects.toMatchObject(
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
    expect(getChargesByFilters).not.toHaveBeenCalled();
  });

  it('returns nothing without querying when restricted to no ids', async () => {
    const result = await fetchFilteredCharges(injector, {
      filters: {},
      page: 0,
      limit: 100,
      restrictToIds: [],
    });

    expect(getChargesByFilters).not.toHaveBeenCalled();
    expect(result.pageInfo).toEqual({ totalPages: 0, totalRecords: 0 });
  });
});

describe('fetchAllFilteredCharges', () => {
  it('asks for every matching charge, with the filters mapped as the lists map them', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c1', 'c2'], 2));

    const charges = await fetchAllFilteredCharges(injector, {
      filters: { excludedBusinesses: ['b1'], freeText: ' Rent ' } as never,
    });

    expect(getChargesByFilters).toHaveBeenCalledTimes(1);
    const params = getChargesByFilters.mock.calls[0]![0];
    expect(params.limit).toBeUndefined();
    expect(params.offset).toBeUndefined();
    expect(params).toMatchObject({ excludedBusinessIds: ['b1'], freeText: 'rent' });
    expect(charges.map(charge => charge.id)).toEqual(['c1', 'c2']);
  });

  it('drops the charges of a concrete type that was filtered out', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c1', 'c2', 'c3'], 3));
    getChargeTypeMock.mockImplementation(async (charge: { id: string }) =>
      charge.id === 'c2' ? ChargeTypeEnum.ForeignSecurities : ChargeTypeEnum.Common,
    );

    const charges = await fetchAllFilteredCharges(injector, {
      filters: { byChargeTypes: [ChargeTypeEnum.Common] } as never,
    });

    expect(charges.map(charge => charge.id)).toEqual(['c1', 'c3']);
  });
});

describe('fetchChargesConnection', () => {
  it('starts at the first charge and says more follow', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c0', 'c1', 'c2'], 250));

    const result = await fetchChargesConnection(injector, { filters: {}, first: 3 });

    expect(getChargesByFilters).toHaveBeenCalledTimes(1);
    expect(getChargesByFilters.mock.calls[0]![0]).toMatchObject({ limit: 3, offset: 0 });
    expect(result.edges.map(edge => edge.node.id)).toEqual(['c0', 'c1', 'c2']);
    expect(result.totalCount).toBe(250);
    expect(result.pageInfo).toEqual({
      hasNextPage: true,
      hasPreviousPage: false,
      startCursor: result.edges[0]!.cursor,
      endCursor: result.edges[2]!.cursor,
    });
  });

  it('continues right after the cursor it is given', async () => {
    getChargesByFilters.mockResolvedValueOnce(rows(['c0', 'c1', 'c2'], 5));
    const firstWindow = await fetchChargesConnection(injector, { filters: {}, first: 3 });

    getChargesByFilters.mockResolvedValueOnce(rows(['c3', 'c4'], 5));
    const result = await fetchChargesConnection(injector, {
      filters: {},
      first: 3,
      after: firstWindow.pageInfo.endCursor,
    });

    expect(getChargesByFilters.mock.calls[1]![0]).toMatchObject({ limit: 3, offset: 3 });
    expect(result.edges.map(edge => edge.node.id)).toEqual(['c3', 'c4']);
    expect(result.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });
    // Every charge keeps one cursor, whichever window returned it.
    expect(result.edges[0]!.cursor).toBe(encodeChargeCursor(3));
    expect(new Set([...firstWindow.edges, ...result.edges].map(edge => edge.cursor)).size).toBe(5);
  });

  it('reports an empty list with no cursors', async () => {
    getChargesByFilters.mockResolvedValue([]);

    const result = await fetchChargesConnection(injector, { filters: {}, first: 30 });

    expect(result).toEqual({
      edges: [],
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
      totalCount: 0,
    });
  });

  it('still counts the list for a cursor past its end', async () => {
    getChargesByFilters.mockResolvedValueOnce([]).mockResolvedValueOnce(rows(['c0'], 4));

    const result = await fetchChargesConnection(injector, {
      filters: {},
      first: 30,
      after: encodeChargeCursor(99),
    });

    expect(result.edges).toEqual([]);
    expect(result.totalCount).toBe(4);
    expect(result.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });
  });

  it('windows in memory when filtering by concrete charge type', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c1', 'c2', 'c3', 'c4', 'c5'], 5));
    getChargeTypeMock.mockImplementation(async (charge: { id: string }) =>
      ['c2', 'c4', 'c5'].includes(charge.id) ? ChargeTypeEnum.Salary : ChargeTypeEnum.Common,
    );

    const result = await fetchChargesConnection(injector, {
      filters: { byChargeTypes: [ChargeTypeEnum.Salary] } as never,
      first: 2,
      after: encodeChargeCursor(0),
    });

    expect(getChargesByFilters.mock.calls[0]![0].limit).toBeUndefined();
    expect(result.edges.map(edge => edge.node.id)).toEqual(['c4', 'c5']);
    expect(result.totalCount).toBe(3);
    expect(result.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });
  });

  it('counts the matches and returns none of them for `first: 0`', async () => {
    getChargesByFilters.mockResolvedValue(rows(['c0'], 7));

    const result = await fetchChargesConnection(injector, { filters: {}, first: 0 });

    // The total rides on the rows, so one is read and dropped.
    expect(getChargesByFilters.mock.calls[0]![0]).toMatchObject({ limit: 1, offset: 0 });
    // No window was asked for, so no page follows it: the count is whole.
    expect(result).toEqual({
      edges: [],
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
      totalCount: 7,
    });
  });

  it.each([
    ['a negative number of rows', { first: -1 }],
    ['more rows than the limit', { first: MAX_CHARGES_CONNECTION_SIZE + 1 }],
    ['a cursor from somewhere else', { first: 30, after: 'not-a-cursor' }],
    [
      'a cursor with a negative position',
      { first: 30, after: Buffer.from('charge-position:-1').toString('base64url') },
    ],
  ])('rejects %s as bad input without querying', async (_, window) => {
    await expect(fetchChargesConnection(injector, { filters: {}, ...window })).rejects.toMatchObject(
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
    expect(getChargesByFilters).not.toHaveBeenCalled();
  });
});
