/**
 * The GraphQL client this server uses for its own reads: today, the lookup of the caller's
 * business memberships on every authenticated request (`memberships.ts`). The operations a model
 * writes do not go through it; they go through `native/upstream.ts`, which hands the server's
 * response back whole. The error type, the header names and the request context both share are
 * defined here.
 *
 * Design constraints:
 * - Read-only: `query` refuses anything that is not a read.
 * - A strict timeout budget with cancellation; bounded retries for transient
 *   failures only (never on auth/validation errors).
 * - The correlation id and the caller's Authorization header are propagated
 *   upstream; the raw token is never logged or persisted.
 * - Upstream errors are sanitized (no stack traces / internal SQL details).
 */

import { withSpan } from '../observability/tracing.js';

export type UpstreamErrorCode = 'UPSTREAM_ERROR' | 'TIMEOUT_ERROR';

/**
 * Sanitized upstream failure. Its `message` is business-safe: it never carries
 * upstream stack traces, SQL, or other internal upstream details. (Like any JS
 * Error it still has a local `.stack` for this call site — that's ours, not the
 * upstream's internals.)
 */
export class UpstreamError extends Error {
  constructor(
    public readonly code: UpstreamErrorCode,
    message: string,
    public readonly retryable: boolean,
    /**
     * What the server's answer was, if it did answer: the status of a failure, or the
     * `extensions.code` of its first GraphQL error.
     */
    public readonly answer: { status?: number; graphqlCode?: string } = {},
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

export interface GraphQLRequest<TVariables = Record<string, unknown>> {
  query: string;
  variables?: TVariables;
  operationName?: string;
}

/**
 * Header carrying the resolved read scope upstream, where RLS is the actual
 * enforcement point. Mirrors
 * `packages/server/src/plugins/business-scope-header.ts`.
 */
export const BUSINESS_SCOPE_HEADER = 'x-business-scope';

/**
 * The header that tells the server a request comes from an agent. The server then holds it to its
 * rules for agents: only mutations marked `@agent`, and a confirmation before a destructive one.
 * Mirrors `AGENT_CLIENT_HEADER` of `@accounter/yoga-plugin-agent-api`.
 */
export const AGENT_CLIENT_HEADER = 'x-agent-client';
/** The header a confirmation token is sent back in. */
export const AGENT_CONFIRM_HEADER = 'x-agent-confirm';

/** Per-call context propagated to the upstream server. */
export interface UpstreamRequestContext {
  correlationId: string;
  /**
   * Authorization header value (`Bearer <token>`) forwarded from the
   * authenticated request. Never logged. Omitted ⇒ no header sent.
   */
  authorization?: string;
  /**
   * Resolved business read scope. Sent as `x-business-scope` so the upstream
   * server narrows via RLS.
   *
   * Omitted or empty ⇒ **no header at all**. Upstream parses an absent header
   * as "all of the caller's memberships", so emitting an empty header would
   * mean the exact opposite of "no businesses". See the guard in `executeOnce`.
   */
  businessScope?: readonly string[];
}

export interface UpstreamClientConfig {
  endpoint: string;
  timeoutMs: number;
  /** Max retry attempts for idempotent read failures (default 2). */
  maxRetries?: number;
  /** Injectable fetch (defaults to global fetch) for testing. */
  fetchImpl?: typeof fetch;
  /**
   * The name sent in `x-agent-client` on every request. This server acts for a model, so what
   * it sends upstream says so: the rules for agents are the server's to enforce, and it can only
   * enforce them on requests that carry the header.
   */
  agentClient?: string;
}

interface GraphQLResponseBody<TData> {
  data?: TData;
  errors?: Array<{ message?: unknown; extensions?: { code?: unknown } }>;
}

// Reject a `mutation`/`subscription` keyword anywhere in the document, not just
// at the start — a multi-operation document could otherwise smuggle a mutation
// past a leading `query` and select it via `operationName`. This server's own
// reads are the only documents sent here, so over-rejecting is a safe default.
const NON_READ_OPERATION_RE = /\b(mutation|subscription)\b/i;

function assertReadOnly(query: string): void {
  if (NON_READ_OPERATION_RE.test(query)) {
    throw new UpstreamError('UPSTREAM_ERROR', 'Only read-only operations are permitted', false);
  }
}

/** Max characters kept per individual upstream error message. */
const MAX_ERROR_MESSAGE_LENGTH = 200;
/** Max characters for the combined sanitized error string. */
const MAX_SANITIZED_ERROR_LENGTH = 500;

/** Collapse GraphQL error messages into a single business-safe string. */
function sanitizeGraphQLErrors(errors: Array<{ message?: unknown }>): string {
  const messages = errors
    .map(error =>
      error && typeof error === 'object' && typeof error.message === 'string' ? error.message : '',
    )
    // Normalize whitespace (collapse newlines/tabs/runs of spaces) and cap each
    // message so a verbose upstream error can neither bloat logs nor smuggle
    // multi-line internal detail into the business-safe summary.
    .map(message => message.replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_MESSAGE_LENGTH))
    .filter(Boolean)
    .slice(0, 3);
  if (messages.length === 0) {
    return 'Upstream GraphQL error';
  }
  return messages.join('; ').slice(0, MAX_SANITIZED_ERROR_LENGTH);
}

export class UpstreamGraphQLClient {
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly agentClient: string | undefined;

  constructor(config: UpstreamClientConfig) {
    this.agentClient = config.agentClient;
    this.endpoint = config.endpoint;
    this.timeoutMs = config.timeoutMs;
    this.maxRetries = config.maxRetries ?? 2;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
  }

  /**
   * Execute a read-only GraphQL operation with timeout, bounded retries, header
   * propagation, and error sanitization. Callers use typed wrappers
   * ({@link createReadOperation}), not this method directly.
   */
  async query<TData>(request: GraphQLRequest, context: UpstreamRequestContext): Promise<TData> {
    assertReadOnly(request.query);
    // Serialized once, before any timer is armed: the timeout budget is for the upstream
    // exchange, and a body that will not serialize must not leave a live timer behind.
    const body = JSON.stringify({
      query: request.query,
      variables: request.variables ?? {},
      ...(request.operationName ? { operationName: request.operationName } : {}),
    });
    // Span covers all retry attempts; the correlation id also propagates to the
    // upstream server via the X-Correlation-Id header on each attempt.
    return withSpan('upstream:graphql', context.correlationId, async () => {
      let attempt = 0;
      // Total tries = 1 + maxRetries; only retryable failures loop.
      for (;;) {
        try {
          return await this.executeOnce<TData>(body, context);
        } catch (error) {
          const isRetryable = error instanceof UpstreamError && error.retryable;
          if (!isRetryable || attempt >= this.maxRetries) {
            throw error;
          }
          attempt += 1;
        }
      }
    });
  }

  private async executeOnce<TData>(body: string, context: UpstreamRequestContext): Promise<TData> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Correlation-Id': context.correlationId,
    };
    // Forward the caller's bearer token so upstream applies the same identity.
    if (context.authorization) {
      headers.Authorization = context.authorization;
    }
    // Forward the resolved business scope so upstream RLS narrows the request.
    //
    // Two guards, both load-bearing:
    //  - Only set the header when at least one id survives. Upstream reads an
    //    absent header as "all memberships", so an empty header would widen the
    //    scope instead of narrowing it — the exact opposite of the intent.
    //  - Filter falsy ids first, so a stray empty entry can never produce a
    //    trailing/double comma, which upstream rejects with a hard FORBIDDEN.
    const businessScope = context.businessScope?.filter(Boolean) ?? [];
    if (businessScope.length > 0) {
      headers[BUSINESS_SCOPE_HEADER] = businessScope.join(',');
    }
    if (this.agentClient) {
      headers[AGENT_CLIENT_HEADER] = this.agentClient;
    }

    // The timeout budget spans the entire exchange — obtaining the response AND
    // consuming its body — so an upstream that sends headers then stalls the body
    // is still aborted. The timer is cleared only once everything is done.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      let response: Response;
      try {
        response = await this.fetchImpl(this.endpoint, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new UpstreamError('TIMEOUT_ERROR', 'Upstream request timed out', true);
        }
        // Network/connection error — a read may be safely retried.
        throw new UpstreamError('UPSTREAM_ERROR', 'Upstream request failed', true);
      }

      if (!response.ok) {
        // 5xx is transient (retryable); 4xx (auth/validation) is not.
        const retryable = response.status >= 500;
        throw new UpstreamError(
          'UPSTREAM_ERROR',
          `Upstream responded with status ${response.status}`,
          retryable,
          { status: response.status },
        );
      }

      let answer: GraphQLResponseBody<TData>;
      try {
        answer = (await response.json()) as GraphQLResponseBody<TData>;
      } catch (error) {
        // An abort raised while streaming the body is a timeout, not a malformed
        // body — classify it as a retryable TIMEOUT_ERROR.
        if (error instanceof Error && error.name === 'AbortError') {
          throw new UpstreamError('TIMEOUT_ERROR', 'Upstream request timed out', true);
        }
        // Non-JSON body (e.g. an HTML error page) — sanitize rather than leak.
        throw new UpstreamError('UPSTREAM_ERROR', 'Upstream returned a non-JSON response', false);
      }
      if (!answer || typeof answer !== 'object') {
        throw new UpstreamError(
          'UPSTREAM_ERROR',
          'Upstream returned an invalid response body',
          false,
        );
      }
      if (Array.isArray(answer.errors) && answer.errors.length > 0) {
        // GraphQL-level errors are not retried (not transient).
        const code = answer.errors[0]?.extensions?.code;
        throw new UpstreamError('UPSTREAM_ERROR', sanitizeGraphQLErrors(answer.errors), false, {
          graphqlCode: typeof code === 'string' ? code : undefined,
        });
      }
      if (answer.data === undefined) {
        throw new UpstreamError('UPSTREAM_ERROR', 'Upstream returned no data', false);
      }
      return answer.data;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Build a typed, read-only operation wrapper. `map` shapes the raw GraphQL data into the
 * caller's return type.
 */
export function createReadOperation<TData, TVariables extends Record<string, unknown>, TResult>(
  query: string,
  map: (data: TData) => TResult,
): (
  client: UpstreamGraphQLClient,
  variables: TVariables,
  context: UpstreamRequestContext,
) => Promise<TResult> {
  return async (client, variables, context) => {
    const data = await client.query<TData>({ query, variables }, context);
    return map(data);
  };
}
