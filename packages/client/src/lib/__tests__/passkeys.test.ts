import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authErrorCode } from '../auth-api.js';
import { addFirstPasskey, addPasskey, signInWithPasskey } from '../passkeys.js';

const { startAuthentication, startRegistration, api } = vi.hoisted(() => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
  api: {
    passkeySignInOptions: vi.fn(),
    passkeyCreationOptions: vi.fn(),
    signInWithPasskeyResponse: vi.fn(),
    addPasskeyResponse: vi.fn(),
    firstPasskeyOptions: vi.fn(),
    addFirstPasskeyResponse: vi.fn(),
  },
}));

vi.mock('@simplewebauthn/browser', () => ({ startAuthentication, startRegistration }));
vi.mock('../auth-api.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  ...api,
}));

/** What a browser throws when it hands over no passkey. */
const refusal = (name: string): Error => Object.assign(new Error('refused'), { name });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('signing in with a passkey', () => {
  it("answers the server's challenge with the passkey the person picked", async () => {
    const outcome = { status: 'SIGNED_IN', returnTo: '/charges' };
    api.passkeySignInOptions.mockResolvedValue({ challenge: 'c' });
    startAuthentication.mockResolvedValue({ id: 'passkey' });
    api.signInWithPasskeyResponse.mockResolvedValue(outcome);

    await expect(signInWithPasskey('/charges')).resolves.toEqual(outcome);

    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: 'c' } });
    expect(api.signInWithPasskeyResponse).toHaveBeenCalledWith({
      response: { id: 'passkey' },
      returnTo: '/charges',
    });
  });

  it.each([
    // The browser does not say which: no passkey here, cancelled, or waited too long.
    ['NotAllowedError', 'PASSKEY_CANCELLED'],
    ['AbortError', 'PASSKEY_CANCELLED'],
    ['SecurityError', 'PASSKEY_FAILED'],
  ])('fails on %s with %s, and asks the server nothing', async (name, code) => {
    startAuthentication.mockRejectedValue(refusal(name));

    const error = await signInWithPasskey('/charges').catch((reason: unknown) => reason);

    expect(authErrorCode(error)).toBe(code);
    expect(api.signInWithPasskeyResponse).not.toHaveBeenCalled();
  });
});

describe('adding a passkey', () => {
  it('sends the new passkey with the name the person gave it', async () => {
    api.passkeyCreationOptions.mockResolvedValue({ challenge: 'c' });
    startRegistration.mockResolvedValue({ id: 'new' });

    await addPasskey('Laptop');

    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: 'c' } });
    expect(api.addPasskeyResponse).toHaveBeenCalledWith({
      response: { id: 'new' },
      name: 'Laptop',
    });
  });

  it('signs in a person who needs one to get in, and brings their recovery codes', async () => {
    const outcome = { status: 'SIGNED_IN', returnTo: '/charges', recoveryCodes: ['AAAA'] };
    api.firstPasskeyOptions.mockResolvedValue({ challenge: 'first' });
    startRegistration.mockResolvedValue({ id: 'new' });
    api.addFirstPasskeyResponse.mockResolvedValue(outcome);

    await expect(addFirstPasskey()).resolves.toEqual(outcome);

    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: { challenge: 'first' } });
    expect(api.addFirstPasskeyResponse).toHaveBeenCalledWith({ id: 'new' });
  });

  it('says when this device already has one', async () => {
    startRegistration.mockRejectedValue(refusal('InvalidStateError'));

    const error = await addPasskey('Laptop').catch((reason: unknown) => reason);

    expect(authErrorCode(error)).toBe('PASSKEY_EXISTS');
    expect(api.addPasskeyResponse).not.toHaveBeenCalled();
  });
});
