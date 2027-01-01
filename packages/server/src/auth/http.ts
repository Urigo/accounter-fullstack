import type { Injector } from 'graphql-modules';
import zod from 'zod';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import type { Browser } from '../modules/auth/providers/sign-in.provider.js';
import { UserSessionsProvider } from '../modules/auth/providers/user-sessions.provider.js';
import { getLogger, serializeError } from '../observability/log.js';
import { clientInfoOf, placeOf } from './client-info.js';
import type { SignInConfig } from './config.js';
import { readCookie, sessionCookieName } from './cookies.js';
import { SignInError } from './sign-in-error.js';

const { log } = getLogger(import.meta.url);

const MAX_BODY_BYTES = 64 * 1024;

type RunPageCall = (
  request: Request,
  serverContext: unknown,
  run: (browser: Browser) => Promise<Response>,
) => Promise<Response>;

/**
 * Runs calls that pages of ours make about signing in: checks where a call comes from, limits how
 * many arrive, finds the session of the browser, and turns a refusal into an answer.
 *
 * Every `POST` must come from a page of ours: a browser always says which origin a request is from,
 * and another site cannot change that. This is the protection against cross-site request forgery.
 */
export function pageCalls(config: SignInConfig, injector: Pick<Injector, 'get'>): RunPageCall {
  const sessions = injector.get(UserSessionsProvider);
  const rateLimits = injector.get(AuthRateLimitsProvider);

  return async (request, serverContext, run) => {
    const client = clientInfoOf(request, serverContext);
    let browser: Browser = { client, session: null };
    const origin = request.headers.get('origin') ?? '';
    if (request.method === 'POST' && !config.allowedOrigins.has(origin)) {
      const code = 'FORBIDDEN_ORIGIN';
      logRefusal(code, browser);
      const message = 'This request does not come from a page of Accounter.';
      return json({ error: { code, message } }, 403);
    }
    try {
      // Generous, since an office shares one address. Emails have a tighter limit of their own.
      const allowed = await rateLimits.allow([
        { action: 'auth', key: placeOf(client), limit: 100, windowSeconds: 5 * 60 },
      ]);
      if (!allowed) {
        throw new SignInError('RATE_LIMITED');
      }
      const secret = readCookie(request, sessionCookieName(config));
      browser = { client, session: secret ? await sessions.find(secret) : null };
      return await run(browser);
    } catch (error) {
      const { code, message, status } = report(error, browser);
      return json({ error: { code, message } }, status);
    }
  };
}

export async function readBody<Schema extends zod.ZodType>(
  request: Request,
  schema: Schema,
): Promise<zod.output<Schema>> {
  const length = Number(request.headers.get('content-length') ?? Number.NaN);
  const isJson = request.headers.get('content-type')?.split(';')[0].trim() === 'application/json';
  if (!isJson || !(length <= MAX_BODY_BYTES)) {
    throw new SignInError('BAD_REQUEST');
  }
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    throw new SignInError('BAD_REQUEST');
  }
  return body.data;
}

/** What to tell the caller about a refusal or a failure of ours. Both are logged. */
export function report(
  error: unknown,
  browser: Browser,
): { code: string; message: string; status: number } {
  if (error instanceof SignInError) {
    logRefusal(error.code, browser, error);
    return error;
  }
  log('error', 'sign-in-failed', { error: serializeError(error) });
  const message = 'Signing in is not possible right now. Try again in a minute.';
  return { code: 'UNAVAILABLE', message, status: 503 };
}

/** The record of who was not let in. It is a warning when something other than the person failed. */
function logRefusal(
  code: string,
  { client, session }: Browser,
  { cause, userId }: { cause?: unknown; userId?: string } = {},
): void {
  log(cause ? 'warn' : 'info', 'sign-in-refused', {
    code,
    userId: userId ?? session?.userId,
    ipAddress: client.ipAddress,
    ...(cause ? { error: serializeError(cause) } : {}),
  });
}

export function json(body: unknown, init: number | { cookies: string[] } = 200): Response {
  const status = typeof init === 'number' ? init : 200;
  const response = Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  return typeof init === 'number' ? response : withCookies(response, init.cookies);
}

export function notFound(): Response {
  return json({ error: { code: 'NOT_FOUND', message: 'There is nothing here.' } }, 404);
}

export function withCookies(response: Response, cookies: string[]): Response {
  for (const cookie of cookies) {
    response.headers.append('Set-Cookie', cookie);
  }
  return response;
}
