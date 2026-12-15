import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClassifyEntities } from '../../../../hooks/use-classify-entities.js';

const { batchMock, updateMock, sortMock } = vi.hoisted(() => ({
  batchMock: vi.fn(),
  updateMock: vi.fn(),
  sortMock: vi.fn(),
}));

vi.mock('urql', () => ({
  useMutation: (document: { definitions?: Array<{ name?: { value: string } }> }) => {
    const name = document.definitions?.[0]?.name?.value;
    if (name === 'UpdateSortCode') return [{}, sortMock];
    return [{}, name === 'BatchUpdateBusinesses' ? batchMock : updateMock];
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useClassifyEntities', () => {
  let container: HTMLDivElement;
  let root: Root;
  let classify: ReturnType<typeof useClassifyEntities>['classify'];

  function Harness(): ReactElement {
    // eslint-disable-next-line react-hooks/globals -- the test reads what the hook returned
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
