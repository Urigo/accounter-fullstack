import { act, type ReactElement, type ReactNode } from 'react';
import { GraphQLError } from 'graphql';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombinedError } from 'urql';
import type { AnyTable } from '@/lib/table-features.js';
import type { DocumentsTableRowType } from '../columns.js';
import { DocumentsBatchActionsMenu } from '../documents-batch-actions-menu.js';

const { toastMock, useMutationMock, useQueryMock } = vi.hoisted(() => ({
  toastMock: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  }),
  useMutationMock: vi.fn(),
  useQueryMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: useMutationMock,
}));
vi.mock('../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));
// The menu's own behaviour is Radix's; here only what its items do matters.
vi.mock('../../ui/dropdown-menu.js', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DropdownMenuTrigger: (): null => null,
  DropdownMenuContent: ({ children }: { children: ReactNode }): ReactElement => <>{children}</>,
  DropdownMenuItem: ({
    children,
    disabled,
    onSelect,
  }: {
    children: ReactNode;
    disabled?: boolean;
    onSelect?: () => void;
  }): ReactElement => (
    <button type="button" disabled={disabled} onClick={() => onSelect?.()}>
      {children}
    </button>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Counted = { id: string; chargeId: string | null; total: number; open?: number };

function countsDiscussions(documents: Counted[]): void {
  useQueryMock.mockReturnValue([
    {
      data: {
        documentsByIds: documents.map(({ id, chargeId, total, open = 0 }) => ({
          id,
          charge: chargeId ? { id: chargeId } : null,
          discussionSummary: { total, open },
        })),
      },
      fetching: false,
      error: undefined,
    },
  ]);
}

const deleted = {
  data: { deleteDocument: { success: true, chargeId: null, deletedChargeId: null } },
};

/** The server's refusal of a delete whose `discussionsToDelete` is not the actual number. */
const refusedWith = (discussions: number) => ({
  error: new CombinedError({
    graphQLErrors: [
      new GraphQLError(`Not deleted: document has ${discussions} discussions of its own.`, {
        extensions: { code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions },
      }),
    ],
  }),
});

let root: Root | null = null;

/** Renders the menu over a table with `ids` selected. */
async function render(ids: string[]) {
  const onUpdate = vi.fn();
  let selected = ids;
  const table = {
    getSelectedRowModel: () => ({ rows: selected.map(id => ({ original: { id, onUpdate } })) }),
    // The selection is React state in the real table: a change shows on the next render, not at once.
    resetRowSelection: vi.fn(() => {
      queueMicrotask(() => {
        selected = [];
      });
    }),
    setRowSelection: vi.fn((selection: Record<string, boolean>) => {
      queueMicrotask(() => {
        selected = Object.keys(selection);
      });
    }),
  };
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(
      <DocumentsBatchActionsMenu table={table as unknown as AnyTable<DocumentsTableRowType>} />,
    );
  });
  return { table, onUpdate };
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(b => b.textContent === name);
  if (!found) {
    throw new Error(`No button "${name}"`);
  }
  return found;
}

async function click(name: string): Promise<void> {
  await act(async () => {
    button(name).click();
  });
}

const dialogText = (): string => document.querySelector('[role="dialog"]')?.textContent ?? '';

describe('DocumentsBatchActionsMenu delete', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('says nothing of discussions when the documents have none, and sends 0 for those with no charge', async () => {
    countsDiscussions([
      { id: 'doc-a', chargeId: null, total: 0 },
      { id: 'doc-b', chargeId: 'charge-1', total: 0 },
    ]);
    const mutate = vi.fn().mockResolvedValue(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    await render(['doc-a', 'doc-b']);

    await click('Delete');
    expect(dialogText()).toContain('Are you sure you want to delete 2 selected documents?');
    expect(dialogText()).not.toContain('discussion');
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { documentIds: ['doc-a', 'doc-b'] }, pause: false }),
    );

    await click('Confirm');
    expect(mutate.mock.calls).toEqual([
      [{ documentId: 'doc-a', discussionsToDelete: 0 }],
      [{ documentId: 'doc-b', discussionsToDelete: undefined }],
    ]);
  });

  it('shows how many discussions go and how many move, and sends each document its own number', async () => {
    countsDiscussions([
      { id: 'doc-a', chargeId: null, total: 2, open: 1 },
      { id: 'doc-b', chargeId: 'charge-1', total: 1 },
      { id: 'doc-c', chargeId: null, total: 1 },
    ]);
    const mutate = vi.fn().mockResolvedValue(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    await render(['doc-a', 'doc-b', 'doc-c']);

    await click('Delete');
    expect(dialogText()).toContain(
      'The 3 discussions (1 open issue) of the documents with no charge will be deleted with them, with all their messages.',
    );
    expect(dialogText()).toContain(
      'The 1 discussion of the documents on a charge will move to their charges.',
    );

    await click('Confirm');
    expect(mutate.mock.calls).toEqual([
      [{ documentId: 'doc-a', discussionsToDelete: 2 }],
      [{ documentId: 'doc-b', discussionsToDelete: undefined }],
      [{ documentId: 'doc-c', discussionsToDelete: 1 }],
    ]);
  });

  it('asks again, with the new number, for the documents the server refused', async () => {
    countsDiscussions([
      { id: 'doc-a', chargeId: null, total: 1 },
      { id: 'doc-b', chargeId: null, total: 0 },
    ]);
    const mutate = vi
      .fn()
      .mockResolvedValueOnce(refusedWith(4))
      .mockResolvedValueOnce(deleted)
      .mockResolvedValueOnce(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    const { table, onUpdate } = await render(['doc-a', 'doc-b']);

    await click('Delete');
    await click('Confirm');

    // the deleted one leaves the selection, the refused one stays; it is not reported as failed
    expect(table.setRowSelection).toHaveBeenCalledWith({ 'doc-a': true });
    expect(table.resetRowSelection).not.toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(dialogText()).toContain('Delete the 1 remaining document?');
    expect(dialogText()).toContain(
      'Its discussions changed meanwhile: it now has 4 discussions, which will be deleted with it, with all their messages.',
    );

    await click('Confirm');
    expect(mutate).toHaveBeenLastCalledWith({ documentId: 'doc-a', discussionsToDelete: 4 });
    expect(mutate).toHaveBeenCalledTimes(3);
    expect(table.resetRowSelection).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });
});
