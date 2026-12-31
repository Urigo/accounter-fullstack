import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollFormKind, WorkerEmploymentType } from '../../../gql/schema-types.js';
import { resetMutationDedupe } from '../../../helpers/mutation-dedupe.js';
import type { WorkerActions_worker$data } from '../../../relay/__generated__/WorkerActions_worker.graphql.js';
import { createTestEnvironment, type TestPayload } from '../../../relay/testing-environment.js';
import { fragmentKey } from '../../../relay/testing.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { WorkerActions } from '../worker/worker-actions.js';

const { current, downloadForm, toast } = vi.hoisted(() => ({
  current: { environment: null as unknown },
  downloadForm: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<object>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../../../hooks/use-download-payroll-form.js', () => ({
  useDownloadPayrollForm: () => ({ downloading: false, downloadForm }),
}));
vi.mock('sonner', () => ({ toast }));

const WORKER: Omit<WorkerActions_worker$data, ' $fragmentType'> = {
  id: 'worker-1',
  name: 'Noa Example',
  employmentType: WorkerEmploymentType.IsraeliEmployee,
  email: null,
  hasLogin: false,
  invitationPending: false,
  payslipConsent: null,
};

const REFUSED: TestPayload = {
  data: null,
  errors: [{ message: 'Removed before', extensions: { code: 'REMOVED_MEMBER' } }],
};
const INVITED: TestPayload = {
  data: {
    setUpWorkerSelfService: {
      worker: { ...WORKER, invitationPending: true },
      invitation: {
        id: 'invitation-1',
        email: 'noa@example.com',
        token: 'invitation-token',
        emailSent: true,
      },
    },
  },
};

const onChange = vi.fn();
let asked: object[];

beforeEach(() => {
  vi.clearAllMocks();
  resetMutationDedupe();
  asked = [];
});

const settle = (): Promise<void> =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 10));
  });

const dialog = (): HTMLElement => document.querySelector<HTMLElement>('[role="dialog"]')!;

describe('inviting a worker to self-service', () => {
  it('asks whose address it is, when somebody who was removed signs in with it', async () => {
    const answers = [REFUSED, INVITED];
    current.environment = createTestEnvironment((_operation, variables) => {
      asked.push(variables);
      return answers.shift()!;
    });
    const { container } = renderWithRouter(
      <WorkerActions worker={fragmentKey(WORKER)} isOwner onChange={onChange} />,
    );

    await clickOn(container, 'Invite to self-service');
    await fillIn(dialog(), 'input[type="email"]', 'noa@example.com');
    await settle();
    expect(dialog().textContent).toContain('Is noa@example.com still the same person?');
    expect(toast.error).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    await clickOn(dialog(), 'Yes, invite them');
    await settle();
    expect(asked).toEqual(
      [false, true].map(inviteRemovedMember => ({
        workerId: 'worker-1',
        email: 'noa@example.com',
        inviteRemovedMember,
      })),
    );
    expect(dialog().textContent).toContain('We emailed the invitation to noa@example.com.');
    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe('the forms menu', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30) });
    current.environment = createTestEnvironment(() => ({ data: {} }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Radix opens the menu on a primary-button pointerdown, and renders it in a portal. */
  async function openForms(): Promise<HTMLElement> {
    const { container } = renderWithRouter(
      <WorkerActions worker={fragmentKey(WORKER)} isOwner onChange={onChange} />,
    );
    await act(async () =>
      control(container, 'Forms')!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
      ),
    );
    return document.querySelector<HTMLElement>('[role="menu"]')!;
  }
  const item = (menu: HTMLElement, name: string): HTMLElement =>
    [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(element =>
      element.textContent.startsWith(name),
    )!;

  it('is of this year at first, as the employee’s own page is', async () => {
    const menu = await openForms();
    expect(menu.querySelector<HTMLInputElement>('#worker-form-year')!.value).toBe('2026');
    await act(async () => item(menu, 'Form 101').click());
    expect(downloadForm).toHaveBeenCalledWith({
      workerId: 'worker-1',
      form: PayrollFormKind.Form_101,
      year: 2026,
    });
  });

  it('says that the Form 106 of a year that has not ended is partial', async () => {
    const menu = await openForms();
    expect(item(menu, 'Form 106').textContent).toContain(
      '2026 has not ended yet, so Form 106 covers only the months paid so far.',
    );

    const year = menu.querySelector<HTMLInputElement>('#worker-form-year')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(year, '2025');
      year.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(item(menu, 'Form 106').textContent).toBe('Form 106 (annual statement)');
  });

  it('names the months that the downloaded Form 106 leaves out, after the menu closes', async () => {
    const leavesOut = 'Form 106 for 2026 leaves out months with no recorded pay: 2026-11.';
    downloadForm.mockResolvedValueOnce([leavesOut]);
    const menu = await openForms();
    await act(async () => item(menu, 'Form 106').click());
    expect(downloadForm).toHaveBeenCalledWith({
      workerId: 'worker-1',
      form: PayrollFormKind.Form_106,
      year: 2026,
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.querySelector('[data-testid="form-warnings"]')?.textContent).toBe(leavesOut);
  });
});
