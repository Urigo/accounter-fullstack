// @vitest-environment happy-dom

import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { LANDING_ACCESS_ANCHOR } from '../landing/landing-anchors.js';
import { LoginPage } from '../login-page.js';

const { loginWithRedirectMock } = vi.hoisted(() => ({
  loginWithRedirectMock: vi.fn(() => Promise.resolve()),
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

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it('says who can sign in, without the name of the sign-in provider', () => {
    const container = open();

    expect(container.textContent).toContain(
      'Sign in with the email address of your workspace or of your invitation.',
    );
    expect(container.textContent).not.toMatch(/auth0/i);
  });

  it('sends a visitor without a workspace to where the landing page says how to get one', () => {
    const container = open();
    const link = [...container.querySelectorAll('a')].find(
      anchor => anchor.textContent === 'See how to get access',
    );

    expect(container.textContent).toContain('Workspaces are opened by invitation.');
    // The interface is English in a test: the English landing page.
    expect(link?.getAttribute('href')).toBe(`/en#${LANDING_ACCESS_ANCHOR}`);
  });

  it('starts the sign-in from its button', () => {
    const container = open();
    const button = container.querySelector('button');

    expect(button?.textContent).toBe('Continue to sign in');
    act(() => button?.click());
    expect(loginWithRedirectMock).toHaveBeenCalledTimes(1);
  });

  it('does not tell someone whose session expired how to get a workspace', () => {
    const container = open('/login?reauth=1');

    expect(container.textContent).toContain('Your session expired. Please sign in again.');
    expect(container.textContent).not.toContain('Workspaces are opened by invitation.');
    expect(container.querySelector(`a[href$="#${LANDING_ACCESS_ANCHOR}"]`)).toBeNull();
  });
});
