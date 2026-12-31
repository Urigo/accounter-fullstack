/** @vitest-environment happy-dom */
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfileTab_worker$data } from '../../../relay/__generated__/ProfileTab_worker.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { useMutation } from '../../../relay/use-mutation.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { ProfileTab } from '../worker/profile-tab.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/use-mutation.js', () => ({ useMutation: vi.fn() }));
vi.mock('../../../hooks/use-unsaved-changes-guard.js', () => ({ useUnsavedChangesGuard: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));

const save = vi.fn(async (_variables: unknown, _config?: unknown) => ({
  data: { updateWorker: { id: 'w1', name: 'Noa Example' } },
}));

beforeEach(() => {
  save.mockClear();
  vi.mocked(useMutation).mockReturnValue([{ fetching: false }, save] as never);
});

/* The worker is made up. */
function openProfile(overrides: Partial<ProfileTab_worker$data> = {}): HTMLElement {
  const worker = {
    id: 'w1',
    firstName: 'Noa',
    lastName: 'Example',
    employmentType: 'ISRAELI_EMPLOYEE',
    healthFund: null,
    israelResident: true,
    controllingShareholder: false,
    startDate: '2024-01-01',
    provider: 'NONE',
    ...overrides,
  } as ProfileTab_worker$data;
  const { container } = renderWithRouter(
    <ProfileTab worker={fragmentKey(worker)} canEdit onChange={vi.fn(async () => {})} />,
  );
  return container;
}

const healthFund = (container: HTMLElement) => container.querySelector('#profile-health-fund');

const submit = (container: HTMLElement) =>
  act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

describe('Health fund on the profile', () => {
  it('is not stated until one is picked, whatever else is saved', async () => {
    const container = openProfile();
    expect(healthFund(container)?.textContent).toBe('Not stated');

    await submit(container);
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'w1', input: { healthFund: null } });
  });

  it('is saved when it is picked', async () => {
    const container = openProfile();
    // Radix opens the list on a primary-button pointerdown, and renders it in a portal
    await act(async () =>
      healthFund(container)!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
      ),
    );
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map(option => option.textContent)).toEqual([
      'Clalit',
      'Leumit',
      'Maccabi',
      'Meuhedet',
      'Not a member of a health fund',
    ]);
    await act(async () =>
      options[2].dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })),
    );
    expect(healthFund(container)?.textContent).toBe('Maccabi');

    await submit(container);
    expect(save.mock.calls[0][0]).toMatchObject({ id: 'w1', input: { healthFund: 'MACCABI' } });
  });

  it('is asked only of Israeli employees', () => {
    expect(healthFund(openProfile({ employmentType: 'CONSULTANT' }))).toBeNull();
  });
});
