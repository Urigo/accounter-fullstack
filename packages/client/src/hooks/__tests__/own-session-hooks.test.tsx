import { act, type ReactElement } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROUTES } from '../../router/routes.js';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { useLogin } from '../use-login.js';
import { useLogout } from '../use-logout.js';

/** The session hooks in a build with Accounter's own sessions. `use-login.test.ts` has Auth0's. */

const { endThisSession, toastError } = vi.hoisted(() => {
  // The hooks pick their implementation as they load.
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  return {
    endThisSession: vi.fn<() => Promise<void>>(),
    toastError: vi.fn<(title: string, options?: unknown) => void>(),
  };
});

vi.mock('../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  endThisSession,
}));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

const NOTE_KEY = 'accounter:session';
const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

const click = (container: HTMLElement): Promise<void> =>
  act(async () => {
    container.querySelector('button')!.click();
  });

describe('useLogin', () => {
  function Button(): ReactElement {
    const login = useLogin();
    return <button onClick={() => void login({ returnTo: '/reports/vat' })}>Sign in</button>;
  }
  function Login(): ReactElement {
    return <output>{JSON.stringify(useLocation().state)}</output>;
  }

  it("opens Accounter's own sign-in screen, which knows where the person was going", async () => {
    const { container } = renderWithRouter(
      <Routes>
        <Route path="/" element={<Button />} />
        <Route path={ROUTES.LOGIN} element={<Login />} />
      </Routes>,
    );

    await click(container);

    expect(container.textContent).toBe('{"returnTo":"/reports/vat"}');
  });
});

describe('useLogout', () => {
  function Button(): ReactElement {
    const logout = useLogout();
    return <button onClick={() => void logout()}>Sign out</button>;
  }

  beforeEach(() => {
    localStorage.setItem(NOTE_KEY, '{"email":"dana@example.com"}');
  });

  it('ends the session at the server, then forgets the person and loads the sign-in screen', async () => {
    endThisSession.mockResolvedValue(undefined);
    const { container } = renderWithRouter(<Button />);

    await click(container);

    expect(endThisSession).toHaveBeenCalledOnce();
    expect(localStorage.getItem(NOTE_KEY)).toBeNull();
    expect(assign).toHaveBeenCalledExactlyOnceWith(ROUTES.LOGIN);
  });

  it('says that the person is still signed in when the server could not be reached', async () => {
    endThisSession.mockRejectedValue(new Error('offline'));
    const { container } = renderWithRouter(<Button />);

    await click(container);

    expect(toastError).toHaveBeenCalledWith('You are still signed in', expect.anything());
    expect(localStorage.getItem(NOTE_KEY)).not.toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });
});
