import { act } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError } from '../../../lib/auth-api.js';
import { ROUTES } from '../../../router/routes.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';

const { redeemSignInLink, session } = vi.hoisted(() => ({
  redeemSignInLink: vi.fn(),
  session: { opensSignedIn: false, noteArriving: vi.fn(() => true) },
}));

vi.mock('../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  redeemSignInLink,
}));
vi.mock('../../../lib/cookie-session.js', () => session);

import { EmailLinkPage } from '../email-link-page.js';

const LINK = `${ROUTES.SIGN_IN_EMAIL}#token=secret&email=dana%40example.com`;

const leave = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  session.opensSignedIn = false;
  for (const way of ['assign', 'replace'] as const) {
    vi.spyOn(window.location, way).mockImplementation(address => leave(String(address)));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Address() {
  const { pathname, hash } = useLocation();
  return <output>{pathname + hash}</output>;
}

function open(address: string): HTMLDivElement {
  return renderWithRouter(
    <>
      <Routes>
        <Route path={ROUTES.SIGN_IN_EMAIL} element={<EmailLinkPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Address />
    </>,
    { initialEntries: [address] },
  ).container;
}

const address = (container: HTMLElement): string | null | undefined =>
  container.querySelector('output')?.textContent;

describe('a link that signs in', () => {
  it('does nothing until the person clicks, since mail scanners open links too', async () => {
    const container = open(LINK);
    await act(async () => {});

    expect(container.textContent).toContain('You are signing in as dana@example.com.');
    expect(redeemSignInLink).not.toHaveBeenCalled();
    // The secret does not stay in the address bar and the history.
    expect(address(container)).toBe(ROUTES.SIGN_IN_EMAIL);
  });

  it('says when it also adds a Google account, which somebody else may have used', async () => {
    const container = open(`${LINK}&google=1`);

    expect(container.textContent).toContain(
      'If you have just used a Google account in this browser, it will sign you in from now on.',
    );
    expect(control(container, 'Sign in')).not.toBeNull();
  });

  it('is used by the click, which opens the app where the person was going', async () => {
    redeemSignInLink.mockResolvedValue({ status: 'SIGNED_IN', returnTo: '/reports/vat' });
    const container = open(LINK);

    await clickOn(container, 'Sign in');

    expect(redeemSignInLink).toHaveBeenCalledExactlyOnceWith({
      email: 'dana@example.com',
      token: 'secret',
    });
    expect(session.noteArriving).toHaveBeenCalledOnce();
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('leads to the code, when the account also asks for one', async () => {
    redeemSignInLink.mockResolvedValue({ status: 'SECOND_STEP' });
    const container = open(LINK);

    await clickOn(container, 'Sign in');

    expect(address(container)).toBe('/login#second-step');
    expect(session.noteArriving).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
  });

  it('says when it was used before, and offers another', async () => {
    redeemSignInLink.mockRejectedValue(new AuthApiError('LINK_EXPIRED'));
    const container = open(LINK);

    await clickOn(container, 'Sign in');

    expect(container.textContent).toContain('This link was already used or has expired.');
    expect(control(container, 'Sign in')).toBeNull();
    await clickOn(container, 'Get a new link');
    expect(address(container)).toBe(ROUTES.LOGIN);
  });

  it('can be tried again when the server did not take it', async () => {
    redeemSignInLink.mockRejectedValueOnce(new AuthApiError('UNREACHABLE'));
    redeemSignInLink.mockResolvedValueOnce({ status: 'SIGNED_IN', returnTo: '/charges' });
    const container = open(LINK);

    await clickOn(container, 'Sign in');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'The server could not be reached.',
    );

    await clickOn(container, 'Sign in');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/charges');
  });
});

it('a link that lost a part says so', () => {
  const container = open(`${ROUTES.SIGN_IN_EMAIL}#token=secret`);

  expect(container.textContent).toContain('This link does not work');
  expect(control(container, 'Get a new link')).not.toBeNull();
});

describe('a link that adds an address to an account', () => {
  const ADD_LINK = `${LINK}&add=1`;

  it('names the address, adds it on the click and leads back to the account', async () => {
    session.opensSignedIn = true;
    redeemSignInLink.mockResolvedValue({ status: 'ADDED', returnTo: ROUTES.ACCOUNT });
    const container = open(ADD_LINK);
    expect(container.textContent).toContain(
      'dana@example.com will be able to sign in to your account.',
    );

    await clickOn(container, 'Add to my account');

    expect(leave).toHaveBeenCalledExactlyOnceWith(ROUTES.ACCOUNT);
    // They were signed in before, and stay it.
    expect(session.noteArriving).not.toHaveBeenCalled();
  });

  it('is not spent in a browser where nobody is signed in', () => {
    const container = open(ADD_LINK);

    expect(container.textContent).toContain('It adds an address to the account that asked for it');
    expect(control(container, 'Add to my account')).toBeNull();
    expect(redeemSignInLink).not.toHaveBeenCalled();
  });

  it('says why when the session ended meanwhile', async () => {
    session.opensSignedIn = true;
    redeemSignInLink.mockRejectedValue(new AuthApiError('UNAUTHENTICATED'));
    const container = open(ADD_LINK);

    await clickOn(container, 'Add to my account');

    expect(container.textContent).toContain('It adds an address to the account that asked for it');
    await clickOn(container, 'Go to your account');
    expect(address(container)).toBe(ROUTES.ACCOUNT);
  });
});
