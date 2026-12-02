import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEntityScreenRefresh } from '../use-entity-screen-refresh.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { revalidateMock } = vi.hoisted(() => ({ revalidateMock: vi.fn() }));

vi.mock('react-router-dom', () => ({
  useRevalidator: () => ({ revalidate: revalidateMock, state: 'idle' }),
}));

describe('useEntityScreenRefresh', () => {
  let container: HTMLDivElement;
  let root: Root;
  let refresh: () => Promise<void>;
  const refetchMock = vi.fn();

  function Probe({ hasLoaderData }: { hasLoaderData: boolean }): null {
    refresh = useEntityScreenRefresh({ hasLoaderData, refetch: refetchMock });
    return null;
  }

  const render = (hasLoaderData: boolean): void =>
    act(() => root.render(<Probe hasLoaderData={hasLoaderData} />));

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    revalidateMock.mockReset().mockResolvedValue(undefined);
    refetchMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('re-runs the route loaders when the screen shows loader data', async () => {
    render(true);

    await refresh();

    expect(revalidateMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).not.toHaveBeenCalled();
  });

  it('waits for the loaders to finish', async () => {
    let finish!: () => void;
    revalidateMock.mockReturnValue(new Promise<void>(resolve => (finish = resolve)));
    render(true);

    let settled = false;
    const refreshing = refresh().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);

    finish();
    await refreshing;
    expect(settled).toBe(true);
  });

  it('refetches through urql, skipping its cache, when there is no loader data', async () => {
    render(false);

    await refresh();

    expect(refetchMock).toHaveBeenCalledExactlyOnceWith({ requestPolicy: 'network-only' });
    expect(revalidateMock).not.toHaveBeenCalled();
  });
});
