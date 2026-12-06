// @vitest-environment happy-dom

import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChargeRefreshProvider,
  REFRESH_CHUNK_SIZE,
  REFRESH_CONCURRENCY,
  runInChunks,
  useRefreshCharges,
  useRegisterChargeRefresh,
} from '../charge-refresh.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Stands in for a `ChargeRow`: publishes a refresh handler for as long as it's mounted. */
function Row({
  chargeId,
  refresh,
  onBatchRefresh,
}: {
  chargeId: string;
  refresh: () => void;
  onBatchRefresh?: (pending: boolean) => void;
}): ReactElement {
  useRegisterChargeRefresh(chargeId, refresh, onBatchRefresh);
  return <div />;
}

/** A promise with its resolve and reject in hand, for a request the test settles itself. */
function deferred(): { promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void } {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('charge refresh registry', () => {
  let container: HTMLDivElement;
  let root: Root;
  /** Captured from inside the provider, the way a mutation hook would call it. */
  let refreshCharges: (chargeIds: string[]) => void;

  function Consumer(): ReactElement {
    refreshCharges = useRefreshCharges();
    return <div />;
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(node: ReactElement): Promise<void> {
    await act(async () => {
      root.render(node);
    });
  }

  it('refreshes only the registered charges and ignores the rest', async () => {
    const first = vi.fn();
    const second = vi.fn();

    await render(
      <ChargeRefreshProvider>
        <Consumer />
        <Row chargeId="charge-1" refresh={first} />
        <Row chargeId="charge-2" refresh={second} />
      </ChargeRefreshProvider>,
    );

    // "charge-3" isn't rendered — callers pass whatever the mutation touched and expect the
    // registry to sort out what's on screen.
    await act(async () => refreshCharges(['charge-1', 'charge-3']));

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('fires every registration for a charge rendered more than once', async () => {
    const first = vi.fn();
    const second = vi.fn();

    await render(
      <ChargeRefreshProvider>
        <Consumer />
        <Row chargeId="charge-1" refresh={first} />
        <Row chargeId="charge-1" refresh={second} />
      </ChargeRefreshProvider>,
    );

    await act(async () => refreshCharges(['charge-1']));

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stops refreshing a charge once its row unmounts', async () => {
    const refresh = vi.fn();

    await render(
      <ChargeRefreshProvider>
        <Consumer />
        <Row chargeId="charge-1" refresh={refresh} />
      </ChargeRefreshProvider>,
    );

    await render(
      <ChargeRefreshProvider>
        <Consumer />
      </ChargeRefreshProvider>,
    );

    await act(async () => refreshCharges(['charge-1']));

    expect(refresh).not.toHaveBeenCalled();
  });

  it('re-registers when a row hands over a new refresh handler', async () => {
    const stale = vi.fn();
    const fresh = vi.fn();

    await render(
      <ChargeRefreshProvider>
        <Consumer />
        <Row chargeId="charge-1" refresh={stale} />
      </ChargeRefreshProvider>,
    );

    // A row's refetch identity tracks urql's `executeQuery`, so it can change between renders.
    await render(
      <ChargeRefreshProvider>
        <Consumer />
        <Row chargeId="charge-1" refresh={fresh} />
      </ChargeRefreshProvider>,
    );

    await act(async () => refreshCharges(['charge-1']));

    expect(stale).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it('is a no-op outside a provider instead of throwing', async () => {
    const refresh = vi.fn();

    await render(
      <>
        <Consumer />
        <Row chargeId="charge-1" refresh={refresh} />
      </>,
    );

    await act(async () => refreshCharges(['charge-1']));

    expect(refresh).not.toHaveBeenCalled();
  });

  describe('with a batched refresh', () => {
    const ids = (count: number): string[] =>
      Array.from({ length: count }, (_, index) => `charge-${index + 1}`);

    it('reads the rendered charges in chunks instead of row by row', async () => {
      const refresh = vi.fn();
      const refreshMany = vi.fn(async (_chargeIds: string[]) => void 0);
      const rendered = ids(REFRESH_CHUNK_SIZE + 5);

      await render(
        <ChargeRefreshProvider refreshMany={refreshMany}>
          <Consumer />
          {rendered.map(id => (
            <Row key={id} chargeId={id} refresh={refresh} />
          ))}
        </ChargeRefreshProvider>,
      );

      // An unknown id and a repeated one: neither may add a request or a row to one.
      await act(async () => refreshCharges([...rendered, 'charge-elsewhere', 'charge-1']));

      expect(refresh).not.toHaveBeenCalled();
      expect(refreshMany.mock.calls.map(([chunk]) => chunk)).toEqual([
        rendered.slice(0, REFRESH_CHUNK_SIZE),
        rendered.slice(REFRESH_CHUNK_SIZE),
      ]);
    });

    it('keeps at most a few requests in flight, and tells the rows while they are', async () => {
      const pending: Array<ReturnType<typeof deferred>> = [];
      const refreshMany = vi.fn((_chargeIds: string[]) => {
        const request = deferred();
        pending.push(request);
        return request.promise;
      });
      const onBatchRefresh = vi.fn();
      const rendered = ids(REFRESH_CHUNK_SIZE * (REFRESH_CONCURRENCY + 1));

      await render(
        <ChargeRefreshProvider refreshMany={refreshMany}>
          <Consumer />
          {rendered.map(id => (
            <Row key={id} chargeId={id} refresh={vi.fn()} onBatchRefresh={onBatchRefresh} />
          ))}
        </ChargeRefreshProvider>,
      );

      await act(async () => refreshCharges(rendered));
      expect(refreshMany).toHaveBeenCalledTimes(REFRESH_CONCURRENCY);
      expect(onBatchRefresh).toHaveBeenCalledTimes(rendered.length);
      expect(onBatchRefresh).toHaveBeenLastCalledWith(true);

      // The next chunk goes out only once one in flight has finished.
      await act(async () => pending[0]!.resolve());
      expect(refreshMany).toHaveBeenCalledTimes(REFRESH_CONCURRENCY + 1);

      // A failed chunk neither stops the rest nor leaves a row showing it as loading.
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => void 0);
      await act(async () => {
        pending[1]!.reject(new Error('network'));
        pending[2]!.resolve();
      });
      expect(onBatchRefresh).toHaveBeenCalledTimes(rendered.length * 2);
      expect(onBatchRefresh).toHaveBeenLastCalledWith(false);
      expect(consoleError).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });
  });

  describe('runInChunks', () => {
    it('runs every chunk even after one failed, then rejects with that failure', async () => {
      const seen: string[][] = [];
      const failure = new Error('first');
      await expect(
        runInChunks(['a', 'b', 'c', 'd', 'e'], 2, 1, async chunk => {
          seen.push(chunk);
          if (chunk[0] === 'a') {
            throw failure;
          }
        }),
      ).rejects.toBe(failure);
      expect(seen).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    });

    it('does nothing for no ids', async () => {
      const run = vi.fn(async () => void 0);
      await runInChunks([], 2, 2, run);
      expect(run).not.toHaveBeenCalled();
    });
  });
});
