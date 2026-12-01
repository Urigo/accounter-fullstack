/**
 * A minimal GraphQL-over-HTTP client.
 *
 * Replaces `graphql-request`, which is unmaintained (no release since 2025-12) and
 * caps its `graphql` peer range at v16. It also carries a real v17 defect: it builds
 * errors with `new GraphQLError(message, error)`, the positional constructor v17
 * removed, so every server-returned error would be silently mis-constructed.
 *
 * Only what this package actually used is reproduced here: a POST with fixed headers,
 * an injectable `fetch`, an `AbortSignal`, and the two failure modes below.
 */

/** A single `errors[]` entry from a GraphQL response. */
export interface GraphQLResponseError {
  message: string;
  extensions?: Record<string, unknown>;
}

/**
 * The server answered, and the answer was a failure.
 *
 * Two cases, deliberately conflated exactly as `graphql-request`'s `ClientError` did:
 * a non-2xx status, and HTTP 200 carrying a GraphQL `errors[]` array — the latter is
 * how a server-side exception surfaces through yoga, and is the case that hid the
 * incident in #4344. Transport failures (network down, timeout) are NOT this error;
 * they propagate untouched so timeout and network detection upstream still work.
 */
export class GraphQLHttpError extends Error {
  override name = 'GraphQLHttpError';

  constructor(
    message: string,
    readonly status: number,
    readonly errors: readonly GraphQLResponseError[],
  ) {
    super(message);
  }
}

interface GraphQLResponseBody<TData> {
  data?: TData | null;
  errors?: GraphQLResponseError[];
}

export interface GraphQLHttpClientOptions {
  headers?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
}

export interface GraphQLRequestArgs<TVariables> {
  document: string;
  variables: TVariables;
  signal?: AbortSignal;
}

export class GraphQLHttpClient {
  private readonly url: string;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(url: string, options: GraphQLHttpClientOptions = {}) {
    this.url = url;
    this.headers = options.headers ?? {};
    // Bound to globalThis: an unbound `fetch` reference throws "Illegal invocation".
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async request<TData, TVariables = Record<string, unknown>>(
    args: GraphQLRequestArgs<TVariables>,
  ): Promise<TData> {
    const response = await this.fetchImpl(this.url, {
      method: 'POST',
      // A `Headers` instance rather than a plain object: case-insensitive lookup is
      // what callers (and the tests asserting on the outgoing request) expect.
      headers: new Headers({
        'Content-Type': 'application/json',
        // Ask for the GraphQL-over-HTTP media type first, as `graphql-request` did.
        // It is what puts yoga in spec mode, where a parse, validation or variable
        // coercion error answers 400 rather than 200 — so the status this client
        // reports, and the logs built from it, stay what they were.
        Accept: 'application/graphql-response+json, application/json',
        ...this.headers,
      }),
      body: JSON.stringify({ query: args.document, variables: args.variables }),
      ...(args.signal ? { signal: args.signal } : {}),
    });

    // Read the body outside the try: an abort or connection reset mid-body is a
    // transport failure and must propagate untouched, or a timeout would be
    // downgraded to a non-retryable upstream answer. Only the JSON parse is
    // best-effort — a non-2xx answer may not be JSON at all (a proxy's HTML error
    // page, say), and then the status carries the meaning.
    const text = await response.text();
    let body: GraphQLResponseBody<TData> | undefined;
    try {
      body = JSON.parse(text) as GraphQLResponseBody<TData>;
    } catch {
      body = undefined;
    }

    if (!response.ok) {
      throw new GraphQLHttpError(
        `GraphQL request failed with HTTP ${response.status}`,
        response.status,
        body?.errors ?? [],
      );
    }

    if (body?.errors?.length) {
      throw new GraphQLHttpError(
        body.errors.map(e => e.message).join('; '),
        response.status,
        body.errors,
      );
    }

    if (!body || body.data == null) {
      throw new GraphQLHttpError(
        'GraphQL response contained no data',
        response.status,
        body?.errors ?? [],
      );
    }

    return body.data;
  }
}
