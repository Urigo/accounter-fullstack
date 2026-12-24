// @vitest-environment happy-dom

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { LANDING_ACCESS_ANCHOR } from '../landing/landing-anchors.js';
import { LoginPage } from '../login-page.js';

const { loginWithRedirectMock } = vi.hoisted(() => ({
  loginWithRedirectMock: vi.fn((_options?: unknown) => Promise.resolve()),
}));

vi.mock('@auth0/auth0-react', () => ({
  useAuth0: () => ({
    isAuthenticated: false,
    isLoading: false,
    loginWithRedirect: loginWithRedirectMock,
  }),
}));

function open(address = '/login'): HTMLDivElement {
  return renderWithRouter(<LoginPage />, { initialEntries: [address] }).container;
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find(button => button.textContent === name);
}

/** What the last sign-in sent to the hosted sign-in. */
function authorizationParams(): unknown {
  const [options] = loginWithRedirectMock.mock.calls.at(-1) ?? [];
  return (options as { authorizationParams?: unknown } | undefined)?.authorizationParams;
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('says who can sign in, without the name of the sign-in provider', () => {
    const container = open();

    expect(container.textContent).toContain(
      'Sign in with the email address you use for Accounter, or the one you were invited with.',
    );
    expect(container.textContent).not.toMatch(/auth0/i);
  });

  it('points a newcomer at where the landing page says how to get a workspace', () => {
    const container = open();
    const link = [...container.querySelectorAll('a')].find(
      anchor => anchor.textContent === 'See how to get access',
    );

    expect(container.textContent).toContain(
      'New here? Create a login and request a workspace for your company.',
    );
    // The interface is English in a test: the English landing page.
    expect(link?.getAttribute('href')).toBe(`/en#${LANDING_ACCESS_ANCHOR}`);
  });

  it('starts the sign-in from its button', () => {
    const container = open();
    const button = buttonNamed(container, 'Continue to sign in');

    act(() => button?.click());
    expect(loginWithRedirectMock).toHaveBeenCalledTimes(1);
    expect(authorizationParams()).not.toHaveProperty('screen_hint');
  });

  it('opens the sign-up form for someone who has no login yet', () => {
    const container = open();
    const button = buttonNamed(container, 'Create a login');

    act(() => button?.click());
    expect(loginWithRedirectMock).toHaveBeenCalledTimes(1);
    expect(authorizationParams()).toMatchObject({ screen_hint: 'signup' });
  });

  it('does not offer a new login to someone whose session expired', () => {
    const container = open('/login?reauth=1');

    expect(container.textContent).toContain('Your session expired. Please sign in again.');
    expect(buttonNamed(container, 'Create a login')).toBeUndefined();
    expect(container.querySelector(`a[href$="#${LANDING_ACCESS_ANCHOR}"]`)).toBeNull();
  });
});
