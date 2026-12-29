import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatIrsCode } from '../../../../helpers/irs-codes.js';
import { useClassificationMoves } from '../use-classification-moves.js';
import type { ClassificationEntity, ClassificationTab } from '../utils/types.js';

const { classifyMock, toastMock } = vi.hoisted(() => ({
  classifyMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('../../../../hooks/use-classify-entities.js', () => ({
  useClassifyEntities: () => ({ classify: classifyMock }),
}));
vi.mock('sonner', () => ({ toast: toastMock }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entity = (
  id: string,
  kind: ClassificationEntity['kind'],
  irsCode: number | null,
  sortCode: number | null = null,
): ClassificationEntity => ({ id, name: id, kind, isActive: true, irsCode, sortCode });

type HookResult = ReturnType<typeof useClassificationMoves>;
type Args = { entities: readonly ClassificationEntity[]; tab: ClassificationTab };

describe('useClassificationMoves', () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: HookResult;
  const refetch = vi.fn();

  function Harness({ entities, tab }: Args): ReactElement {
    result = useClassificationMoves({ entities, tab, refetch });
    return <div />;
  }

  const render = (args: Args): Promise<void> =>
    act(async () => {
      root.render(<Harness {...args} />);
    });

  beforeEach(() => {
    vi.clearAllMocks();
    classifyMock.mockResolvedValue({ failedIds: [] });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('writes nothing when every entity is already on the target code', async () => {
    const entities = [entity('b1', 'business', 7110), entity('t1', 'tax-category', 7110)];
    await render({ entities, tab: 'irs' });

    await act(async () => result.move(['b1', 't1'], 7110));

    expect(classifyMock).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(result.overrides.size).toBe(0);
  });

  it('skips personal entities and unknown ids', async () => {
    const entities = [entity('p1', 'personal', null)];
    await render({ entities, tab: 'irs' });

    await act(async () => result.move(['p1', 'nope'], 7110));

    expect(classifyMock).not.toHaveBeenCalled();
  });

  it('sends businesses and tax categories separately, to the field of the tab', async () => {
    const entities = [
      entity('b1', 'business', 1100),
      entity('b2', 'business', null),
      entity('t1', 'tax-category', null),
    ];
    await render({ entities, tab: 'irs' });

    await act(async () => result.move(['b1', 'b2', 't1'], 7110));

    expect(classifyMock).toHaveBeenCalledTimes(1);
    expect(classifyMock).toHaveBeenCalledWith({
      field: 'irsCode',
      code: 7110,
      businessIds: ['b1', 'b2'],
      taxCategoryIds: ['t1'],
    });

    classifyMock.mockClear();
    await render({ entities, tab: 'sort' });
    await act(async () => result.move(['b1', 't1'], 410));
    expect(classifyMock).toHaveBeenCalledWith({
      field: 'sortCode',
      code: 410,
      businessIds: ['b1'],
      taxCategoryIds: ['t1'],
    });
  });

  it('shows the moved entities at the target at once, and until fresh entities arrive', async () => {
    const entities = [entity('b1', 'business', 1100)];
    await render({ entities, tab: 'irs' });
    let finish: (value: { failedIds: string[] }) => void = () => {};
    classifyMock.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));

    let moving: Promise<unknown> = Promise.resolve();
    await act(async () => {
      moving = result.move(['b1'], 7110);
    });
    expect(result.overrides.get('b1')).toEqual({ irsCode: 7110 });
    expect([...result.savingIds]).toEqual(['b1']);

    await act(async () => {
      finish({ failedIds: [] });
      await moving;
    });
    expect(result.overrides.get('b1')).toEqual({ irsCode: 7110 });
    expect(result.savingIds.size).toBe(0);
    expect(refetch).toHaveBeenCalledWith({ requestPolicy: 'network-only' });

    // The refetch lands: the fresh entities carry the value, so the override goes.
    await render({ entities: [entity('b1', 'business', 7110)], tab: 'irs' });
    expect(result.overrides.size).toBe(0);
  });

  it('keeps an override when a refetch lands with stale data, and drops it with the new value', async () => {
    await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
    await act(async () => result.move(['b1'], 7110));
    expect(result.overrides.get('b1')).toEqual({ irsCode: 7110 });

    // A new array, but the entity still has its old value.
    await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
    expect(result.overrides.get('b1')).toEqual({ irsCode: 7110 });

    await render({ entities: [entity('b1', 'business', 7110)], tab: 'irs' });
    expect(result.overrides.size).toBe(0);

    // The override is gone for good: a later change of the entity is not masked.
    await render({ entities: [entity('b1', 'business', 5000)], tab: 'irs' });
    expect(result.overrides.size).toBe(0);
  });

  it('drops the override of an entity that is gone', async () => {
    await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
    await act(async () => result.move(['b1'], 7110));
    await render({ entities: [], tab: 'irs' });
    expect(result.overrides.size).toBe(0);
  });

  it('resolves with the ids that were written', async () => {
    const entities = [entity('b1', 'business', 1100), entity('t1', 'tax-category', 1100)];
    await render({ entities, tab: 'irs' });
    classifyMock.mockResolvedValueOnce({ failedIds: ['b1'], error: 'boom' });

    let outcome: { movedIds: string[] } = { movedIds: [] };
    await act(async () => {
      outcome = await result.move(['b1', 't1', 'p-unknown'], 7110);
    });
    expect(outcome.movedIds).toEqual(['t1']);

    await act(async () => {
      outcome = await result.move(['t1'], 7110);
    });
    expect(outcome.movedIds).toEqual([]);
  });

  it('does not move an entity whose write is still in flight, and says so', async () => {
    const entities = [entity('b1', 'business', 1100), entity('b2', 'business', 1100)];
    await render({ entities, tab: 'irs' });
    let finish: (value: { failedIds: string[] }) => void = () => {};
    classifyMock.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    let first: Promise<unknown> = Promise.resolve();
    await act(async () => {
      first = result.move(['b1'], 7110);
    });

    let outcome: { movedIds: string[] } = { movedIds: [] };
    await act(async () => {
      outcome = await result.move(['b1', 'b2'], 5000);
    });
    expect(outcome.movedIds).toEqual(['b2']);
    expect(classifyMock).toHaveBeenLastCalledWith({
      field: 'irsCode',
      code: 5000,
      businessIds: ['b2'],
      taxCategoryIds: [],
    });
    expect(toastMock.success.mock.calls[0]?.[1]).toMatchObject({
      description: '1 entity still saving, not moved.',
    });

    await act(async () => {
      finish({ failedIds: [] });
      await first;
    });

    // Only the busy entity: nothing is written, and the toast says why.
    let busy: Promise<unknown> = Promise.resolve();
    classifyMock.mockClear();
    classifyMock.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
    await act(async () => {
      busy = result.move(['b1'], 4000);
    });
    await act(async () => {
      await result.move(['b1'], 3000);
    });
    expect(classifyMock).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith('1 entity still saving, not moved.');
    await act(async () => {
      finish({ failedIds: [] });
      await busy;
    });
  });

  it('puts the entities back and reports the failure when a write fails', async () => {
    const entities = [entity('b1', 'business', 1100), entity('t1', 'tax-category', 1100)];
    await render({ entities, tab: 'irs' });
    classifyMock.mockResolvedValueOnce({ failedIds: ['b1'], error: 'boom' });

    await act(async () => result.move(['b1', 't1'], 7110));

    expect(result.overrides.get('b1')).toBeUndefined();
    expect(result.overrides.get('t1')).toEqual({ irsCode: 7110 });
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error.mock.calls[0]?.[0]).toBe('Could not move 1 of 2 entities');
    // The one that went through is still reported.
    expect(toastMock.success.mock.calls[0]?.[0]).toBe(`Moved 1 entity to ${formatIrsCode(7110)}`);
  });

  it('keeps the ledger lock’s refusal on screen until it is closed', async () => {
    const entities = [entity('b1', 'business', 1100), entity('t1', 'tax-category', 1100)];
    await render({ entities, tab: 'irs' });
    classifyMock.mockResolvedValueOnce({
      failedIds: ['b1'],
      error: 'Business "Acme" is used by ledger records in the locked period',
      lockRefused: true,
    });

    await act(async () => result.move(['b1', 't1'], 7110));

    expect(toastMock.error.mock.calls[0]).toEqual([
      'Could not move 1 of 2 entities',
      {
        description: 'Business "Acme" is used by ledger records in the locked period',
        duration: Infinity,
        closeButton: true,
      },
    ]);
    expect(toastMock.success.mock.calls[0]?.[0]).toBe(`Moved 1 entity to ${formatIrsCode(7110)}`);
  });

  it('offers to apply a refused move from the first open tax year, and writes it with that year', async () => {
    await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
    classifyMock.mockResolvedValueOnce({
      failedIds: ['b1'],
      error: 'refused',
      lockRefused: true,
      earliestFromYear: 2025,
    });

    await act(async () => result.move(['b1'], 7110));

    const action = toastMock.error.mock.calls[0]?.[1]?.action;
    expect(action?.label).toBe('Apply from 2025 on');

    classifyMock.mockResolvedValueOnce({ failedIds: [] });
    await act(async () => action.onClick());

    expect(classifyMock).toHaveBeenLastCalledWith({
      field: 'irsCode',
      code: 7110,
      businessIds: ['b1'],
      taxCategoryIds: [],
      fromYear: 2025,
    });
    expect(toastMock.success.mock.calls[0]?.[0]).toBe(
      'Moved 1 entity from 2025 on; earlier years stay as they were reported',
    );
  });

  it('reverts everything, shows no success and still refetches when all writes fail', async () => {
    await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
    classifyMock.mockResolvedValueOnce({ failedIds: ['b1'], error: 'boom' });

    await act(async () => result.move(['b1'], 7110));

    expect(result.overrides.size).toBe(0);
    expect(result.savingIds.size).toBe(0);
    expect(toastMock.success).not.toHaveBeenCalled();
    // The server may have written part of a failed batch: the screen reloads to see.
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
  });

  describe('undo', () => {
    const successOptions = (): { action?: { label: string; onClick: () => void } } =>
      toastMock.success.mock.calls[0]?.[1] ?? {};

    it('is offered when every moved entity had its own previous value', async () => {
      const entities = [
        entity('b1', 'business', 1100),
        entity('b2', 'business', 1100),
        entity('t1', 'tax-category', 3000),
      ];
      await render({ entities, tab: 'irs' });

      await act(async () => result.move(['b1', 'b2', 't1'], 7110));
      const action = successOptions().action;
      expect(action?.label).toBe('Undo');

      classifyMock.mockClear();
      await act(async () => action?.onClick());

      // One write per previous value.
      expect(classifyMock).toHaveBeenCalledTimes(2);
      expect(classifyMock).toHaveBeenCalledWith({
        field: 'irsCode',
        code: 1100,
        businessIds: ['b1', 'b2'],
        taxCategoryIds: [],
      });
      expect(classifyMock).toHaveBeenCalledWith({
        field: 'irsCode',
        code: 3000,
        businessIds: [],
        taxCategoryIds: ['t1'],
      });
      expect(refetch).toHaveBeenCalledTimes(2);
    });

    it('does not refetch after the screen is gone', async () => {
      await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
      await act(async () => result.move(['b1'], 7110));
      const action = successOptions().action;
      expect(refetch).toHaveBeenCalledTimes(1);

      await act(async () => root.unmount());
      root = createRoot(container);
      await act(async () => action?.onClick());

      expect(classifyMock).toHaveBeenCalledTimes(2);
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('goes back to the value the screen showed, not an older loaded one', async () => {
      await render({ entities: [entity('b1', 'business', 1100)], tab: 'irs' });
      await act(async () => result.move(['b1'], 7110));
      toastMock.success.mockClear();
      // The refetch has not landed: the second move starts from the settled override.
      await act(async () => result.move(['b1'], 5000));
      classifyMock.mockClear();
      await act(async () => successOptions().action?.onClick());
      expect(classifyMock).toHaveBeenCalledWith({
        field: 'irsCode',
        code: 7110,
        businessIds: ['b1'],
        taxCategoryIds: [],
      });
    });

    it('is not offered when a moved entity had no value of its own', async () => {
      const entities = [entity('b1', 'business', 1100), entity('b2', 'business', null)];
      await render({ entities, tab: 'irs' });

      await act(async () => result.move(['b1', 'b2'], 7110));

      expect(toastMock.success).toHaveBeenCalledTimes(1);
      expect(successOptions().action).toBeUndefined();
    });
  });

  describe("a code the server does not store, because it is the sort code's default", () => {
    it('says that nothing changed for an entity that already followed it', async () => {
      const entities = [entity('b1', 'business', null, 300)];
      await render({ entities, tab: 'irs' });
      classifyMock.mockResolvedValue({ failedIds: [], inheritingIds: ['b1'] });

      let answer: { movedIds: string[] } | undefined;
      await act(async () => {
        answer = await result.move(['b1'], 7110);
      });

      expect(toastMock.success).not.toHaveBeenCalled();
      expect(toastMock.info.mock.calls[0]?.[0]).toBe(
        `Nothing to change for 1 entity: ${formatIrsCode(7110)} is already the sort code's default`,
      );
      expect(answer).toEqual({ movedIds: ['b1'] });
      // nothing waits for the loaded entity to get a code it never will
      expect(result.overrides.size).toBe(0);
    });

    it('says that an entity with a code of its own now follows, and offers Undo for it alone', async () => {
      const entities = [entity('b1', 'business', 1100, 300), entity('b2', 'business', null, 300)];
      await render({ entities, tab: 'irs' });
      classifyMock.mockResolvedValue({ failedIds: [], inheritingIds: ['b1', 'b2'] });

      await act(async () => result.move(['b1', 'b2'], 7110));

      const [title, options] = toastMock.success.mock.calls[0] as [
        string,
        { description?: string; action?: { onClick: () => void } },
      ];
      expect(title).toBe(`Moved 1 entity to ${formatIrsCode(7110)}`);
      expect(options.description).toMatch(/follows its sort code/);
      expect(toastMock.info).toHaveBeenCalledTimes(1);

      // shown at the target until the entity is loaded without its old code
      expect(result.overrides.get('b1')).toEqual({ irsCode: 7110 });
      await render({ entities: [entity('b1', 'business', null, 300)], tab: 'irs' });
      expect(result.overrides.size).toBe(0);

      classifyMock.mockClear();
      classifyMock.mockResolvedValue({ failedIds: [] });
      await act(async () => options.action!.onClick());
      expect(classifyMock).toHaveBeenCalledTimes(1);
      expect(classifyMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: 1100, businessIds: ['b1'] }),
      );
    });
  });

  it('says that the inherited IRS code follows a sort code move', async () => {
    const entities = [entity('b1', 'business', null, 300), entity('b2', 'business', 1100, 300)];
    await render({ entities, tab: 'sort' });

    await act(async () => result.move(['b1', 'b2'], 410));

    expect(toastMock.success.mock.calls[0]?.[0]).toBe('Moved 2 entities to 410');
    expect(toastMock.success.mock.calls[0]?.[1]).toMatchObject({
      description: 'Their inherited IRS code changes with the sort code.',
    });
  });

  it('moves a sort-code item through classify as sortCodes, with item wording and a note', async () => {
    const sortItem = entity('sort-code:410', 'sort-code', 1100, 410);
    await render({ entities: [sortItem, entity('b1', 'business', null, 410)], tab: 'irs' });

    await act(async () => result.move(['sort-code:410'], 7110));

    expect(classifyMock).toHaveBeenCalledWith({
      field: 'irsCode',
      code: 7110,
      businessIds: [],
      taxCategoryIds: [],
      sortCodes: [{ id: 'sort-code:410', key: 410 }],
    });
    expect(result.overrides.get('sort-code:410')).toEqual({ irsCode: 7110 });
    const [title, options] = toastMock.success.mock.calls[0] as [
      string,
      { description?: string; action?: unknown },
    ];
    expect(title).toBe(`Moved 1 item to ${formatIrsCode(7110)}`);
    expect(options.description).toMatch(/follow them/);
    expect(options.action).toBeDefined();
  });

  it('offers no Undo for a sort code without a default', async () => {
    await render({ entities: [entity('sort-code:420', 'sort-code', null, 420)], tab: 'irs' });
    await act(async () => result.move(['sort-code:420'], 7110));
    const [, options] = toastMock.success.mock.calls[0] as [string, { action?: unknown }];
    expect(options.action).toBeUndefined();
  });

  it('drops the override of a sort-code item whose write failed', async () => {
    const entities = [
      entity('sort-code:410', 'sort-code', 1100, 410),
      entity('b1', 'business', null, 410),
    ];
    await render({ entities, tab: 'irs' });
    classifyMock.mockResolvedValueOnce({ failedIds: ['sort-code:410'], error: 'boom' });

    await act(async () => result.move(['sort-code:410'], 7110));

    expect(result.overrides.size).toBe(0);
    expect(result.savingIds.size).toBe(0);
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('undoes a sort-code move by writing the old default back', async () => {
    await render({ entities: [entity('sort-code:410', 'sort-code', 1100, 410)], tab: 'irs' });
    await act(async () => result.move(['sort-code:410'], 7110));
    const [, options] = toastMock.success.mock.calls[0] as [
      string,
      { action?: { onClick: () => void } },
    ];
    classifyMock.mockClear();

    await act(async () => options.action?.onClick());

    expect(classifyMock).toHaveBeenCalledWith({
      field: 'irsCode',
      code: 1100,
      businessIds: [],
      taxCategoryIds: [],
      sortCodes: [{ id: 'sort-code:410', key: 410 }],
    });
  });

  it('keeps a sort-code override on stale data and drops it with the new default', async () => {
    await render({ entities: [entity('sort-code:410', 'sort-code', 1100, 410)], tab: 'irs' });
    await act(async () => result.move(['sort-code:410'], 7110));
    expect(result.overrides.get('sort-code:410')).toEqual({ irsCode: 7110 });

    await render({ entities: [entity('sort-code:410', 'sort-code', 1100, 410)], tab: 'irs' });
    expect(result.overrides.get('sort-code:410')).toEqual({ irsCode: 7110 });

    await render({ entities: [entity('sort-code:410', 'sort-code', 7110, 410)], tab: 'irs' });
    expect(result.overrides.size).toBe(0);
  });
});
