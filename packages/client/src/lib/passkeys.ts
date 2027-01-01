import type {
  PublicKeyCredentialCreationOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import {
  addFirstPasskeyResponse,
  addPasskeyResponse,
  AuthApiError,
  firstPasskeyOptions,
  passkeyCreationOptions,
  passkeySignInOptions,
  signInWithPasskeyResponse,
  type SignedIn,
  type SignedInWithCodes,
} from './auth-api.js';

/** Whether this browser knows passkeys at all. */
export const supportsPasskeys = (): boolean => typeof window.PublicKeyCredential === 'function';

/**
 * The WebAuthn library, loaded when it is first needed. Call it ahead, where a passkey button is
 * shown: Safari wants the passkey prompt right after the click.
 */
export const loadPasskeys = (): Promise<typeof import('@simplewebauthn/browser')> =>
  import('@simplewebauthn/browser');

/** Asks for a passkey, and signs in with the one the person picks. */
export async function signInWithPasskey(returnTo: string): Promise<SignedIn> {
  const [{ startAuthentication }, optionsJSON] = await Promise.all([
    loadPasskeys(),
    passkeySignInOptions(),
  ]);
  const response = await startAuthentication({ optionsJSON }).catch(refusedByBrowser);
  return signInWithPasskeyResponse({ response, returnTo });
}

/** Makes a passkey on this device, or on one the person picks, for the account they are in. */
export async function addPasskey(name: string): Promise<void> {
  const response = await makePasskey(passkeyCreationOptions);
  await addPasskeyResponse({ response, name });
}

/** Makes one for a person who cannot sign in before they have a second step, and signs them in. */
export async function addFirstPasskey(): Promise<SignedInWithCodes> {
  return addFirstPasskeyResponse(await makePasskey(firstPasskeyOptions));
}

async function makePasskey(
  fetchOptions: () => Promise<PublicKeyCredentialCreationOptionsJSON>,
): Promise<RegistrationResponseJSON> {
  const [{ startRegistration }, optionsJSON] = await Promise.all([loadPasskeys(), fetchOptions()]);
  return startRegistration({ optionsJSON }).catch(refusedByBrowser);
}

/** The browser's reasons are kept vague on purpose: cancelled, timed out and no passkey are one. */
function refusedByBrowser(error: unknown): never {
  const name = error instanceof Error ? error.name : '';
  const code =
    name === 'NotAllowedError' || name === 'AbortError'
      ? 'PASSKEY_CANCELLED'
      : name === 'InvalidStateError'
        ? 'PASSKEY_EXISTS'
        : 'PASSKEY_FAILED';
  throw new AuthApiError(code, { cause: error });
}
