import { randomUUID } from 'node:crypto';
import { errors, type ClientMetadata, type Provider } from 'oidc-provider';
import zod from 'zod';
import { isLoopbackUrl } from '../config.js';

const MAX_NAME_LENGTH = 100;

const request = zod.object({
  client_name: zod.string().optional().catch(undefined),
  redirect_uris: zod.array(zod.string().min(1).max(2000)).min(1).max(20),
});

/** Schemes that run or open something in the browser itself, instead of an app. */
const BROWSER_SCHEMES = new Set([
  'about:',
  'blob:',
  'data:',
  'file:',
  'filesystem:',
  'javascript:',
  'vbscript:',
  'view-source:',
]);

/** Whether an answer sent there reaches the app, and nobody on the way. */
function isSafeRedirect(uri: string): boolean {
  const url = URL.parse(uri);
  if (!url || uri.includes('#') || url.username || url.password) {
    return false;
  }
  switch (url.protocol) {
    case 'https:':
      return !isLoopbackUrl(uri);
    case 'http:':
      return isLoopbackUrl(uri);
    default:
      // An app on the person's computer or phone, such as `cursor://`.
      return !BROWSER_SCHEMES.has(url.protocol);
  }
}

/** The name goes on the page where a person decides, so nothing in it may hide or reorder text. */
function cleanName(name: string | undefined): string | undefined {
  return (
    name
      ?.replaceAll(/\p{C}/gu, '')
      .replaceAll(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_NAME_LENGTH)
      .trim() || undefined
  );
}

export type RegistrationError = { error: string; error_description: string };

/**
 * Reads what an app says about itself when it registers (RFC 7591). Anyone may register one, so the
 * app chooses only its name and where answers go. Everything else it asks for gets our answer: it is
 * an app that keeps no secret and uses the one flow we have. The library's own registration would
 * also accept, and fetch, addresses that the app names.
 */
export async function readRegistration(
  body: unknown,
  provider: Provider,
): Promise<{ client: ClientMetadata } | { refused: RegistrationError }> {
  const parsed = request.safeParse(body);
  if (!parsed.success) {
    return {
      refused: {
        error: 'invalid_client_metadata',
        error_description: 'redirect_uris must list 1 to 20 addresses',
      },
    };
  }
  const { redirect_uris } = parsed.data;
  const unsafe = redirect_uris.find(uri => !isSafeRedirect(uri));
  if (unsafe) {
    return {
      refused: {
        error: 'invalid_redirect_uri',
        error_description:
          'Each redirect URI must use https, http on localhost, or a scheme of the app, and have no fragment',
      },
    };
  }

  const name = cleanName(parsed.data.client_name);
  const client: ClientMetadata = {
    client_id: randomUUID(),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(name ? { client_name: name } : {}),
    redirect_uris: [...new Set(redirect_uris)],
    // For a native app the port of a localhost address may differ each time.
    application_type: redirect_uris.every(uri => uri.startsWith('https:')) ? 'web' : 'native',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
  try {
    await provider.Client.validate(client);
  } catch (error) {
    if (error instanceof errors.OIDCProviderError) {
      return {
        refused: {
          error: error.error,
          error_description: error.error_description ?? error.message,
        },
      };
    }
    throw error;
  }
  return { client };
}
