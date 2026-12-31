import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModifyClientDialog } from '../modify-client-dialog.js';

const { insertClientMock } = vi.hoisted(() => ({
  insertClientMock: vi.fn<() => Promise<unknown>>(),
}));
vi.mock('../../../hooks/use-insert-client.js', () => ({
  useInsertClient: () => ({ fetching: false, insertClient: insertClientMock }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUSINESS_ID = '00000000-0000-4000-8000-000000000001';

describe('ModifyClientDialog', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onDone = vi.fn();

  beforeEach(async () => {
    insertClientMock.mockReset();
    onDone.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <ModifyClientDialog businessId={BUSINESS_ID} showTrigger={false} onDone={onDone} />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const form = (): HTMLFormElement | null => document.body.querySelector('[role="dialog"] form');
  const submit = (): Promise<void> =>
    act(async () => {
      form()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

  it('is done only once the client was created', async () => {
    let created!: (client: unknown) => void;
    insertClientMock.mockReturnValue(new Promise(resolve => (created = resolve)));
    await submit();
    await vi.waitFor(() => expect(insertClientMock).toHaveBeenCalledTimes(1));
    expect(onDone).not.toHaveBeenCalled();
    expect(form()).not.toBeNull();

    await act(async () => created({ id: 'client-1' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(form()).toBeNull();
  });

  it('stays open when the client could not be created', async () => {
    insertClientMock.mockResolvedValue(undefined);
    await submit();
    await vi.waitFor(() => expect(insertClientMock).toHaveBeenCalledTimes(1));
    expect(onDone).not.toHaveBeenCalled();
    expect(form()).not.toBeNull();
  });
});
