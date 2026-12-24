import { act } from 'react';
import { GraphQLError } from 'graphql';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombinedError } from 'urql';
import { DeleteDocumentButton } from '../delete-document-button.js';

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
vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useMutation: useMutationMock,
}));
vi.mock('../../../../relay/form-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFormQuery: (await import('../../../../relay/testing.js')).mockedFormQuery(useQueryMock),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const DOCUMENT_ID = 'document-1';

function countsDiscussions(chargeId: string | null, total: number, open = 0): void {
  useQueryMock.mockReturnValue([
    {
      data: {
        documentById: {
          id: DOCUMENT_ID,
          charge: chargeId ? { id: chargeId } : null,
          discussionSummary: { total, open },
        },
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

async function render(onChange = vi.fn()): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<DeleteDocumentButton documentId={DOCUMENT_ID} onChange={onChange} />);
  });
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(
    b => b.textContent === name || b.getAttribute('aria-label') === name,
  );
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

describe('DeleteDocumentButton', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('says nothing of discussions and sends 0 when a document with no charge has none', async () => {
    countsDiscussions(null, 0);
    const mutate = vi.fn().mockResolvedValue(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    const onChange = vi.fn();
    await render(onChange);

    await click('Delete document');
    expect(dialogText()).toContain('Are you sure you want to delete this document?');
    expect(dialogText()).not.toContain('discussion');
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { documentId: DOCUMENT_ID }, pause: false }),
    );

    await click('Confirm');
    expect(mutate).toHaveBeenCalledWith(
      { documentId: DOCUMENT_ID, discussionsToDelete: 0 },
      undefined,
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('shows how many discussions go with a document that has no charge, and sends that number', async () => {
    countsDiscussions(null, 2, 1);
    const mutate = vi.fn().mockResolvedValue(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    await render();

    await click('Delete document');
    expect(dialogText()).toContain(
      'Its 2 discussions (1 open issue) will be deleted with it, with all their messages.',
    );

    await click('Confirm');
    expect(mutate).toHaveBeenCalledWith(
      { documentId: DOCUMENT_ID, discussionsToDelete: 2 },
      undefined,
    );
  });

  it("says a charged document's discussions move to its charge, and sends no number", async () => {
    countsDiscussions('charge-1', 1);
    const mutate = vi.fn().mockResolvedValue(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    await render();

    await click('Delete document');
    expect(dialogText()).toContain('Its 1 discussion will move to its charge.');

    await click('Confirm');
    expect(mutate).toHaveBeenCalledWith(
      { documentId: DOCUMENT_ID, discussionsToDelete: undefined },
      undefined,
    );
  });

  it('shows the new number when the server refuses with one, and asks again', async () => {
    countsDiscussions(null, 1);
    const mutate = vi.fn().mockResolvedValueOnce(refusedWith(2)).mockResolvedValueOnce(deleted);
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    const onChange = vi.fn();
    await render(onChange);

    await click('Delete document');
    await click('Confirm');

    expect(onChange).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(dialogText()).toContain(
      'Its discussions changed meanwhile: it now has 2 discussions, which will be deleted with it',
    );

    await click('Confirm');
    expect(mutate).toHaveBeenLastCalledWith(
      { documentId: DOCUMENT_ID, discussionsToDelete: 2 },
      undefined,
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
