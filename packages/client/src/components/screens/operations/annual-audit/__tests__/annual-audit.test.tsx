import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext } from '../../../../../providers/user-context.js';
import { createTestEnvironment } from '../../../../../relay/testing-environment.js';
import { AnnualAuditFlow } from '../index.js';

/* The page around its steps: which year it opens, what it counts, and what it does without the
   saved steps. */

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../../../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let refusing: boolean;
/** The steps saved as completed. */
let done: string[];
let sent: Record<string, unknown>[];
let root: Root;
let container: HTMLDivElement;

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 30)));

async function open(path: string) {
  const router = createMemoryRouter(
    [{ path: '/workflows/annual-audit/:year?', element: <AnnualAuditFlow /> }],
    { initialEntries: [path] },
  );
  act(() =>
    root.render(
      <UserContext.Provider
        value={{ userContext: { context: { adminBusinessId: 'owner-1' } } } as never}
      >
        <RouterProvider router={router} />
      </UserContext.Provider>,
    ),
  );
  await settle();
  return router;
}

beforeEach(() => {
  refusing = false;
  done = ['10'];
  sent = [];
  // Only the saved steps are answered: what each step checks has tests of its own
  current.environment = createTestEnvironment((name, variables) => {
    if (name !== 'AnnualAuditQuery') {
      return { data: null, errors: [{ message: 'Not in this test' }] };
    }
    sent.push(variables);
    return refusing
      ? { data: null, errors: [{ message: 'Closed to you' }] }
      : {
          data: {
            annualAuditStepStatuses: done.map(stepId => ({
              __typename: 'AnnualAuditStepStatusRecord',
              id: `owner-1:${variables['year']}:${stepId}`,
              stepId,
              status: 'COMPLETED',
              notes: `Exported for ${variables['year']}`,
              evidence: null,
            })),
            previousYear: [],
          },
        };
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AnnualAuditFlow', () => {
  it("shows the year's saved steps, and another year's when it changes", async () => {
    const router = await open('/workflows/annual-audit/2023');
    expect(sent).toEqual([{ ownerId: 'owner-1', year: 2023, previousYear: 2022 }]);
    expect(container.textContent).toContain('Exported for 2023');

    await act(async () => router.navigate('/workflows/annual-audit/2022'));
    await settle();
    expect(container.textContent).toContain('Exported for 2022');
    expect(container.textContent).not.toContain('Exported for 2023');
  });

  it('counts step 7 as completed as soon as steps 1 and 2 are', async () => {
    done = ['1', '2'];
    await open('/workflows/annual-audit/2023');
    expect(container.textContent).toContain('3 of 23');
  });

  it('opens the last year for an address with a year it cannot open', async () => {
    const lastYear = new Date().getFullYear() - 1;
    const router = await open('/workflows/annual-audit/1987');
    expect(router.state.location.pathname).toBe(`/workflows/annual-audit/${lastYear}`);
    expect(sent.map(({ year }) => year)).toEqual([lastYear]);
  });

  it('shows no steps, and why, when the saved ones cannot be read, until they are', async () => {
    refusing = true;
    await open('/workflows/annual-audit/2023');
    expect(container.textContent).toContain('Could not load the saved steps');
    expect(container.textContent).not.toContain('Company and Year Setup');
    expect(container.textContent).toContain('0 of 23');

    refusing = false;
    const again = [...container.querySelectorAll('button')].find(
      button => button.textContent === 'Try again',
    )!;
    act(() => again.click());
    await settle();
    expect(container.textContent).not.toContain('Could not load the saved steps');
    expect(container.textContent).toContain('Exported for 2023');
  });
});
