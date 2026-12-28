import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceRequestSection, type WorkspaceRequestView } from '../workspace-request.js';

const { requestWorkspaceMock } = vi.hoisted(() => ({
  requestWorkspaceMock: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock('../../../hooks/use-request-workspace.js', () => ({
  useRequestWorkspace: () => ({
    fetching: false,
    error: undefined,
    requestWorkspace: requestWorkspaceMock,
  }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const PENDING: WorkspaceRequestView = {
  id: 'request-1',
  email: 'new@example.com',
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
  accountant: 'Dana Levi, dana@example.com',
  note: null,
  status: 'PENDING',
  declineReason: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  businessId: null,
};

/** Sets a React-controlled field's value the way typing would. */
function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

async function settle(): Promise<void> {
  // react-hook-form validates and submits asynchronously.
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

describe('WorkspaceRequestSection', () => {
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
    request: WorkspaceRequestView | null,
    onSent: (request: WorkspaceRequestView) => void = () => {},
  ): Promise<void> {
    await act(async () => {
      root.render(
        <WorkspaceRequestSection request={request} email="new@example.com" onSent={onSent} />,
      );
      await settle();
    });
  }

  function field(name: string): HTMLInputElement | HTMLTextAreaElement {
    const found = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[name="${name}"]`,
    );
    if (!found) throw new Error(`No field named ${name}`);
    return found;
  }

  function button(text: string): HTMLButtonElement {
    const found = Array.from(container.querySelectorAll('button')).find(
      candidate => candidate.textContent?.trim() === text,
    );
    if (!found) throw new Error(`No button "${text}"`);
    return found;
  }

  async function fill(values: Record<string, string>): Promise<void> {
    await act(async () => {
      for (const [name, value] of Object.entries(values)) {
        typeInto(field(name), value);
      }
      await settle();
    });
  }

  async function submit(): Promise<void> {
    await act(async () => {
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await settle();
    });
  }

  it('asks for the company, never for an email, and sends what was typed', async () => {
    requestWorkspaceMock.mockResolvedValue(PENDING);
    const onSent = vi.fn();
    await render(null, onSent);

    // The address is the one the person signed in with: shown, not asked for.
    expect(container.querySelector('input[type="email"]')).toBeNull();
    expect(container.textContent).toContain('We will invite new@example.com');
    // Writing to us stays possible.
    expect(container.textContent).toContain('Or write to hello@accounter.tax');

    await fill({
      companyName: '  Example Ltd. ',
      companyNumber: ' 515555555 ',
      banks: 'Bank Hapoalim, Isracard',
      accountant: '',
      note: ' We start in January ',
    });
    await submit();

    expect(requestWorkspaceMock).toHaveBeenCalledWith({
      companyName: 'Example Ltd.',
      companyNumber: '515555555',
      banks: 'Bank Hapoalim, Isracard',
      accountant: null,
      note: 'We start in January',
    });
    expect(onSent).toHaveBeenCalledWith(PENDING);
  });

  it('does not send a request without the company details', async () => {
    await render(null);

    await fill({ companyName: '   ', note: 'x'.repeat(2001) });
    await submit();

    expect(requestWorkspaceMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Company name is required');
    expect(container.textContent).toContain('Company number is required');
    expect(container.textContent).toContain('Tell us which banks and cards the company uses');
    expect(container.textContent).toContain('Keep it to 2000 characters');
  });

  it('keeps the form, with what was typed, when sending fails', async () => {
    requestWorkspaceMock.mockResolvedValue(undefined);
    const onSent = vi.fn();
    await render(null, onSent);

    await fill({ companyName: 'Example Ltd.', companyNumber: '515555555', banks: 'Leumi' });
    await submit();

    expect(requestWorkspaceMock).toHaveBeenCalledOnce();
    expect(onSent).not.toHaveBeenCalled();
    expect(field('companyName').value).toBe('Example Ltd.');
  });

  it('shows an open request as received, with what was sent, instead of the form', async () => {
    await render(PENDING);

    expect(container.querySelector('form')).toBeNull();
    const received = container.querySelector('[data-testid="workspace-request-received"]');
    expect(received?.textContent).toContain('Request received');
    const details = container.querySelector('[data-testid="workspace-request-details"]');
    expect(details?.textContent).toContain('Example Ltd.');
    expect(details?.textContent).toContain('515555555');
    expect(details?.textContent).toContain('Bank Hapoalim, Isracard');
    expect(details?.textContent).toContain('Dana Levi, dana@example.com');
    expect(details?.textContent).toContain('new@example.com');
    expect(details?.textContent).toMatch(/December 20, 2026|20 December 2026/);
    // An empty note is left out, not shown as an empty row.
    expect(details?.textContent).not.toContain('Anything else');
  });

  it('edits an open request, which sends it again from what was stored', async () => {
    const updated = { ...PENDING, banks: 'Bank Leumi' };
    requestWorkspaceMock.mockResolvedValue(updated);
    const onSent = vi.fn();
    await render(PENDING, onSent);

    await act(async () => {
      button('Edit request').click();
      await settle();
    });
    expect(field('companyName').value).toBe('Example Ltd.');
    expect(field('accountant').value).toBe('Dana Levi, dana@example.com');

    await fill({ banks: 'Bank Leumi' });
    await submit();

    expect(requestWorkspaceMock).toHaveBeenCalledWith({
      companyName: 'Example Ltd.',
      companyNumber: '515555555',
      banks: 'Bank Leumi',
      accountant: 'Dana Levi, dana@example.com',
      note: null,
    });
    expect(onSent).toHaveBeenCalledWith(updated);
    // Back to the read-only view: the parent now holds the updated request.
    expect(container.querySelector('form')).toBeNull();
  });

  it('leaves an open request as it was when the edit is cancelled', async () => {
    await render(PENDING);

    await act(async () => {
      button('Edit request').click();
      await settle();
    });
    await act(async () => {
      button('Cancel').click();
      await settle();
    });

    expect(requestWorkspaceMock).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="workspace-request-received"]')).not.toBeNull();
  });

  it('says a request was declined and why, and offers it again filled in', async () => {
    await render({
      ...PENDING,
      status: 'DECLINED',
      declineReason: 'We only open workspaces for Israeli companies for now.',
    });

    const declined = container.querySelector('[data-testid="workspace-request-declined"]');
    expect(declined?.textContent).toContain('Your request for Example Ltd. was declined');
    expect(declined?.textContent).toContain(
      'We only open workspaces for Israeli companies for now.',
    );
    expect(field('companyName').value).toBe('Example Ltd.');
    expect(field('banks').value).toBe('Bank Hapoalim, Isracard');
    expect(button('Send request')).toBeDefined();
  });

  it('says a declined request was declined even with no reason given', async () => {
    await render({ ...PENDING, status: 'DECLINED', declineReason: null });

    expect(
      container.querySelector('[data-testid="workspace-request-declined"]')?.textContent,
    ).toContain('You can change the details below and send it again.');
  });

  it('sends an approved requester whose invitation is gone to us, not to the form', async () => {
    await render({ ...PENDING, status: 'APPROVED', businessId: 'business-1' });

    expect(container.querySelector('form')).toBeNull();
    const approved = container.querySelector('[data-testid="workspace-request-approved"]');
    expect(approved?.textContent).toContain('Your request for Example Ltd. was approved');
    expect(approved?.textContent).toContain('hello@accounter.tax');
  });
});
