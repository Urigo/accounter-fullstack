import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PayrollMonthInputsStatus } from '../../../gql/schema-types.js';
import type { MonthInputsTab_worker$data } from '../../../relay/__generated__/MonthInputsTab_worker.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { useMutation } from '../../../relay/use-mutation.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { MonthInputsTab } from '../worker/month-inputs-tab.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

type MonthInputs = MonthInputsTab_worker$data['monthInputs'][number];

/* All ids and figures below are made up. */
const inputs = (overrides: Partial<MonthInputs>): MonthInputs => ({
  id: 'm1',
  month: '2026-05',
  status: PayrollMonthInputsStatus.Approved,
  workDays: null,
  vacationDays: 0,
  sickDays: 0,
  reserveDays: 0,
  payItems: [],
  otherEmployerSalary: null,
  otherEmployerTax: null,
  reserveDutyPay: null,
  employeeNote: null,
  ownerNote: null,
  submittedAt: null,
  ...overrides,
});

const save = vi.fn(async (_variables: unknown, _config?: unknown) => ({
  data: { setPayrollMonthInputs: { id: 'm2' } },
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15') });
  save.mockClear();
  vi.mocked(useMutation).mockReturnValue([{ fetching: false }, save] as never);
});

function renderTab(monthInputs: MonthInputs[]): HTMLElement {
  return renderWithRouter(
    <MonthInputsTab
      worker={fragmentKey({ id: 'w1', monthInputs })}
      canEdit
      onChange={vi.fn()}
    />,
  ).container;
}

const buttonNamed = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find(button => button.textContent?.trim() === text)!;

describe('Monthly inputs tab', () => {
  it('lists what another employer pays, so an entry can be checked without opening it', () => {
    const container = renderTab([inputs({ otherEmployerSalary: 7500, otherEmployerTax: 620 })]);
    const row = container.querySelector('[data-testid="month-inputs-row"]')!;
    expect(row.textContent).toContain('7,500');
    expect(row.textContent).toContain('Tax');
    expect(row.textContent).toContain('620');
  });

  it('says when the employee reported a month, also one without days off', () => {
    const container = renderTab([
      inputs({ submittedAt: '2026-05-31T10:00:00.000Z' }),
      inputs({ id: 'm0', month: '2026-04' }),
    ]);
    const rows = [...container.querySelectorAll('[data-testid="month-inputs-row"]')];
    expect(rows.map(row => row.textContent?.includes('Reported'))).toEqual([true, false]);
  });

  it('saves the month picked in the month picker', async () => {
    const container = renderTab([]);
    act(() => buttonNamed(container, 'Enter a month').click());
    const month = document.querySelector<HTMLInputElement>('#inputs-month')!;
    expect(month.value).toContain('May');

    act(() => month.click());
    act(() => buttonNamed(document, 'Jun').click());
    expect(month.value).toContain('Jun');

    await act(async () => {
      document
        .querySelector('[role="dialog"] form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(save.mock.calls[0][0]).toMatchObject({ workerId: 'w1', month: '2026-06' });
  });
});
