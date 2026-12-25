import * as oauth from 'openid-client';
import { expect } from 'vitest';
import { APP_URL, type OAuthApp, type TestBrowser } from './sign-in-app.js';

type Registration = Partial<oauth.ClientMetadata> & { redirect_uris: string[] };

/**
 * An AI assistant that registered at our OAuth server. It is `openid-client`, which checks what the
 * server answers against the standards.
 */
export class Assistant {
  private readonly verifier = oauth.randomPKCECodeVerifier();
  private readonly state = oauth.randomState();

  private constructor(
    readonly config: oauth.Configuration,
    private readonly redirectUri: string,
    private readonly resource: string,
  ) {}

  static async register(
    { publicUrl, resourceUrl }: Pick<OAuthApp, 'publicUrl' | 'resourceUrl'>,
    metadata: Registration,
    redirectUri: string = metadata.redirect_uris[0],
  ): Promise<Assistant> {
    const config = await oauth.dynamicClientRegistration(
      new URL(publicUrl),
      metadata,
      oauth.None(),
      { algorithm: 'oauth2', execute: [oauth.allowInsecureRequests] },
    );
    return new Assistant(config, redirectUri, resourceUrl);
  }

  async authorizationUrl(params: Record<string, string> = {}): Promise<string> {
    return oauth.buildAuthorizationUrl(this.config, {
      redirect_uri: this.redirectUri,
      resource: this.resource,
      state: this.state,
      code_challenge: await oauth.calculatePKCECodeChallenge(this.verifier),
      code_challenge_method: 'S256',
      ...params,
    }).href;
  }

  trade(answer: URL, resource = this.resource) {
    return oauth.authorizationCodeGrant(
      this.config,
      answer,
      { pkceCodeVerifier: this.verifier, expectedState: this.state },
      { resource },
    );
  }

  refresh(token: string | undefined) {
    return oauth.refreshTokenGrant(this.config, token!, { resource: this.resource });
  }
}

/** Follows the assistant's link, up to the page of the web app that asks. Returns its id. */
export async function openRequest(browser: TestBrowser, url: string): Promise<string> {
  const toInteraction = await browser.request(url);
  expect(toInteraction.status).toBe(303);
  const toPage = await browser.request(toInteraction.headers.get('location')!);
  expect(toPage.status).toBe(303);
  const page = toPage.headers.get('location')!;
  expect(page).toMatch(new RegExp(`^${APP_URL}/connect/[\\w-]+$`));
  return page.split('/').at(-1)!;
}

/** What the page shows the person. */
export async function readRequest(browser: TestBrowser, uid: string) {
  return (await browser.request(`/oauth/interaction/${uid}/details`)).json();
}

/** Sends the person's answer and follows the browser back. Returns the address it ends on. */
export async function answerRequest(
  browser: TestBrowser,
  uid: string,
  answer: 'allow' | 'deny',
  access = 'READ_WRITE',
): Promise<URL> {
  const { status, body } = await browser.post(
    `/oauth/interaction/${uid}/${answer}`,
    answer === 'allow'
      ? { access, accountId: (await readRequest(browser, uid)).account.id }
      : {},
  );
  expect({ status, body }).toMatchObject({ status: 200 });
  const back = await browser.request(body.redirectTo);
  expect(back.status).toBe(303);
  return new URL(back.headers.get('location')!);
}
