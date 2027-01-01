import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shouldBlockUnsavedChanges } from '../../../../../hooks/use-unsaved-changes-guard.js';
import annualAuditQuery, {
  type AnnualAuditQuery,
} from '../../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import {
  createTestEnvironment,
  type TestServer,
} from '../../../../../relay/testing-environment.js';
import { Step02LedgerChanges } from '../step-02-ledger-changes/index.js';

/* The note of a step with an approval form: typed, saved and read back over a real store. */

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (status: string, notes: string | null) => ({
  __typename: 'AnnualAuditStepStatusRecord',
  id: 'owner-1:2025:2',
  ownerId: 'owner-1',
  year: 2025,
  stepId: '2',
  status,
  notes,
  evidence: null,
  updatedAt: null,
  completedAt: null,
});

/** What the answer to a save waits for: a test holds it to type in the meantime */
let held: Promise<void> | undefined;

const server: TestServer = async (name, variables) => {
  if (name === 'AnnualAuditQuery') {
    return { data: { annualAuditStepStatuses: [row('PENDING', 'old note')], previousYear: [] } };
  }
  await held;
  const { input } = variables as { input: { status: string; notes: string | null } };
  return { data: { setAnnualAuditStepStatus: row(input.status, input.notes) } };
};

function Page(): ReactElement | null {
  const [{ data }] = useSectionQuery<AnnualAuditQuery>(annualAuditQuery, {
    ownerId: 'owner-1',
    year: 2025,
    previousYear: 2024,
  });
  return (
    data ? (
      <Step02LedgerChanges
        id="2"
        title="Check Pending Ledger Changes"
        year={2025}
        adminBusinessId="owner-1"
        savedSteps={data.annualAuditStepStatuses}
      />
    ) : null
  );
}

let root: Root;
let container: HTMLDivElement;

/** Lets the test server answer what was sent */
const answered = () => act(async () => new Promise(resolve => setTimeout(resolve, 20)));

async function openPage(): Promise<void> {
  container = document.createElement('div');
  document.body.append(container);
  await act(async () => {
    root = createRoot(container);
    root.render(<Page />);
  });
  await answered();
}

const notes = () => container.querySelector('textarea')!;
const click = (button: HTMLElement) => act(async () => button.click());
/** The arrow of the step card, its first button */
const toggleStep = () => click(container.querySelector('button')!);
const save = () =>
  click([...container.querySelectorAll('button')].find(b => b.textContent === 'Save Approval')!);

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
  held = undefined;
  current.environment = createTestEnvironment(server);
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
    await answered();
    expect(container.textContent).toContain('Notes: new note');
    expect(container.textContent).not.toContain('old note');

    await toggleStep();
    await toggleStep();
    expect(notes().value).toBe('new note');
    expect(leaving()).toBe(false);
  });

  it('keeps what is typed while a save is on its way', async () => {
    await openPage();
    await toggleStep();
    await type('new note');
    let answer = () => {};
    held = new Promise(resolve => (answer = resolve));
    await save();
    await type('new note, and more');
    answer();
    await answered();
    expect(container.textContent).toContain('Notes: new note');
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
