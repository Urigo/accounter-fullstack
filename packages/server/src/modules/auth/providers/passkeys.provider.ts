import { Inject, Injectable, Scope } from 'graphql-modules';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { ClientInfo } from '../../../auth/client-info.js';
import type { SignInConfig } from '../../../auth/config.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { AuthFlowsProvider } from './auth-flows.provider.js';
import { UserAccountsProvider } from './user-accounts.provider.js';

const CHALLENGE_TTL_SECONDS = 5 * 60;

/**
 * Passkeys (WebAuthn). User verification is required both ways, so signing in takes the device and
 * the person: its fingerprint reader, face recognition or PIN. That makes a passkey two factors.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class PasskeysProvider {
  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private flows: AuthFlowsProvider,
    private accounts: UserAccountsProvider,
  ) {}

  /** Asks for any passkey of this site: nobody types who they are first. */
  public async signInOptions(): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const options = await generateAuthenticationOptions({
      rpID: this.config.passkeyRpId,
      userVerification: 'required',
      timeout: CHALLENGE_TTL_SECONDS * 1000,
    });
    await this.flows.start({
      kind: 'PASSKEY_SIGN_IN',
      token: options.challenge,
      data: {},
      ttlSeconds: CHALLENGE_TTL_SECONDS,
    });
    return options;
  }

  /** The passkey that answered the challenge. {@link UserAccountsProvider.usePasskey} signs in with it. */
  public async verify(
    response: AuthenticationResponseJSON,
  ): Promise<{ id: string; userId: string; counter: number }> {
    const passkey = await this.accounts.findPasskey(String(response.id));
    if (!passkey) {
      throw new SignInError('PASSKEY_UNKNOWN');
    }
    const { newCounter } = await this.verified(async () => {
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        response,
        expectedChallenge: async challenge =>
          !!(await this.flows.take('PASSKEY_SIGN_IN', challenge)),
        expectedOrigin: [...this.config.allowedOrigins],
        expectedRPID: this.config.passkeyRpId,
        requireUserVerification: true,
        credential: {
          id: passkey.credential_id,
          publicKey: new Uint8Array(passkey.public_key),
          counter: Number(passkey.counter),
          transports: passkey.transports as AuthenticatorTransport[],
        },
      });
      return verified ? authenticationInfo : null;
    });
    return { id: passkey.id, userId: passkey.user_id, counter: newCounter };
  }

  /** For a signed-in person who adds a passkey. */
  public async registrationOptions(
    userId: string,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const [account, passkeys] = await Promise.all([
      this.accounts.get(userId),
      this.accounts.listPasskeys(userId),
    ]);
    const options = await generateRegistrationOptions({
      rpName: 'Accounter',
      rpID: this.config.passkeyRpId,
      userID: new TextEncoder().encode(userId),
      userName: account?.email ?? 'Accounter',
      userDisplayName: account?.display_name ?? account?.email ?? 'Accounter',
      timeout: CHALLENGE_TTL_SECONDS * 1000,
      // The same device is not registered twice.
      excludeCredentials: passkeys.map(passkey => ({
        id: passkey.credential_id,
        transports: passkey.transports as AuthenticatorTransport[],
      })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    await this.flows.start({
      kind: 'PASSKEY_REGISTRATION',
      token: options.challenge,
      userId,
      data: {},
      ttlSeconds: CHALLENGE_TTL_SECONDS,
    });
    return options;
  }

  public async register(params: {
    userId: string;
    response: RegistrationResponseJSON;
    name: string;
    client: ClientInfo;
  }): Promise<void> {
    const { credential, credentialBackedUp } = await this.verified(async () => {
      const { verified, registrationInfo } = await verifyRegistrationResponse({
        response: params.response,
        expectedChallenge: async challenge => {
          const flow = await this.flows.take('PASSKEY_REGISTRATION', challenge);
          return flow?.userId === params.userId;
        },
        expectedOrigin: [...this.config.allowedOrigins],
        expectedRPID: this.config.passkeyRpId,
        requireUserVerification: true,
      });
      return verified ? registrationInfo : null;
    });
    await this.accounts.addPasskey(
      {
        userId: params.userId,
        credentialId: credential.id,
        publicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports ?? [],
        name: params.name,
        synced: credentialBackedUp,
      },
      params.client,
    );
  }

  /** The library throws for a malformed answer and says `verified: false` for a wrong signature. */
  private async verified<T>(verify: () => Promise<T | null | undefined>): Promise<T> {
    let result: T | null | undefined;
    try {
      result = await verify();
    } catch (error) {
      throw new SignInError('PASSKEY_FAILED', { cause: error });
    }
    if (!result) {
      throw new SignInError('PASSKEY_FAILED');
    }
    return result;
  }

  private get config(): SignInConfig {
    if (!this.env.signIn) {
      throw new SignInError('METHOD_UNAVAILABLE');
    }
    return this.env.signIn;
  }
}
