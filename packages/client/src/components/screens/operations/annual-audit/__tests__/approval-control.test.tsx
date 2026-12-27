import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { setStepStatusMock } = vi.hoisted(() => ({
  setStepStatusMock: vi.fn(
    async (variables: { input: { status: string; notes: string | null } }) => ({
      status: variables.input.status,
    }),
  ),
}));

vi.mock('@/hooks/use-set-annual-audit-step-status.js', () => ({
  useSetAnnualAuditStepStatus: () => ({ fetching: false, setStepStatus: setStepStatusMock }),
}));

vi.mock('@/hooks/use-unsaved-changes-guard.js', () => ({
  useUnsavedChangesGuard: vi.fn(),
}));

vi.mock('../../../../ui/select.js', () => ({
  Select: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  SelectTrigger: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectItem: ({
    children,
    value,
    disabled,
  }: {
    children: React.ReactNode;
    value: string;
    disabled?: boolean;
  }) =>
    React.createElement(
      'div',
      { 'data-testid': `status-${value}`, 'data-disabled': disabled ? 'true' : 'false' },
      children,
    ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { AnnualAuditStepStatus } from '../../../../../gql/graphql.js';
import { ApprovalControl } from '../approval-control.js';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function render(props: {
  initialStatus?: AnnualAuditStepStatus;
  completionBlockedReason?: string | null;
  completionNote?: string | null;
  initialNotes?: string | null;
}): Promise<HTMLDivElement> {
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container!);
    root.render(
      React.createElement(ApprovalControl, {
        ownerId: 'owner-1',
        stepId: '3',
        year: 2025,
        onSaved: vi.fn(),
        ...props,
      }),
    );
  });
  return container;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  setStepStatusMock.mockClear();
});

function saveButton(element: HTMLElement): HTMLButtonElement {
  return [...element.querySelectorAll('button')].find(b =>
    b.textContent?.includes('Save Approval'),
  )!;
}

describe('ApprovalControl', () => {
  it('offers every status when completion is not blocked', async () => {
    const element = await render({});
    expect(
      element.querySelector('[data-testid="status-COMPLETED"]')?.getAttribute('data-disabled'),
    ).toBe('false');
    expect(element.querySelector('[data-testid="completion-blocked-reason"]')).toBeNull();
    expect(saveButton(element).disabled).toBe(false);
  });

  it('disables COMPLETED and says why while completion is blocked', async () => {
    const element = await render({ completionBlockedReason: '2 differences have no explanation.' });
    expect(
      element.querySelector('[data-testid="status-COMPLETED"]')?.getAttribute('data-disabled'),
    ).toBe('true');
    expect(
      element.querySelector('[data-testid="status-PENDING"]')?.getAttribute('data-disabled'),
    ).toBe('false');
    expect(element.querySelector('[data-testid="completion-blocked-reason"]')?.textContent).toBe(
      '2 differences have no explanation.',
    );
    expect(saveButton(element).disabled).toBe(false);
  });

  it('refuses to save COMPLETED while completion is blocked', async () => {
    const element = await render({
      initialStatus: AnnualAuditStepStatus.Completed,
      completionBlockedReason: '1 difference has no explanation.',
    });
    expect(saveButton(element).disabled).toBe(true);
  });

  const NOTE = 'The locked ledger differs from a fresh generation of: Depreciation Charge.';

  it('adds the completion note to the notes of an approval as COMPLETED', async () => {
    const element = await render({
      initialStatus: AnnualAuditStepStatus.Completed,
      initialNotes: 'Reviewed with the auditor',
      completionNote: NOTE,
    });
    expect(element.querySelector('[data-testid="completion-note"]')?.textContent).toContain(NOTE);

    await act(async () => saveButton(element).click());

    expect(setStepStatusMock.mock.calls[0]?.[0].input).toMatchObject({
      status: AnnualAuditStepStatus.Completed,
      notes: `Reviewed with the auditor\n${NOTE}`,
    });
  });

  it('does not repeat a completion note the notes already hold', async () => {
    const element = await render({
      initialStatus: AnnualAuditStepStatus.Completed,
      initialNotes: NOTE,
      completionNote: NOTE,
    });

    await act(async () => saveButton(element).click());

    expect(setStepStatusMock.mock.calls[0]?.[0].input.notes).toBe(NOTE);
  });

  it('leaves the notes alone for any other status', async () => {
    const element = await render({
      initialStatus: AnnualAuditStepStatus.InProgress,
      completionNote: NOTE,
    });
    expect(element.querySelector('[data-testid="completion-note"]')).toBeNull();

    await act(async () => saveButton(element).click());

    expect(setStepStatusMock.mock.calls[0]?.[0].input.notes).toBeNull();
  });
});
