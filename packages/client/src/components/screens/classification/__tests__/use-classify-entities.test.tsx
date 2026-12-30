import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassifyEntities } from '../../../../hooks/use-classify-entities.js';

const { batchMock, updateMock, sortMock } = vi.hoisted(() => ({
  batchMock: vi.fn(),
  updateMock: vi.fn(),
  sortMock: vi.fn(),
}));

vi.mock('../../../../relay/use-mutation.js', () => ({
  useMutation: ({ params: { name } }: { params: { name: string } }) => {
    if (name === 'UseUpdateSortCodeMutation') return [{}, sortMock];
    return [{}, name === 'UseBatchUpdateBusinessesMutation' ? batchMock : updateMock];
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useClassifyEntities', () => {
  let container: HTMLDivElement;
  let root: Root;
  let classify: ReturnType<typeof useClassifyEntities>['classify'];

  function Harness(): ReactElement {
    classify = useClassifyEntities().classify;
    return <div />;
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(<Harness />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const ids = (count: number): string[] => Array.from({ length: count }, (_, i) => `b${i}`);

  it('sends businesses 25 at a time, one chunk after another', async () => {
    let running = 0;
    let maxRunning = 0;
    batchMock.mockImplementation(async () => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await Promise.resolve();
      running--;
      return { data: { batchUpdateBusinesses: [] } };
    });

    const result = await classify({
      field: 'irsCode',
      code: 7110,
      businessIds: ids(60),
      taxCategoryIds: [],
    });

    expect(result).toEqual({ failedIds: [] });
    expect(batchMock.mock.calls.map(call => call[0].businessIds.length)).toEqual([25, 25, 10]);
    expect(batchMock.mock.calls[0]?.[0].fields).toEqual({ irsCode: 7110 });
    expect(maxRunning).toBe(1);
  });

  it('names the entities that were left to follow their sort code', async () => {
    batchMock.mockResolvedValue({
      data: {
        batchUpdateBusinesses: [
          { id: 'b0', irsCode: null },
          { id: 'b1', irsCode: 7110 },
        ],
      },
    });
    updateMock.mockResolvedValue({
      data: { updateTaxCategory: { __typename: 'TaxCategory', id: 't0', irsCode: null } },
    });
    const args = { businessIds: ids(2), taxCategoryIds: ['t0'] };

    expect(await classify({ field: 'irsCode', code: 7110, ...args })).toEqual({
      failedIds: [],
      inheritingIds: ['b0', 't0'],
    });
    // a sort code move says nothing about the IRS code
    expect(await classify({ field: 'sortCode', code: 410, ...args })).toEqual({ failedIds: [] });
  });

  it('fails only the chunk that failed', async () => {
    batchMock
      .mockResolvedValueOnce({ data: { batchUpdateBusinesses: [] } })
      .mockResolvedValueOnce({ error: { message: 'boom', graphQLErrors: [] } })
      .mockResolvedValueOnce({ data: { batchUpdateBusinesses: [] } });
    const businessIds = ids(60);

    const result = await classify({
      field: 'sortCode',
      code: 410,
      businessIds,
      taxCategoryIds: [],
    });

    expect(result.failedIds).toEqual(businessIds.slice(25, 50));
    expect(result.error).toBe('boom');
    expect(batchMock).toHaveBeenCalledTimes(3);
  });

  it('reports a thrown chunk and carries on', async () => {
    batchMock
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ data: { batchUpdateBusinesses: [] } });
    const businessIds = ids(30);

    const result = await classify({ field: 'irsCode', code: 1, businessIds, taxCategoryIds: [] });

    expect(result.failedIds).toEqual(businessIds.slice(0, 25));
    expect(result.error).toBe('network');
  });

  describe('a refusal of the ledger lock', () => {
    const refusal = (financialEntityIds: string[], reopenTo: string, message: string) => ({
      error: {
        message: `[GraphQL] ${message}`,
        graphQLErrors: [
          {
            message,
            extensions: {
              code: 'LEDGER_LOCK_CLASSIFICATION_ERROR',
              financialEntityIds,
              ledgerLock: '2024-12-31',
              reopenTo,
            },
          },
        ],
      },
    });
    const saved = { data: { batchUpdateBusinesses: [] } };

    it('fails only the businesses it names, and sends the rest of the chunk again', async () => {
      batchMock
        .mockResolvedValueOnce(refusal(['b3', 'b7'], '2023-03-02', 'locked: b3, b7'))
        .mockResolvedValueOnce(saved);
      const businessIds = ids(10);

      const result = await classify({
        field: 'sortCode',
        code: 410,
        businessIds,
        taxCategoryIds: [],
      });

      expect(result).toEqual({
        failedIds: ['b3', 'b7'],
        error: 'locked: b3, b7',
        lockRefused: true,
      });
      expect(batchMock).toHaveBeenCalledTimes(2);
      expect(batchMock.mock.calls[1]?.[0].businessIds).toEqual(
        businessIds.filter(id => id !== 'b3' && id !== 'b7'),
      );
    });

    it('does not send again when every business of the chunk is refused', async () => {
      batchMock.mockResolvedValueOnce(refusal(['b0', 'b1'], '2023-03-02', 'locked'));

      const result = await classify({
        field: 'irsCode',
        code: 1,
        businessIds: ids(2),
        taxCategoryIds: [],
      });

      expect(result.failedIds).toEqual(['b0', 'b1']);
      expect(batchMock).toHaveBeenCalledTimes(1);
    });

    it('fails the whole chunk when the refusal names none of its businesses', async () => {
      batchMock.mockResolvedValueOnce(refusal([], '2023-03-02', 'locked'));

      const result = await classify({
        field: 'irsCode',
        code: 1,
        businessIds: ids(3),
        taxCategoryIds: [],
      });

      expect(result.failedIds).toEqual(ids(3));
      expect(result.lockRefused).toBe(true);
      expect(batchMock).toHaveBeenCalledTimes(1);
    });

    it('fails the rest of the chunk when it fails again for another reason', async () => {
      batchMock
        .mockResolvedValueOnce(refusal(['b0'], '2023-03-02', 'locked: b0'))
        .mockResolvedValueOnce({ error: { message: 'boom', graphQLErrors: [] } });

      const result = await classify({
        field: 'irsCode',
        code: 1,
        businessIds: ids(3),
        taxCategoryIds: [],
      });

      expect(result).toEqual({
        failedIds: ['b0', 'b1', 'b2'],
        error: 'locked: b0',
        lockRefused: true,
      });
    });

    it('gives one date for all of them when several calls are refused: the earliest', async () => {
      batchMock
        .mockResolvedValueOnce(refusal(['b1'], '2024-06-29', 'locked: b1.'))
        .mockResolvedValueOnce(saved)
        .mockResolvedValueOnce(refusal(['b25', 'b26'], '2023-03-02', 'locked: b25, b26.'))
        .mockResolvedValueOnce(saved);
      updateMock.mockResolvedValueOnce(refusal(['t1'], '2024-01-14', 'locked: t1.'));

      const result = await classify({
        field: 'sortCode',
        code: 410,
        businessIds: ids(30),
        taxCategoryIds: ['t1'],
      });

      expect(result.failedIds.toSorted()).toEqual(['b1', 'b25', 'b26', 't1']);
      expect(result.lockRefused).toBe(true);
      expect(result.error).toMatch(
        /^locked: (b1|t1)\. 3 more could not be moved for the same reason\. To move them all, reopen the ledger with 2023-03-02 as the new lock date\.$/,
      );
    });

    it('reports a failure that is not the lock as before', async () => {
      batchMock.mockResolvedValueOnce({ error: { message: 'boom', graphQLErrors: [] } });

      const result = await classify({
        field: 'irsCode',
        code: 1,
        businessIds: ids(2),
        taxCategoryIds: [],
      });

      expect(result).toEqual({ failedIds: ['b0', 'b1'], error: 'boom' });
    });
  });

  describe('sort codes', () => {
    const sortCodes = [
      { id: 'sort-code:410', key: 410 },
      { id: 'sort-code:420', key: 420 },
      { id: 'sort-code:430', key: 430 },
      { id: 'sort-code:440', key: 440 },
    ];

    it('writes the default IRS code of each, mixed with businesses and tax categories', async () => {
      batchMock.mockResolvedValue({ data: { batchUpdateBusinesses: [] } });
      updateMock.mockResolvedValue({ data: { updateTaxCategory: { __typename: 'TaxCategory' } } });
      sortMock.mockResolvedValue({ data: { updateSortCode: true } });

      const result = await classify({
        field: 'irsCode',
        code: 7110,
        businessIds: ['b1'],
        taxCategoryIds: ['t1'],
        sortCodes,
      });

      expect(result).toEqual({ failedIds: [] });
      expect(sortMock.mock.calls.map(call => call[0])).toEqual(
        sortCodes.map(sc => ({ key: sc.key, fields: { defaultIrsCode: 7110 } })),
      );
      expect(batchMock).toHaveBeenCalledTimes(1);
      expect(updateMock).toHaveBeenCalledTimes(1);
    });

    it('reports a false result, an error and a throw by id', async () => {
      sortMock
        .mockResolvedValueOnce({ data: { updateSortCode: false } })
        .mockResolvedValueOnce({ error: { message: 'boom', graphQLErrors: [] } })
        .mockRejectedValueOnce(new Error('network'))
        .mockResolvedValueOnce({ data: { updateSortCode: true } });

      const result = await classify({
        field: 'irsCode',
        code: 7110,
        businessIds: [],
        taxCategoryIds: [],
        sortCodes,
      });

      expect([...result.failedIds].sort()).toEqual([
        'sort-code:410',
        'sort-code:420',
        'sort-code:430',
      ]);
      expect(result.error).toBeTruthy();
    });

    it('fails them without a call when the field is sortCode', async () => {
      const result = await classify({
        field: 'sortCode',
        code: 410,
        businessIds: [],
        taxCategoryIds: [],
        sortCodes: sortCodes.slice(0, 2),
      });

      expect(result.failedIds).toEqual(['sort-code:410', 'sort-code:420']);
      expect(result.error).toMatch(/sort code/i);
      expect(sortMock).not.toHaveBeenCalled();
    });
  });
});
