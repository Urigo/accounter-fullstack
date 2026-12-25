import { act } from 'react';
import { Route, Routes } from 'react-router';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, type SignInMethods } from '../../../lib/auth-api.js';
import { keptReturnTo } from '../../../lib/return-to.js';
import { ROUTES } from '../../../router/routes.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { SignInPage } from '../sign-in-page.js';

const { api, passkeys } = vi.hoisted(() => {
  vi.stubEnv('VITE_AUTH_SESSIONS', '1');
  return {
    api: { fetchSignInMethods: vi.fn(), sendSignInLink: vi.fn(), startGoogle: vi.fn() },
    passkeys: {
      supportsPasskeys: vi.fn<() => boolean>(),
      loadPasskeys: vi.fn(async () => ({})),
      signInWithPasskey: vi.fn(),
    },
  };
});

vi.mock('../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...api,
}));
vi.mock('../../../lib/passkeys.js', () => passkeys);

const EVERY_WAY: SignInMethods = { google: true, email: true, passkey: true, auth0: true };
const EMAIL_ALONE: SignInMethods = { google: false, email: true, passkey: false, auth0: false };

const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubEnv('VITE_AUTH0_DOMAIN', 'tenant.auth0.example');
  api.fetchSignInMethods.mockResolvedValue(EVERY_WAY);
  api.sendSignInLink.mockResolvedValue(undefined);
  passkeys.supportsPasskeys.mockReturnValue(true);
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function open(address = '/login'): Promise<HTMLDivElement> {
  const { container } = renderWithRouter(
    <Routes>
      <Route path={ROUTES.LOGIN} element={<SignInPage />} />
      <Route path={ROUTES.AUTH_CALLBACK} element={<p>Leaving for Auth0</p>} />
    </Routes>,
    { initialEntries: [address] },
  );
  // The server says which ways in it has.
  await act(async () => {});
  return container;
}

const alert = (container: HTMLElement): string | undefined =>
  container.querySelector('[role="alert"]')?.textContent;

describe('the ways in', () => {
  it('are those the server offers', async () => {
    const container = await open();

    expect(control(container, 'Continue with Google')).not.toBeNull();
    expect(control(container, 'Sign in with a passkey')).not.toBeNull();
    expect(control(container, 'Email me a sign-in link')).not.toBeNull();
    expect(control(container, 'Use the login you had before')).not.toBeNull();
  });

  it('leave out what the server does not have, and passkeys in a browser without them', async () => {
    api.fetchSignInMethods.mockResolvedValue(EMAIL_ALONE);
    const withEmail = await open();
    expect([...withEmail.querySelectorAll('button')].map(button => button.textContent)).toEqual([
      'Email me a sign-in link',
    ]);

    api.fetchSignInMethods.mockResolvedValue(EVERY_WAY);
    passkeys.supportsPasskeys.mockReturnValue(false);
    expect(control(await open(), 'Sign in with a passkey')).toBeNull();
  });

  it('leave out the login from before in a build that does not know Auth0', async () => {
    vi.stubEnv('VITE_AUTH0_DOMAIN', '');

    expect(control(await open(), 'Use the login you had before')).toBeNull();
  });

  it('can be asked for again when the server gave no answer', async () => {
    api.fetchSignInMethods.mockRejectedValueOnce(new AuthApiError('UNREACHABLE'));
    const container = await open();
    expect(alert(container)).toContain('The server could not be reached');

    await clickOn(container, 'Try again');

    expect(control(container, 'Email me a sign-in link')).not.toBeNull();
  });
});

describe('an emailed link', () => {
  it('is sent to the address, and leads to where the person was going', async () => {
    const container = await open('/login?returnTo=%2Freports%2Fvat');

    await fillIn(container, 'input[type="email"]', ' dana@example.com ');

    expect(api.sendSignInLink).toHaveBeenCalledExactlyOnceWith({
      email: 'dana@example.com',
      returnTo: '/reports/vat',
    });
    expect(container.textContent).toContain('We sent a sign-in link to dana@example.com.');

    await clickOn(container, 'Send it again');
    expect(api.sendSignInLink).toHaveBeenCalledTimes(2);

    await clickOn(container, 'Sign in another way');
    expect(control(container, 'Email me a sign-in link')).not.toBeNull();
  });

  it('is not asked for with something that is not an address', async () => {
    const container = await open();

    await fillIn(container, 'input[type="email"]', 'dana@');

    expect(container.textContent).toContain('Please enter a valid email address');
    expect(api.sendSignInLink).not.toHaveBeenCalled();
  });

  it('says why it was not sent', async () => {
    api.sendSignInLink.mockRejectedValue(new AuthApiError('RATE_LIMITED'));
    const container = await open();

    await fillIn(container, 'input[type="email"]', 'dana@example.com');

    expect(alert(container)).toBe('Too many attempts. Try again in a few minutes.');
    expect(control(container, 'Email me a sign-in link')).toHaveProperty('disabled', false);
  });
});

describe('the other ways', () => {
  it('leave for Google, and keep the buttons still until it opens', async () => {
    api.startGoogle.mockResolvedValue('https://accounts.example/auth');
    const container = await open('/login?returnTo=%2Freports%2Fvat');

    await clickOn(container, 'Continue with Google');

    expect(assign).toHaveBeenCalledExactlyOnceWith('https://accounts.example/auth');
    expect(keptReturnTo()).toBe('/reports/vat');
    expect(control(container, 'Sign in with a passkey')).toHaveProperty('disabled', true);
  });

  it('open the app with a passkey', async () => {
    passkeys.signInWithPasskey.mockImplementation(async (returnTo: string) => ({ returnTo }));
    const container = await open('/login?returnTo=%2Freports%2Fvat');

    await clickOn(container, 'Sign in with a passkey');

    expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('stay when no passkey was picked', async () => {
    passkeys.signInWithPasskey.mockRejectedValue(new AuthApiError('PASSKEY_CANCELLED'));
    const container = await open();

    await clickOn(container, 'Sign in with a passkey');

    expect(alert(container)).toBe('No passkey was used.');
    expect(assign).not.toHaveBeenCalled();
  });

  it('open Auth0 for the login from before, and remember where the person was going', async () => {
    const container = await open('/login?returnTo=%2Freports%2Fvat');

    await clickOn(container, 'Use the login you had before');

    expect(container.textContent).toBe('Leaving for Auth0');
    expect(keptReturnTo()).toBe('/reports/vat');
  });
});

describe('what brought the person here', () => {
  it('is told when a sign-in failed on another page', async () => {
    expect(alert(await open('/login?error=GOOGLE_CANCELLED'))).toBe(
      'Signing in with Google was cancelled.',
    );
  });

  it('never leads out of the app afterwards', async () => {
    const container = await open('/login?returnTo=https%3A%2F%2Felsewhere.example');

    await fillIn(container, 'input[type="email"]', 'dana@example.com');

    expect(api.sendSignInLink).toHaveBeenCalledWith(
      expect.objectContaining({ returnTo: ROUTES.APP_HOME }),
    );
  });

  it('is an expired session: nothing about being new here', async () => {
    const container = await open('/login?reauth=1');

    expect(container.textContent).toContain('Your session expired. Please sign in again.');
    expect(container.textContent).not.toContain('New here?');
    expect((await open()).textContent).toContain('New here?');
  });

  it('is an address that may not be theirs, which was sent a link', async () => {
    const container = await open('/login#confirm=dana%40example.com');

    expect(container.textContent).toContain(
      'To make sure that dana@example.com is yours, we sent a link there. Open it in this browser',
    );
    await clickOn(container, 'Sign in another way');
    expect(control(container, 'Email me a sign-in link')).not.toBeNull();
  });
});

it('goes on by itself once the person has signed in in another tab', async () => {
  await open('/login?returnTo=%2Freports%2Fvat');

  localStorage.setItem('accounter:session', '{"email":"dana@example.com"}');
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'accounter:session' }));
  });

  expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat');
});
