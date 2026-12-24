import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceRequestsList, type AdminWorkspaceRequest } from '../workspace-requests.js';

const { declineWorkspaceRequestMock } = vi.hoisted(() => ({
  declineWorkspaceRequestMock:
    vi.fn<(variables: { id: string; reason?: string | null }) => Promise<unknown>>(),
}));

vi.mock('../../../../hooks/use-decline-workspace-request.js', () => ({
  useDeclineWorkspaceRequest: () => ({
    fetching: false,
    error: undefined,
    declineWorkspaceRequest: declineWorkspaceRequestMock,
  }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const EXAMPLE: AdminWorkspaceRequest = {
  id: '00000000-0000-0000-0000-0000000000a1',
  email: 'founder@example.com',
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
  accountant: 'Dana Levi',
  note: 'We start in January',
  createdAt: '2026-12-20T10:00:00.000Z',
};

const OTHER: AdminWorkspaceRequest = {
  id: '00000000-0000-0000-0000-0000000000a2',
  email: 'owner@other.example',
  companyName: 'Other Inc.',
  companyNumber: '987654321',
  banks: 'Mercury',
  accountant: null,
  note: null,
  createdAt: '2026-12-22T10:00:00.000Z',
};

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

/** Sets a React-controlled textarea's value the way typing would. */
function typeInto(field: HTMLTextAreaElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('WorkspaceRequestsList', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function render(
    props: Partial<Parameters<typeof WorkspaceRequestsList>[0]> = {},
  ): Promise<void> {
    await act(async () => {
      root.render(
        <WorkspaceRequestsList
          requests={[EXAMPLE, OTHER]}
          fetching={false}
          onApprove={() => {}}
          onChanged={() => {}}
          {...props}
        />,
      );
      await settle();
    });
  }

  function rows(): HTMLElement[] {
    return Array.from(
      container.querySelectorAll<HTMLElement>('[data-testid="workspace-request-row"]'),
    );
  }

  // The dialog renders in a portal, so buttons are looked up in the whole document.
  function button(text: string, within: ParentNode = document.body): HTMLButtonElement {
    const found = Array.from(within.querySelectorAll('button')).find(
      candidate => candidate.textContent?.trim() === text,
    );
    if (!found) throw new Error(`No button "${text}"`);
    return found;
  }

  async function click(target: HTMLElement): Promise<void> {
    await act(async () => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
    });
  }

  it('lists each request with who asked, the company and what they wrote', async () => {
    await render();

    const [example, other] = rows().map(row => row.textContent ?? '');
    expect(rows()).toHaveLength(2);
    expect(example).toContain('Example Ltd.');
    expect(example).toContain('515555555');
    expect(example).toContain('founder@example.com');
    expect(example).toContain('Bank Hapoalim, Isracard');
    expect(example).toContain('Dana Levi');
    expect(example).toContain('We start in January');
    expect(example).toContain('20/12/2026');
    expect(other).toContain('Other Inc.');
    expect(other).toContain('—');
  });

  it('says so when no request is open', async () => {
    await render({ requests: [] });

    expect(container.textContent).toContain('No open requests.');
  });

  it('shows a failed load instead of an empty list', async () => {
    await render({ requests: [], error: { message: 'Super-admin access required' } });

    expect(container.textContent).toContain('Could not load requests');
    expect(container.textContent).toContain('Super-admin access required');
    expect(container.textContent).not.toContain('No open requests.');
  });

  it('hands the request to approve to its caller', async () => {
    const onApprove = vi.fn();
    await render({ onApprove });

    await click(button('Approve', rows()[1]));

    expect(onApprove).toHaveBeenCalledWith(OTHER);
    expect(declineWorkspaceRequestMock).not.toHaveBeenCalled();
  });

  it('declines with the reason typed, then reads the list again', async () => {
    declineWorkspaceRequestMock.mockResolvedValue({ id: EXAMPLE.id, status: 'DECLINED' });
    const onChanged = vi.fn();
    await render({ onChanged });

    await click(button('Decline', rows()[0]));
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.textContent).toContain('Example Ltd., requested by founder@example.com');
    // Nothing is declined by opening the dialog.
    expect(declineWorkspaceRequestMock).not.toHaveBeenCalled();

    await act(async () => {
      typeInto(dialog!.querySelector('textarea')!, '  Not a company we can serve yet. ');
      await settle();
    });
    await click(button('Decline request', dialog!));

    expect(declineWorkspaceRequestMock).toHaveBeenCalledWith({
      id: EXAMPLE.id,
      reason: 'Not a company we can serve yet.',
    });
    expect(onChanged).toHaveBeenCalledOnce();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('declines without a reason when none is typed', async () => {
    declineWorkspaceRequestMock.mockResolvedValue({ id: OTHER.id, status: 'DECLINED' });
    await render();

    await click(button('Decline', rows()[1]));
    await click(button('Decline request', document.body.querySelector('[role="dialog"]')!));

    expect(declineWorkspaceRequestMock).toHaveBeenCalledWith({ id: OTHER.id, reason: null });
  });

  it('keeps the dialog and the reason when declining fails', async () => {
    declineWorkspaceRequestMock.mockResolvedValue(undefined);
    const onChanged = vi.fn();
    await render({ onChanged });

    await click(button('Decline', rows()[0]));
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => {
      typeInto(dialog.querySelector('textarea')!, 'Out of scope');
      await settle();
    });
    await click(button('Decline request', dialog));

    expect(onChanged).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(
      document.body.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')?.value,
    ).toBe('Out of scope');
  });

  it('declines nothing when the dialog is cancelled', async () => {
    const onChanged = vi.fn();
    await render({ onChanged });

    await click(button('Decline', rows()[0]));
    await click(button('Cancel', document.body.querySelector('[role="dialog"]')!));

    expect(declineWorkspaceRequestMock).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });
});
