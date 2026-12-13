import type { Page } from 'playwright';
import type { z } from 'zod';
import type { $ZodIssue } from 'zod/v4/core';

/** The signed-in web app; its API is served from the same origin. */
export const PAYONEER_APP_URL = 'https://myaccount.payoneer.com/ma/';
/** Under the session's `apiBase`. */
export const PAYONEER_ACTIVITY_API = '/gw-activity/api';

/**
 * What every Payoneer fetcher returns: the response as Payoneer sent it, plus the outcome of
 * checking it against the schema. `data` is returned even when validation fails, so nothing
 * is lost; a caller that needs the guarantee checks `isValid` (`null` when validation is off).
 */
export type PayoneerResult<T> = {
  data: T;
  isValid: boolean | null;
  errors: $ZodIssue[] | null;
};

export class PayoneerRequestError extends Error {
  constructor(
    message: string,
    /** The path called, without its query (which can carry account data). */
    readonly details: { path: string; status?: number },
  ) {
    super(message);
    this.name = 'PayoneerRequestError';
  }
}

export function validate<TSchema extends z.ZodType>(
  schema: TSchema,
  raw: unknown,
  validateSchema: boolean,
): PayoneerResult<z.infer<TSchema>> {
  if (!validateSchema) {
    return { data: raw as z.infer<TSchema>, isValid: null, errors: null };
  }
  const validation = schema.safeParse(raw);
  return {
    data: raw as z.infer<TSchema>,
    isValid: validation.success,
    errors: validation.success ? null : validation.error.issues,
  };
}

/** The API's single credential, read off the web app's own first API call after sign-in. */
export type PayoneerSession = {
  /** The `Authorization` header value. */
  authorization: string;
  /** The Payoneer account holder ID (`Payo_Entity_Id`), the account the session reads. */
  accountId: string;
  /**
   * Where the app calls its API gateways, taken from the call the session was read off: the
   * page's own origin, plus `/api-v1` on `account.payoneer.com`
   * (`https://account.payoneer.com/api-v1/gw-activity/…`) but not on `myaccount.payoneer.com`
   * (`https://myaccount.payoneer.com/gw-activity/…`).
   */
  apiBase: string;
};

type InPageResponse = { status: number; text: string };

/**
 * GETs a Payoneer web-app API path from inside the signed-in page, the way the app itself
 * does: its cookies plus the session's `Authorization` header (without it the gateway answers
 * 401 "Application is not registered"). Read-only: only GETs are ever made.
 */
export async function getJson(
  page: Page,
  session: PayoneerSession,
  path: string,
  query: Record<string, string>,
): Promise<unknown> {
  const url = `${session.apiBase}${path}?${new URLSearchParams(query).toString()}`;
  const response = await page.evaluate(
    async ({ url, authorization }): Promise<InPageResponse> => {
      const result = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'application/json', Authorization: authorization },
      });
      return { status: result.status, text: await result.text() };
    },
    { url, authorization: session.authorization },
  );

  if (response.status === 401 || response.status === 403) {
    throw new PayoneerRequestError(
      `Payoneer refused the request (HTTP ${response.status}); the session has probably expired`,
      { path, status: response.status },
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw new PayoneerRequestError(`Payoneer request failed with HTTP ${response.status}`, {
      path,
      status: response.status,
    });
  }
  try {
    return JSON.parse(response.text) as unknown;
  } catch {
    throw new PayoneerRequestError('Payoneer answered with something that is not JSON', {
      path,
      status: response.status,
    });
  }
}
