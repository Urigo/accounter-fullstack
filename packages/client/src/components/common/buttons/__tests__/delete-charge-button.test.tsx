import { act } from 'react';
import { GraphQLError } from 'graphql';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombinedError } from 'urql';
import { DeleteChargeButton } from '../delete-charge-button.js';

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

const CHARGE_ID = 'charge-1';

type Discussion = { id: string; isOpen: boolean; onCharge: { id: string } | null };

/** A discussion on the charge itself, or (`onCharge` null) on one of its items. */
const discussion = (id: string, isOpen = false, own = true): Discussion => ({
  id,
  isOpen,
  onCharge: own ? { id: CHARGE_ID } : null,
});

function countsDiscussions(discussions: Discussion[]): void {
  useQueryMock.mockReturnValue([
    { data: { charge: { id: CHARGE_ID, discussions } }, fetching: false, error: undefined },
  ]);
}

/** The server's refusal of a delete whose `discussionsToDelete` is not the actual number. */
const refusedWith = (discussions: number) => ({
  error: new CombinedError({
    graphQLErrors: [
      new GraphQLError(`Not deleted: charge has ${discussions} discussions of its own.`, {
        extensions: { code: 'DISCUSSIONS_TO_DELETE_MISMATCH', discussions },
      }),
    ],
  }),
});

let root: Root | null = null;

async function render(props: { onDeleted?: () => void; onFailed?: () => void } = {}): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<DeleteChargeButton chargeId={CHARGE_ID} {...props} />);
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

describe('DeleteChargeButton', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = '';
  });

  it('says nothing of discussions and sends 0 when the charge has none', async () => {
    countsDiscussions([]);
    const mutate = vi.fn().mockResolvedValue({ data: { deleteCharge: true } });
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    const onDeleted = vi.fn();
    await render({ onDeleted });

    await click('Delete charge');
    expect(dialogText()).toContain('Are you sure you want to delete this charge?');
    expect(dialogText()).not.toContain('discussion');
    // the count is read only once the dialog is open
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { chargeId: CHARGE_ID }, pause: false }),
    );

    await click('Confirm');
    expect(mutate).toHaveBeenCalledWith({ chargeId: CHARGE_ID, discussionsToDelete: 0 }, undefined);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });

  it("shows how many of the charge's own discussions go, and sends that number", async () => {
    // the third is on one of its items: the delete does not take it
    countsDiscussions([discussion('d1'), discussion('d2', true), discussion('d3', true, false)]);
    const mutate = vi.fn().mockResolvedValue({ data: { deleteCharge: true } });
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    await render();

    await click('Delete charge');
    expect(dialogText()).toContain(
      'Its 2 discussions (1 open issue) will be deleted with it, with all their messages.',
    );

    await click('Confirm');
    expect(mutate).toHaveBeenCalledWith({ chargeId: CHARGE_ID, discussionsToDelete: 2 }, undefined);
  });

  it('holds Confirm back while the discussions are being counted', async () => {
    useQueryMock.mockReturnValue([{ data: undefined, fetching: true, error: undefined }]);
    useMutationMock.mockReturnValue([{ fetching: false }, vi.fn()]);
    await render();

    await click('Delete charge');
    expect(button('Confirm').disabled).toBe(true);
  });

  it('shows the new number when the server refuses with one, and asks again', async () => {
    countsDiscussions([discussion('d1')]);
    const mutate = vi
      .fn()
      .mockResolvedValueOnce(refusedWith(3))
      .mockResolvedValueOnce({ data: { deleteCharge: true } });
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
    const onDeleted = vi.fn();
    const onFailed = vi.fn();
    await render({ onDeleted, onFailed });

    await click('Delete charge');
    await click('Confirm');

    expect(mutate).toHaveBeenLastCalledWith(
      { chargeId: CHARGE_ID, discussionsToDelete: 1 },
      undefined,
    );
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(dialogText()).toContain(
      'Its discussions changed meanwhile: it now has 3 discussions, which will be deleted with it',
    );

    await click('Confirm');
    expect(mutate).toHaveBeenLastCalledWith(
      { chargeId: CHARGE_ID, discussionsToDelete: 3 },
      undefined,
    );
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});
