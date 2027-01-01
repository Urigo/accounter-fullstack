import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { setStepStatus } = vi.hoisted(() => ({ setStepStatus: vi.fn() }));

vi.mock('urql', () => ({
  useQuery: () => [{ data: undefined, fetching: false, error: undefined }, vi.fn()],
}));

vi.mock('@/hooks/use-set-annual-audit-step-status.js', () => ({
  useSetAnnualAuditStepStatus: () => ({ fetching: false, setStepStatus }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import type { AnnualAuditStepsStatusQuery } from '../../../../../gql/graphql.js';
import { shouldBlockUnsavedChanges } from '../../../../../hooks/use-unsaved-changes-guard.js';
import { Step02LedgerChanges } from '../step-02-ledger-changes/index.js';

type Steps = AnnualAuditStepsStatusQuery['annualAuditStepStatuses'];
type SaveInput = { input: { stepId: string; status: string; notes: string | null } };

/** What the server stores: the page reads it when it opens, and again when a step asks */
let stored: Steps;
/** Lets a test type between the save and the answer to the read that follows it */
let answerRead: (() => void) | null;

function Page() {
  const [manualData, setManualData] = useState(stored);
  return (
    <Step02LedgerChanges
      id="2"
      title="Check Pending Ledger Changes"
      year={2025}
      adminBusinessId="owner-1"
      manualData={manualData}
      refetchManualData={() => {
        answerRead = () => setManualData(stored);
      }}
    />
  );
}

let root: Root;
let container: HTMLDivElement;

async function openPage(): Promise<void> {
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<Page />);
  });
}

const notes = () => container.querySelector('textarea')!;
const click = (button: HTMLElement) => act(async () => button.click());
/** The arrow of the step card, its first button */
const toggleStep = () => click(container.querySelector('button')!);
const save = () =>
  click([...container.querySelectorAll('button')].find(b => b.textContent === 'Save Approval')!);
const readAnswered = () => act(async () => answerRead?.());

async function type(text: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      notes(),
      text,
    );
    notes().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const leaving = () =>
  shouldBlockUnsavedChanges({
    currentLocation: { pathname: '/workflows/annual-audit/2025', search: '' },
    nextLocation: { pathname: '/charges', search: '' },
  } as Parameters<typeof shouldBlockUnsavedChanges>[0]);

beforeEach(() => {
  answerRead = null;
  stored = [
    { id: 'owner-1:2025:2', stepId: '2', status: 'PENDING', notes: 'old note', evidence: null },
  ] as Steps;
  setStepStatus.mockImplementation(async ({ input }: SaveInput) => {
    stored = [{ ...stored[0]!, status: input.status, notes: input.notes }] as Steps;
    return stored[0];
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('the note of an audit step', () => {
  it('is the new one after a save: on the card, and when the step is opened again', async () => {
    await openPage();
    await toggleStep();
    expect(notes().value).toBe('old note');

    await type('new note');
    await save();
    await readAnswered();
    expect(container.textContent).toContain('Notes: new note');
    expect(container.textContent).not.toContain('old note');

    await toggleStep();
    await toggleStep();
    expect(notes().value).toBe('new note');
    expect(leaving()).toBe(false);
  });

  it('keeps what is typed while the saved one is read again', async () => {
    await openPage();
    await toggleStep();
    await type('new note');
    await save();
    await type('new note, and more');
    await readAnswered();
    expect(notes().value).toBe('new note, and more');
    expect(leaving()).toBe(true);
  });

  it('keeps an unsaved one when the step is closed, and still asks before leaving', async () => {
    await openPage();
    await toggleStep();
    await type('not saved yet');
    await toggleStep();
    expect(leaving()).toBe(true);
    await toggleStep();
    expect(notes().value).toBe('not saved yet');
  });
});
