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
  },
  passkeys: {
    supportsPasskeys: vi.fn<() => boolean>(),
    loadPasskeys: vi.fn(async () => ({})),
    signInWithPasskey: vi.fn(),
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
  passkey: false,
};

const assign = vi.fn<(address: string) => void>();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  api.fetchWaitingSignIn.mockResolvedValue(WAITING);
  api.sendSecondStep.mockResolvedValue({ status: 'SIGNED_IN', returnTo: '/reports/vat' });
  passkeys.supportsPasskeys.mockReturnValue(true);
  vi.spyOn(window.location, 'assign').mockImplementation(address => assign(String(address)));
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
    expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat');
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
    expect(assign).not.toHaveBeenCalled();

    await fillIn(container, 'input', '123456');
    expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat');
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
    expect(assign).toHaveBeenCalledExactlyOnceWith('/reports/vat');
  });

  it('offers no passkey in a browser without them', async () => {
    api.fetchWaitingSignIn.mockResolvedValue({ ...WAITING, passkey: true });
    passkeys.supportsPasskeys.mockReturnValue(false);

    expect(control(await open(), 'Use a passkey')).toBeNull();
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
