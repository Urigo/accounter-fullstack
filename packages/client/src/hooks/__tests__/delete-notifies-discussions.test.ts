import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onDiscussionsChanged } from '../../components/charges/discussions/discussion-changes.js';
import { useDeleteCharge } from '../use-delete-charge.js';
import { useDeleteDocument } from '../use-delete-document.js';

const { toastMock, useMutationMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  }),
  useMutationMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: useMutationMock,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const CHARGE_ID = '0193a1b2-0000-7000-8000-0000000000c1';
const DOCUMENT_ID = '0193a1b2-0000-7000-8000-0000000000a1';

const mismatch = {
  graphQLErrors: [
    { extensions: { code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions: 2 }, message: 'refused' },
  ],
  message: 'refused',
};

let root: Root | null = null;

async function renderHook<T>(useHook: () => T, mutate: ReturnType<typeof vi.fn>): Promise<() => T> {
  useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
  let latest: T | undefined;
  function Harness(): null {
    latest = useHook();
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(Harness));
  });
  return () => latest as T;
}

describe('a delete that removes discussions tells the open-issues counts to read again', () => {
  const heard = vi.fn();
  let stop: () => void = () => undefined;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stop = onDiscussionsChanged(heard);
  });

  afterEach(() => {
    stop();
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  const deletedDocument = { data: { deleteDocument: { success: true, deletedChargeId: null } } };

  it('after a charge is deleted with its discussions', async () => {
    const hook = await renderHook(
      useDeleteCharge,
      vi.fn().mockResolvedValue({ data: { deleteCharge: true } }),
    );
    await act(async () => {
      await hook().deleteCharge({ chargeId: CHARGE_ID, discussionsToDelete: 2 });
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('not after a charge with no discussions is deleted: no count changed', async () => {
    const hook = await renderHook(
      useDeleteCharge,
      vi.fn().mockResolvedValue({ data: { deleteCharge: true } }),
    );
    await act(async () => {
      await hook().deleteCharge({ chargeId: CHARGE_ID });
      await hook().deleteCharge({ chargeId: CHARGE_ID, discussionsToDelete: 0 });
    });
    expect(heard).not.toHaveBeenCalled();
  });

  it('not when the charge delete is refused for its discussions', async () => {
    const hook = await renderHook(
      useDeleteCharge,
      vi.fn().mockResolvedValue({ data: undefined, error: mismatch }),
    );
    await act(async () => {
      await hook().deleteCharge({ chargeId: CHARGE_ID, discussionsToDelete: 1 });
    });
    expect(heard).not.toHaveBeenCalled();
  });

  it('after a document with no charge is deleted with its discussions', async () => {
    const hook = await renderHook(useDeleteDocument, vi.fn().mockResolvedValue(deletedDocument));
    await act(async () => {
      await hook().deleteDocument({ documentId: DOCUMENT_ID, discussionsToDelete: 1 });
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('not after a document that took no discussions is deleted (they moved to its charge)', async () => {
    const hook = await renderHook(useDeleteDocument, vi.fn().mockResolvedValue(deletedDocument));
    await act(async () => {
      await hook().deleteDocument({ documentId: DOCUMENT_ID });
    });
    expect(heard).not.toHaveBeenCalled();
  });

  it('once after a batch in which a deleted document took discussions', async () => {
    const hook = await renderHook(
      useDeleteDocument,
      vi
        .fn()
        .mockResolvedValueOnce(deletedDocument)
        .mockResolvedValueOnce(deletedDocument)
        .mockResolvedValueOnce({ data: undefined, error: mismatch }),
    );
    await act(async () => {
      await hook().batchDeleteDocuments([
        { documentId: DOCUMENT_ID, discussionsToDelete: 1 },
        { documentId: CHARGE_ID, discussionsToDelete: 2 },
        { documentId: 'refused', discussionsToDelete: 0 },
      ]);
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('not after a batch whose deleted documents took no discussions', async () => {
    const hook = await renderHook(
      useDeleteDocument,
      vi.fn().mockResolvedValueOnce(deletedDocument).mockResolvedValueOnce(deletedDocument),
    );
    await act(async () => {
      await hook().batchDeleteDocuments([
        { documentId: DOCUMENT_ID },
        { documentId: CHARGE_ID, discussionsToDelete: 0 },
      ]);
    });
    expect(heard).not.toHaveBeenCalled();
  });

  it('not after a batch in which only a document with discussions was refused', async () => {
    const hook = await renderHook(
      useDeleteDocument,
      vi
        .fn()
        .mockResolvedValueOnce(deletedDocument)
        .mockResolvedValueOnce({ data: undefined, error: mismatch }),
    );
    await act(async () => {
      await hook().batchDeleteDocuments([
        { documentId: DOCUMENT_ID, discussionsToDelete: 0 },
        { documentId: CHARGE_ID, discussionsToDelete: 1 },
      ]);
    });
    expect(heard).not.toHaveBeenCalled();
  });
});
