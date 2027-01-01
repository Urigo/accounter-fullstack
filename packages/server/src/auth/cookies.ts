import type { SignInConfig } from './config.js';

type CookieConfig = Pick<SignInConfig, 'secureCookies'>;

/**
 * The cookies this server sets. `__Host-` makes a browser refuse one that is not `Secure`, is not
 * for every path, or names a domain: no other subdomain can plant or replace it. Browsers accept
 * the prefix only over https, so local development goes without it.
 */
const cookieName = (config: CookieConfig, name: string) =>
  config.secureCookies ? `__Host-accounter_${name}` : `accounter_${name}`;

/** Holds the session's secret. */
export const sessionCookieName = (config: CookieConfig) => cookieName(config, 'session');
/** Ties a sign-in with Google to the browser that started it, until its address is confirmed. */
export const googleCookieName = (config: CookieConfig) => cookieName(config, 'google');
/** Shows that the browser proved a login of an account that asks for a second step. */
export const secondStepCookieName = (config: CookieConfig) => cookieName(config, 'second_step');

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

/**
 * A `Set-Cookie` value. `HttpOnly` keeps scripts away from it. `SameSite=Lax` keeps other sites
 * from sending it with their requests, and still lets it arrive with the redirect back from Google.
 */
export function cookieHeader(
  config: CookieConfig,
  name: string,
  value: string,
  maxAgeSeconds: number,
): string {
  return [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ...(config.secureCookies ? ['Secure'] : []),
  ].join('; ');
}

export const clearedCookieHeader = (config: CookieConfig, name: string) =>
  cookieHeader(config, name, '', 0);
