import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaxProfileTab_worker$data } from '../../../relay/__generated__/TaxProfileTab_worker.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { useMutation } from '../../../relay/use-mutation.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { TaxProfileTab } from '../worker/tax-profile-tab.js';
import { CreateWorkerDialog } from '../workers/create-worker-dialog.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: () => [{ data: undefined, fetching: false }, vi.fn()],
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('../../../hooks/use-unsaved-changes-guard.js', () => ({ useUnsavedChangesGuard: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

type TaxProfileVersion = TaxProfileTab_worker$data['taxProfiles'][number];

/* All ids and figures below are made up. */
const profile = (overrides: Partial<TaxProfileVersion>): TaxProfileVersion => ({
  id: 'p1',
  taxYear: 2026,
  effectiveFrom: '2026-01',
  maritalStatus: null,
  spouseHasIncome: false,
  singleParent: false,
  soleParent: true,
  childMaintenancePercent: 40,
  combatReserveDaysPreviousYear: 62,
  children: [
    { birthDate: '2018-05-01', inCustody: false, receivesChildAllowance: false, disabled: false },
  ],
  disabled: false,
  newImmigrantSince: null,
  returningResidentSince: null,
  dischargedSoldierRelease: null,
  militaryServiceMonths: null,
  degrees: [],
  eligibleTown: null,
  eligibleTownSince: null,
  paysAlimony: false,
  mainEmployer: true,
  hasOtherIncome: false,
  otherIncomeKind: null,
  coordinationCertificates: [],
  authorityCreditPoints: null,
  signedAt: null,
  notes: null,
  ...overrides,
});

const save = vi.fn(async (_variables: unknown, _config?: unknown) => ({
  data: { addEmployeeTaxProfile: { id: 'p2' }, createWorker: { id: 'w2' } },
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15') });
  save.mockClear();
  vi.mocked(useMutation).mockReturnValue([{ fetching: false }, save] as never);
});

function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const buttonWith = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find(button => button.textContent?.includes(text))!;

function openForm(profiles: TaxProfileVersion[]): HTMLElement {
  const { container } = renderWithRouter(
    <TaxProfileTab
      worker={fragmentKey({ id: 'w1', taxProfiles: profiles })}
      canEdit
      onChange={vi.fn()}
    />,
  );
  act(() => buttonWith(container, profiles[0].taxYear === 2026 ? 'New version' : 'Add 2026').click());
  return container;
}

describe('Tax profile tab', () => {
  it('shows and saves the sole parent, child cost and combat reserve facts', async () => {
    const container = openForm([profile({})]);
    const card = container.querySelector('[data-testid="tax-profile-version"]')!;
    expect(card.textContent).toContain('Combat reserve days in 202562');

    type(container.querySelector('#tax-combatReserveDaysPreviousYear')!, '75');
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(save.mock.calls[0][0]).toMatchObject({
      workerId: 'w1',
      input: { soleParent: true, childMaintenancePercent: 40, combatReserveDaysPreviousYear: 75 },
    });
  });

  it('asks for the reserve days again each year, and keeps the other facts', () => {
    const container = openForm([profile({ taxYear: 2025, effectiveFrom: '2025-01' })]);
    const value = (id: string) => container.querySelector<HTMLInputElement>(`#tax-${id}`)!.value;
    expect(value('combatReserveDaysPreviousYear')).toBe('');
    expect(value('childMaintenancePercent')).toBe('40');
  });
});

describe('Army service', () => {
  const hintOf = (container: HTMLElement) => {
    const id = container.querySelector('#tax-militaryServiceMonths')!.getAttribute('aria-describedby');
    return id && container.querySelector(`#${id}`)?.textContent;
  };

  it('says that the length is needed once there is a discharge date', () => {
    const container = openForm([profile({})]);
    expect(hintOf(container)).toBeNull();
    type(container.querySelector('#tax-dischargedSoldierRelease')!, '2025-06-30');
    expect(hintOf(container)).toContain('Without it, payroll gives none');
  });

  it('still opens and saves a profile without the length', async () => {
    const container = openForm([profile({ dischargedSoldierRelease: '2025-06-30' })]);
    expect(hintOf(container)).toContain('Without it, payroll gives none');
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(save.mock.calls[0][0]).toMatchObject({
      input: { dischargedSoldierRelease: '2025-06-30', militaryServiceMonths: null },
    });
  });
});

describe('Share in the cost of children', () => {
  it('is asked only when a child lives with the other parent', () => {
    const children: TaxProfileVersion['children'] = [
      { birthDate: '2018-05-01', inCustody: true, receivesChildAllowance: true, disabled: false },
    ];
    expect(openForm([profile({})]).querySelector('#tax-childMaintenancePercent')).not.toBeNull();
    expect(
      openForm([profile({ children })]).querySelector('#tax-childMaintenancePercent'),
    ).toBeNull();
  });
});

describe('Add worker', () => {
  it('does not save an Israeli employee with a mistyped ID number', () => {
    const { container } = renderWithRouter(<CreateWorkerDialog />);
    act(() => container.querySelector('button')!.click());
    const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
    type(field('worker-first-name'), 'Example');
    type(field('worker-start-date'), '2026-01-01');
    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    type(field('worker-national-id'), '000000019');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('not a valid ID number');
    expect(submit.disabled).toBe(true);

    type(field('worker-national-id'), '000000018');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(submit.disabled).toBe(false);
  });
});
