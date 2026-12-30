import type { InPageResponse } from '../../utils/fetch.js';

/** An answer with a status or a body of its own, for the cases `inPageResponse` does not make. */
class BankAnswer implements InPageResponse {
  constructor(
    readonly status: number,
    readonly text: string,
  ) {}
}

/** The bank's JSON error `body`, sent with a failed `status`. */
export const failedAnswer = (status: number, body: unknown) =>
  new BankAnswer(status, JSON.stringify(body));

/** A web page, such as the login page an expired session is redirected to. */
export const webPageAnswer = (status = 200) =>
  new BankAnswer(status, '<!DOCTYPE html><html><body>Sign in</body></html>');

/**
 * What an in-page `fetch` hands back for `body`: for fake pages whose `evaluate` stands in for it.
 * No body (`null` or `undefined`) is a 204; an answer made by the helpers above is taken as it is.
 */
export function inPageResponse(body: unknown): InPageResponse {
  if (body instanceof BankAnswer) return { status: body.status, text: body.text };
  if (body == null) return { status: 204, text: '' };
  return { status: 200, text: JSON.stringify(body) };
}
