import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { setStepStatus, refetch, query } = vi.hoisted(() => ({
  setStepStatus: vi.fn(async () => ({})),
  refetch: vi.fn(),
  query: { data: undefined as unknown },
}));

const READ = {
  annualAuditStepStatuses: [
    { id: 'owner-1:2025:10', stepId: '10', status: 'PENDING', notes: 'a stored note' },
  ],
};

vi.mock('urql', () => ({
  useQuery: () => [{ data: query.data, fetching: false }, refetch],
}));

vi.mock('../use-set-annual-audit-step-status.js', () => ({
  useSetAnnualAuditStepStatus: () => ({ fetching: false, setStepStatus }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

import { useAnnualAuditStep } from '../use-annual-audit-step.js';

let root: Root;

afterEach(async () => {
  await act(async () => root.unmount());
  setStepStatus.mockClear();
  refetch.mockClear();
});

async function run(action: 'handleMarkDone' | 'handleUnmark') {
  let step: ReturnType<typeof useAnnualAuditStep> | undefined;
  function Probe() {
    step = useAnnualAuditStep({ stepId: '10', adminBusinessId: 'owner-1', year: 2025 });
    return null;
  }
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  await act(async () => step![action]());
}

describe('useAnnualAuditStep', () => {
  // The server overwrites the note on every call, with nothing when none is sent
  it.each(['handleMarkDone', 'handleUnmark'] as const)('%s keeps the stored note', async action => {
    query.data = READ;
    await run(action);
    expect(setStepStatus).toHaveBeenCalledExactlyOnceWith({
      input: expect.objectContaining({ stepId: '10', notes: 'a stored note' }),
    });
  });

  it.each(['handleMarkDone', 'handleUnmark'] as const)(
    '%s saves nothing when the stored note could not be read, and reads again',
    async action => {
      query.data = undefined;
      await run(action);
      expect(setStepStatus).not.toHaveBeenCalled();
      expect(refetch).toHaveBeenCalledOnce();
    },
  );
});
