import type { CORSOptions } from 'graphql-yoga';

/**
 * How long a browser may reuse a CORS preflight answer, in seconds. The web app is on another
 * origin than the API, and its requests carry headers of their own, so each one needs a preflight
 * first: a full extra round trip to the server. Without this header browsers keep the answer for
 * only a few seconds (Chrome: 5). Chrome caps it at 2 hours, Firefox at 24.
 */
export const CORS_PREFLIGHT_MAX_AGE_SECONDS = 2 * 60 * 60;

/**
 * Any origin may call the API, but only one of `allowedOrigins` with cookies: the browser then
 * keeps the session cookie out of every other site's requests, and the answers to it from their
 * scripts. Other origins still work with a token in a header, which nobody can send by accident.
 *
 * Browsers may cache the preflight. A cached one covers one URL, which is why the web app sends
 * every operation to the same URL as a POST (`preferGetMethod: false`); both methods are listed so
 * a cached answer covers either.
 */
export function corsOptionsFor(
  allowedOrigins: ReadonlySet<string>,
): (request: Request) => CORSOptions {
  return request => ({
    // Echoes the caller's origin.
    origin: '*',
    credentials: allowedOrigins.has(request.headers.get('origin') ?? ''),
    methods: ['GET', 'POST'],
    maxAge: CORS_PREFLIGHT_MAX_AGE_SECONDS,
  });
}
