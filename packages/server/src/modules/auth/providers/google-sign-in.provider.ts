import { Inject, Injectable, InjectionToken, Optional, Scope } from 'graphql-modules';
import * as oidc from 'openid-client';
import { SignInError } from '../../../auth/sign-in-error.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { isGmailAddress } from '../helpers/caller-email.helper.js';

/** Who issues the identities. Replaced only in tests, by a server that stands in for Google. */
export const GOOGLE_ISSUER = new InjectionToken<string>('GOOGLE_ISSUER');

export const GOOGLE_CALLBACK_PATH = '/auth/google/callback';

const REQUEST_TIMEOUT_SECONDS = 10;

export type GoogleProfile = {
  /** Google's id for the person. Never changes, unlike the address. */
  subject: string;
  email: string;
  displayName: string | null;
  /**
   * Whether Google runs the address (Gmail, or a domain on Google Workspace). For any other one it
   * only knows that the person could read its mail once, which may no longer be true.
   */
  vouchesForEmail: boolean;
};

/** Signing in with Google: OpenID Connect's authorization code flow, with PKCE and a nonce. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class GoogleSignInProvider {
  private configuration: Promise<oidc.Configuration> | null = null;

  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    @Optional() @Inject(GOOGLE_ISSUER) private issuer: string | null,
  ) {}

  public get isConfigured(): boolean {
    return !!this.env.signIn?.google;
  }

  /** Where to send the browser, and what has to be remembered until it comes back. */
  public async start(state: string): Promise<{ url: string; codeVerifier: string; nonce: string }> {
    const configuration = await this.discover();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const nonce = oidc.randomNonce();
    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: `${this.env.signIn!.publicUrl}${GOOGLE_CALLBACK_PATH}`,
      scope: 'openid email profile',
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
      state,
      nonce,
      // Whoever is signed in to several Google accounts chooses one instead of getting the last.
      prompt: 'select_account',
    });
    return { url: url.href, codeVerifier, nonce };
  }

  /** Who signed in, from the query Google sent the browser back with. */
  public async finish(params: {
    query: string;
    state: string;
    codeVerifier: string;
    nonce: string;
  }): Promise<GoogleProfile> {
    const configuration = await this.discover();
    let claims: oidc.IDToken | undefined;
    try {
      const tokens = await oidc.authorizationCodeGrant(
        configuration,
        // Behind a proxy the request's own URL is not the one Google was given.
        new URL(`${GOOGLE_CALLBACK_PATH}${params.query}`, this.env.signIn!.publicUrl),
        {
          expectedState: params.state,
          expectedNonce: params.nonce,
          pkceCodeVerifier: params.codeVerifier,
          idTokenExpected: true,
        },
      );
      claims = tokens.claims();
    } catch (error) {
      throw new SignInError('GOOGLE_FAILED', { cause: withReason(error) });
    }

    const email = typeof claims?.['email'] === 'string' ? claims['email'].toLowerCase() : null;
    if (!claims || !email || claims['email_verified'] !== true) {
      throw new SignInError('GOOGLE_EMAIL_UNCONFIRMED');
    }
    return {
      subject: claims.sub,
      email,
      displayName: typeof claims['name'] === 'string' ? claims['name'] : null,
      vouchesForEmail: isGmailAddress(email) || typeof claims['hd'] === 'string',
    };
  }

  /** Google's endpoints. Fetched once; a failure is not kept, so the next sign-in tries again. */
  private discover(): Promise<oidc.Configuration> {
    const google = this.env.signIn?.google;
    if (!google) {
      throw new SignInError('METHOD_UNAVAILABLE');
    }
    this.configuration ??= oidc
      .discovery(
        new URL(this.issuer ?? 'https://accounts.google.com'),
        google.clientId,
        google.clientSecret,
        undefined,
        {
          timeout: REQUEST_TIMEOUT_SECONDS,
          execute: this.issuer?.startsWith('http://') ? [oidc.allowInsecureRequests] : [],
        },
      )
      .catch((error: unknown) => {
        this.configuration = null;
        throw new SignInError('GOOGLE_FAILED', { cause: error });
      });
    return this.configuration;
  }
}

const reasonOf = (error: oidc.ResponseBodyError | oidc.AuthorizationResponseError) =>
  [error.error, error.error_description].filter(Boolean).join(': ');

/**
 * Puts Google's reason into the message, and nothing else of its answer. The library keeps it beside
 * the message, where the log does not look: a wrong client secret would read like a code that ran out.
 */
function withReason(error: unknown): unknown {
  if (error instanceof oidc.ResponseBodyError) {
    return new Error(`Google answered with status ${error.status}, ${reasonOf(error)}`);
  }
  if (error instanceof oidc.AuthorizationResponseError) {
    return new Error(`Google sent the browser back with ${reasonOf(error)}`);
  }
  return error;
}
