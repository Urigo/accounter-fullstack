import { describe, expect, it } from 'vitest';
import {
  clampTransferOrdersWindow,
  fetchAllTransferOrders,
  nextPageParams,
  type RawTransferOrdersPage,
} from '../hapoalim-transfer-orders-paging.js';

const page = (orderNumbers: number[], next?: string): RawTransferOrdersPage => ({
  metadata: { links: next ? { next } : {} },
  transfersStatus: orderNumbers.map(orderNumber => ({ orderNumber })),
});

describe('nextPageParams', () => {
  it('reads offset and limit from a relative next link', () => {
    expect(
      nextPageParams(page([1], '/ServerServices/foreign-trade/v3/transfersStatus?offset=80&limit=50')),
    ).toEqual({ offset: '80', limit: '50' });
  });

  it('returns null without a next link', () => {
    expect(nextPageParams(page([1]))).toBeNull();
    expect(nextPageParams(null)).toBeNull();
  });
});

describe('fetchAllTransferOrders', () => {
  it('follows next links and merges the pages', async () => {
    const requested: unknown[] = [];
    const pages = [page([3, 2], '/x?offset=2&limit=2'), page([1])];
    const result = await fetchAllTransferOrders(async params => {
      requested.push(params);
      return pages.shift() ?? null;
    });
    expect(requested).toEqual([null, { offset: '2', limit: '2' }]);
    expect(result.orders).toEqual([{ orderNumber: 3 }, { orderNumber: 2 }, { orderNumber: 1 }]);
    expect(result.truncated).toBeUndefined();
  });

  it('returns an empty result when the bank has no content', async () => {
    const result = await fetchAllTransferOrders(async () => null);
    expect(result).toEqual({ firstPage: null, orders: [] });
  });

  it('reports a repeated page as truncated instead of looping', async () => {
    const result = await fetchAllTransferOrders(async () => page([1, 2], '/x?offset=2&limit=2'));
    expect(result.orders).toHaveLength(2);
    expect(result.truncated).toMatch(/repeated earlier transfer orders/);
  });

  it('stops at the page limit', async () => {
    let n = 0;
    const result = await fetchAllTransferOrders(async () => {
      n++;
      return page([n], `/x?offset=${n}&limit=1`);
    }, 3);
    expect(result.orders).toHaveLength(3);
    expect(result.truncated).toMatch(/Stopped after 3 pages/);
  });
});

describe('clampTransferOrdersWindow', () => {
  const today = new Date(2026, 11, 8);

  it('keeps a window the bank still has', () => {
    const fromDate = new Date(2025, 0, 1);
    expect(clampTransferOrdersWindow(fromDate, today, today)).toEqual({ fromDate, toDate: today });
  });

  it('moves the start up to seven years before today', () => {
    const fromDate = new Date(2018, 0, 1);
    expect(clampTransferOrdersWindow(fromDate, today, today)).toEqual({
      fromDate: new Date(2019, 11, 8),
      toDate: today,
      clampedFrom: fromDate,
    });
  });

  it('keeps a start exactly seven years back', () => {
    const fromDate = new Date(2019, 11, 8);
    expect(clampTransferOrdersWindow(fromDate, today, today).clampedFrom).toBeUndefined();
  });
});
