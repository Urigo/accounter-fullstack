import { act } from 'react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, type WaitingSignIn } from '../../../lib/auth-api.js';
import { ROUTES } from '../../../router/routes.js';
import { clickOn, control, fillIn } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { SignInPage } from '../sign-in-page.js';

/** The sign-in screen when the account also asks for a code. */

const { api, passkeys } = vi.hoisted(() => ({
  api: {
    fetchSignInMethods: vi.fn(async () => ({ google: true, email: false, passkey: false })),
    fetchWaitingSignIn: vi.fn(),
    sendSecondStep: vi.fn(),
    startFirstAuthenticatorApp: vi.fn(),
    addFirstAuthenticatorApp: vi.fn(),
  },
  passkeys: {
    supportsPasskeys: vi.fn<() => boolean>(),
    loadPasskeys: vi.fn(async () => ({})),
    signInWithPasskey: vi.fn(),
    addFirstPasskey: vi.fn(),
  },
}));

vi.mock('../../../lib/auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...api,
}));
vi.mock('../../../lib/passkeys.js', () => passkeys);

const WAITING: WaitingSignIn = {
  email: 'dana@example.com',
  returnTo: '/reports/vat',
  app: true,
  passkey: false,
};

const leave = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  api.fetchWaitingSignIn.mockResolvedValue(WAITING);
  api.sendSecondStep.mockResolvedValue({ status: 'SIGNED_IN', returnTo: '/reports/vat' });
  passkeys.supportsPasskeys.mockReturnValue(true);
  for (const way of ['assign', 'replace'] as const) {
    vi.spyOn(window.location, way).mockImplementation(address => leave(String(address)));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function open(): Promise<HTMLDivElement> {
  const { container } = renderWithRouter(
    <Routes>
      <Route path={ROUTES.LOGIN} element={<SignInPage />} />
    </Routes>,
    { initialEntries: [ROUTES.SECOND_STEP] },
  );
  // The server says whose sign-in it is.
  await act(async () => {});
  return container;
}

const alert = (container: HTMLElement): string | undefined =>
  container.querySelector('[role="alert"]')?.textContent;

const field = (container: HTMLElement): HTMLInputElement => container.querySelector('input')!;

/** The form focuses its field a moment after it appears or was emptied. */
const expectReadyToType = (container: HTMLElement): Promise<void> =>
  vi.waitFor(() => expect(document.activeElement).toBe(field(container)));

describe('a code from the app', () => {
  it('opens the page the person was going to', async () => {
    const container = await open();
    expect(container.textContent).toContain('You are signing in as dana@example.com.');
    // So that a phone shows its digits, and a password manager offers the code.
    expect(field(container).inputMode).toBe('numeric');
    expect(field(container).autocomplete).toBe('one-time-code');
    await expectReadyToType(container);

    await fillIn(container, 'input', ' 123 456 ');

    expect(api.sendSecondStep).toHaveBeenCalledExactlyOnceWith('123 456');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
    // Nothing more to do here while the app opens.
    expect(control(container, 'Sign in')).toHaveProperty('disabled', true);
  });

  it('can be entered again when it was wrong, in an empty field', async () => {
    api.sendSecondStep.mockRejectedValueOnce(new AuthApiError('CODE_WRONG'));
    const container = await open();

    await fillIn(container, 'input', '000000');

    expect(alert(container)).toBe('This code is wrong, or it was used before.');
    expect(field(container).value).toBe('');
    await expectReadyToType(container);
    expect(leave).not.toHaveBeenCalled();

    await fillIn(container, 'input', '123456');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('is asked for before anything is sent', async () => {
    const container = await open();

    await fillIn(container, 'input', '  ');

    expect(api.sendSecondStep).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot="form-message"]')?.textContent).toBe(
      'Enter the code',
    );
  });
});

describe('without the app', () => {
  it('takes a recovery code, and keeps it for a typo to be corrected', async () => {
    api.sendSecondStep.mockRejectedValueOnce(new AuthApiError('CODE_WRONG'));
    const container = await open();

    await clickOn(container, 'Use a recovery code');
    expect(container.textContent).toContain('Each recovery code works once.');
    expect(field(container).inputMode).toBe('text');
    await fillIn(container, 'input', 'ABCD-EFGH-JKMN-PQRS');

    expect(api.sendSecondStep).toHaveBeenCalledExactlyOnceWith('ABCD-EFGH-JKMN-PQRS');
    expect(field(container).value).toBe('ABCD-EFGH-JKMN-PQRS');

    await clickOn(container, 'Use the authenticator app');
    expect(field(container).value).toBe('');
    expect(field(container).inputMode).toBe('numeric');
  });

  it('takes a passkey of somebody who has one', async () => {
    expect(control(await open(), 'Use a passkey')).toBeNull();

    api.fetchWaitingSignIn.mockResolvedValue({ ...WAITING, passkey: true });
    passkeys.signInWithPasskey.mockImplementation(async (returnTo: string) => ({ returnTo }));
    const container = await open();
    await clickOn(container, 'Use a passkey');

    expect(passkeys.signInWithPasskey).toHaveBeenCalledExactlyOnceWith('/reports/vat');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('offers no passkey in a browser without them', async () => {
    api.fetchWaitingSignIn.mockResolvedValue({ ...WAITING, passkey: true });
    passkeys.supportsPasskeys.mockReturnValue(false);

    expect(control(await open(), 'Use a passkey')).toBeNull();
  });
});

describe('with a passkey alone', () => {
  beforeEach(() => {
    api.fetchWaitingSignIn.mockResolvedValue({ ...WAITING, app: false, passkey: true });
  });

  it('asks for the passkey, and for no code of an app', async () => {
    passkeys.signInWithPasskey.mockImplementation(async (returnTo: string) => ({ returnTo }));
    const container = await open();
    expect(container.textContent).toContain('You are signing in as dana@example.com.');
    expect(container.querySelector('input')).toBeNull();

    await clickOn(container, 'Use a passkey');

    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('takes a recovery code when the passkey is lost', async () => {
    const container = await open();

    await clickOn(container, 'Use a recovery code');
    expect(control(container, 'Use the authenticator app')).toBeNull();
    expect(control(container, 'Use a passkey')).not.toBeNull();
    await fillIn(container, 'input', 'ABCD-EFGH-JKMN-PQRS');

    expect(api.sendSecondStep).toHaveBeenCalledExactlyOnceWith('ABCD-EFGH-JKMN-PQRS');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('asks for a recovery code at once in a browser without passkeys', async () => {
    passkeys.supportsPasskeys.mockReturnValue(false);
    const container = await open();

    expect(container.textContent).toContain('your passkey, which this browser cannot use.');
    expect(field(container).inputMode).toBe('text');
    expect(control(container, 'Use a recovery code')).toBeNull();
  });
});

describe('with nothing set up yet, where that is needed', () => {
  const APP = {
    token: 'app-token',
    secret: 'JBSWY3DPEHPK3PXP',
    address: 'otpauth://totp/Accounter:dana%40example.com?secret=JBSWY3DPEHPK3PXP',
  };
  const SIGNED_IN = {
    status: 'SIGNED_IN',
    returnTo: '/reports/vat',
    recoveryCodes: ['AAAA-BBBB-CCCC-DDDD', 'EEEE-FFFF-GGGG-HHHH'],
  };
  /** The page that sets one up has a chunk of its own. */
  const openSetUp = async (): Promise<HTMLDivElement> => {
    const container = await open();
    await act(() => vi.dynamicImportSettled());
    return container;
  };
  const codesShown = (container: HTMLElement): string[] =>
    [...container.querySelectorAll('li')].map(({ textContent }) => textContent);

  beforeEach(() => {
    api.fetchWaitingSignIn.mockResolvedValue({ ...WAITING, app: false });
    api.startFirstAuthenticatorApp.mockResolvedValue(APP);
    api.addFirstAuthenticatorApp.mockResolvedValue(SIGNED_IN);
    passkeys.addFirstPasskey.mockResolvedValue(SIGNED_IN);
  });

  it('sets up a passkey, and shows the recovery codes before the page asked for', async () => {
    window.history.replaceState(null, '', ROUTES.SECOND_STEP);
    const container = await openSetUp();
    expect(container.textContent).toContain('You are signing in as dana@example.com.');

    await clickOn(container, 'Set up a passkey');

    expect(codesShown(container)).toEqual(SIGNED_IN.recoveryCodes);
    // The person is signed in, but the codes are not shown again. Loading the page opens the app.
    expect(leave).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe(ROUTES.HOME);
    expect(sessionStorage.getItem('accounter:arriving')).toBe('1');
    await clickOn(container, 'I kept them');
    expect(leave).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('keeps the recovery codes on the page when another tab finds the person signed in', async () => {
    const container = await openSetUp();
    await clickOn(container, 'Set up a passkey');

    localStorage.setItem('accounter:session', '{"email":"dana@example.com"}');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'accounter:session' }));
    });

    expect(leave).not.toHaveBeenCalled();
    expect(codesShown(container)).toEqual(SIGNED_IN.recoveryCodes);
  });

  it('sets up an app with its first code', async () => {
    const container = await openSetUp();

    await clickOn(container, 'Set up an authenticator app');
    expect(container.querySelector('svg title')?.textContent).toBe(
      'QR code for your authenticator app',
    );
    await fillIn(container, 'input[name="code"]', '123456');

    expect(api.addFirstAuthenticatorApp).toHaveBeenCalledExactlyOnceWith({
      token: 'app-token',
      code: '123456',
    });
    expect(codesShown(container)).toEqual(SIGNED_IN.recoveryCodes);
  });

  it('takes another code when the first one was wrong, or the other way', async () => {
    api.addFirstAuthenticatorApp.mockRejectedValueOnce(new AuthApiError('CODE_WRONG'));
    const container = await openSetUp();
    await clickOn(container, 'Set up an authenticator app');

    await fillIn(container, 'input[name="code"]', '000000');
    expect(alert(container)).toBe('This code is wrong, or it was used before.');
    expect(container.querySelector('svg title')).not.toBeNull();

    await clickOn(container, 'Back');
    expect(alert(container)).toBeUndefined();
    await clickOn(container, 'Set up a passkey');
    expect(codesShown(container)).toEqual(SIGNED_IN.recoveryCodes);
  });

  it('stays where it was when no passkey was made', async () => {
    passkeys.addFirstPasskey.mockRejectedValueOnce(new AuthApiError('PASSKEY_CANCELLED'));
    const container = await openSetUp();

    await clickOn(container, 'Set up a passkey');

    expect(alert(container)).toBe('No passkey was used.');
    expect(control(container, 'Set up an authenticator app')).not.toBeNull();
  });

  it('offers only the app in a browser without passkeys', async () => {
    passkeys.supportsPasskeys.mockReturnValue(false);
    const container = await openSetUp();

    expect(control(container, 'Set up a passkey')).toBeNull();
    expect(control(container, 'Set up an authenticator app')).not.toBeNull();
  });

  it('starts again when it took too long', async () => {
    api.startFirstAuthenticatorApp.mockRejectedValue(new AuthApiError('STEP_EXPIRED'));
    const container = await openSetUp();

    await clickOn(container, 'Set up an authenticator app');

    expect(container.textContent).toContain('This took too long. Start again.');
    expect(control(container, 'Sign in again')).not.toBeNull();
  });
});

describe('starting again', () => {
  it('is all that is left when it took too long', async () => {
    api.sendSecondStep.mockRejectedValue(new AuthApiError('STEP_EXPIRED'));
    const container = await open();

    await fillIn(container, 'input', '123456');

    expect(container.textContent).toContain('This took too long. Start again.');
    expect(container.querySelector('input')).toBeNull();
    await clickOn(container, 'Sign in again');
    await act(async () => {});
    expect(control(container, 'Continue with Google')).not.toBeNull();
  });

  it('is all that is left in a browser that did no first step', async () => {
    api.fetchWaitingSignIn.mockRejectedValue(new AuthApiError('STEP_EXPIRED'));

    expect(control(await open(), 'Sign in again')).not.toBeNull();
  });

  it('is possible at any time', async () => {
    const container = await open();

    await clickOn(container, 'Sign in another way');
    await act(async () => {});

    expect(control(container, 'Continue with Google')).not.toBeNull();
  });
});

it('asks the server again when it gave no answer', async () => {
  api.fetchWaitingSignIn.mockRejectedValueOnce(new AuthApiError('UNREACHABLE'));
  const container = await open();
  expect(alert(container)).toContain('The server could not be reached');

  await clickOn(container, 'Try again');

  expect(container.textContent).toContain('You are signing in as dana@example.com.');
});
