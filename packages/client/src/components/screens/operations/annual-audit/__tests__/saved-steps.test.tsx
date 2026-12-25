import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import annualAuditQuery, {
  type AnnualAuditQuery,
} from '../../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import {
  createTestEnvironment,
  type TestServer,
} from '../../../../../relay/testing-environment.js';
import { savedStep } from '../step-statuses.js';
import { useAnnualAuditStep } from '../use-annual-audit-step.js';

/* The page's list of saved steps, kept up to date by the saves of its steps, over a real store. */

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OWNER = 'owner-1';
const YEAR = 2025;

const row = (stepId: string, status: string, year = YEAR) => ({
  __typename: 'AnnualAuditStepStatusRecord',
  id: `${OWNER}:${year}:${stepId}`,
  ownerId: OWNER,
  year,
  stepId,
  status,
  notes: null,
  evidence: null,
});

let answers: Record<string, unknown>;
let sent: [string, unknown][];
const server: TestServer = (name, variables) => {
  sent.push([name, variables]);
  if (name === 'AnnualAuditQuery') {
    return { data: answers };
  }
  const { input } = variables as { input: { stepId: string; status: string } };
  if (input.stepId === 'refused') {
    return { data: null, errors: [{ message: 'Refused' }] };
  }
  return { data: { setAnnualAuditStepStatus: row(input.stepId, input.status) } };
};

function Steps(): ReactElement {
  const [{ data }] = useSectionQuery<AnnualAuditQuery>(annualAuditQuery, {
    ownerId: OWNER,
    year: YEAR,
    previousYear: YEAR - 1,
  });
  return (
    <>
      {['10', '11', 'refused'].map(stepId => (
        <Step key={stepId} stepId={stepId} savedSteps={data?.annualAuditStepStatuses} />
      ))}
      <output>
        {data?.annualAuditStepStatuses.map(step => `${step.stepId}=${step.status}`).join(' ')}
        {' / '}
        {data?.previousYear.map(step => step.stepId).join(' ')}
      </output>
    </>
  );
}

function Step({
  stepId,
  savedSteps,
}: {
  stepId: string;
  savedSteps: AnnualAuditQuery['response']['annualAuditStepStatuses'] | undefined;
}): ReactElement {
  const { status, handleMarkDone, handleUnmark } = useAnnualAuditStep({
    stepId,
    adminBusinessId: OWNER,
    year: YEAR,
    savedSteps,
  });
  return (
    <section data-step={stepId} data-status={status}>
      <button type="button" onClick={() => void handleMarkDone()}>
        done
      </button>
      <button type="button" onClick={() => void handleUnmark()}>
        unmark
      </button>
    </section>
  );
}

let root: Root;
let container: HTMLDivElement;

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 20)));
const step = (stepId: string) => container.querySelector<HTMLElement>(`[data-step="${stepId}"]`)!;
async function press(stepId: string, button: 'done' | 'unmark'): Promise<void> {
  const [done, unmark] = step(stepId).querySelectorAll('button');
  act(() => (button === 'done' ? done : unmark)!.click());
  await settle();
}

beforeEach(async () => {
  sent = [];
  answers = {
    annualAuditStepStatuses: [row('10', 'PENDING')],
    previousYear: [row('9', 'COMPLETED', YEAR - 1)],
  };
  current.environment = createTestEnvironment(server);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Steps />));
  await settle();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the saved steps of the annual audit', () => {
  it('follow a save of a step that was saved before', async () => {
    await press('10', 'done');
    expect(step('10').dataset.status).toBe('completed');
    await press('10', 'unmark');
    expect(step('10').dataset.status).toBe('pending');
    expect(container.querySelector('output')!.textContent).toBe('10=PENDING / 9');
  });

  it('get a row for a step saved for the first time, once', async () => {
    await press('11', 'done');
    expect(step('11').dataset.status).toBe('completed');
    expect(container.querySelector('output')!.textContent).toBe('10=PENDING 11=COMPLETED / 9');
    await press('11', 'unmark');
    expect(container.querySelector('output')!.textContent).toBe('10=PENDING 11=PENDING / 9');
  });

  it('are not read again for a save', async () => {
    await press('10', 'done');
    await press('11', 'done');
    expect(sent.filter(([name]) => name === 'AnnualAuditQuery')).toHaveLength(1);
  });

  it('stay as they are when a save is refused', async () => {
    await press('refused', 'done');
    expect(step('refused').dataset.status).toBe('pending');
    expect(container.querySelector('output')!.textContent).toBe('10=PENDING / 9');
  });
});

describe('savedStep', () => {
  it('gives the status and what the approval form starts from', () => {
    const steps = [{ ...row('3', 'IN_PROGRESS'), notes: 'half way' }] as never;
    expect(savedStep(steps, '3')).toEqual({
      status: 'in-progress',
      approval: { initialStatus: 'IN_PROGRESS', initialNotes: 'half way' },
    });
  });

  it('knows no status of a step nobody saved', () => {
    for (const steps of [undefined, []]) {
      expect(savedStep(steps, '3')).toEqual({
        status: undefined,
        approval: { initialStatus: undefined, initialNotes: null },
      });
    }
  });
});
