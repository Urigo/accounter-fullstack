/**
 * A GraphQL request over HTTP with `fetch`: what this package needs from a GraphQL client.
 *
 * It replaced `graphql-request` 7 and sends and reads what that library did:
 *
 * - A `POST` with `Content-Type: application/json` and
 *   `Accept: application/graphql-response+json, application/json`, unless the caller's headers set
 *   them. The body is `{ query, variables, operationName }`, with `operationName` only when the
 *   document has exactly one operation and it is named.
 * - A non-2xx answer, or a 2xx answer with GraphQL `errors`, throws a {@link GraphQLRequestError}
 *   with the status, the headers, the raw body and whatever of `data` / `errors` / `extensions`
 *   the body held.
 * - A 2xx answer that is not a GraphQL result (an HTML page, say) throws a plain `Error` saying so;
 *   otherwise the result's `data` is returned.
 * - A transport failure (a network error, an abort or timeout from `signal`) is thrown as `fetch`
 *   threw it.
 *
 * One difference, on purpose: the error does not carry the request. `graphql-request` put the query
 * and every variable in its error's message and on the error, so any log that printed it wrote the
 * whole payload.
 *
 * Two packages call the Accounter server this way and each has a copy of this file:
 * `packages/email-ingestion-gateway/src/graphql/http.ts` and
 * `packages/scraper-app/src/server/graphql/http.ts`. Change both;
 * `scripts/__tests__/graphql-http-copies.test.ts` fails when they differ.
 */

/** One entry of a GraphQL result's `errors`. */
export type GraphQLErrorEntry = {
  message: string;
  path?: readonly (string | number)[];
  locations?: readonly { line: number; column: number }[];
  extensions?: Record<string, unknown>;
};

/** What a failed request got back. */
export type GraphQLErrorResponse = {
  status: number;
  headers: Headers;
  /** The response body as received. */
  body: string;
  data?: Record<string, unknown> | null;
  errors?: readonly GraphQLErrorEntry[];
  extensions?: Record<string, unknown>;
};

/** The server answered, with a non-2xx status or with GraphQL errors. */
export class GraphQLRequestError extends Error {
  override name = 'GraphQLRequestError';

  constructor(readonly response: GraphQLErrorResponse) {
    super(response.errors?.[0]?.message ?? `GraphQL Error (Code: ${response.status})`);
  }
}

export type GraphQLRequest = {
  url: string;
  /** The GraphQL document. */
  query: string;
  variables?: object;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Replaces the global `fetch`, e.g. in tests. */
  fetch?: typeof globalThis.fetch;
};

const ACCEPT = 'application/graphql-response+json, application/json';

/** Sends one GraphQL request and resolves to its `data`; see the module comment for failures. */
export async function requestGraphQL<TData>(request: GraphQLRequest): Promise<TData> {
  const headers = new Headers(request.headers);
  if (!headers.has('Accept')) headers.set('Accept', ACCEPT);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const fetchFn = request.fetch ?? globalThis.fetch;
  const response = await fetchFn(new URL(request.url), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: request.query,
      variables: request.variables,
      operationName: operationNameOf(request.query),
    }),
    ...(request.signal && { signal: request.signal }),
  });

  const body = await response.text();
  const result = parseResult(body, response.headers.get('Content-Type'));
  const base = { status: response.status, headers: response.headers, body };

  if (!response.ok) {
    throw new GraphQLRequestError(result instanceof Error ? base : { ...result, ...base });
  }
  if (result instanceof Error) throw result;
  if (result.errors?.length) {
    throw new GraphQLRequestError({ ...result, ...base });
  }
  return result.data as TData;
}

type ExecutionResult = Pick<GraphQLErrorResponse, 'data' | 'errors' | 'extensions'>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The GraphQL result in `body`, or an `Error` that says why it isn't one. Only a JSON content type
 * is parsed: anything else (an HTML error page from a proxy) is not a result.
 */
function parseResult(body: string, contentType: string | null): ExecutionResult | Error {
  const type = contentType?.toLowerCase() ?? '';
  let value: unknown = body;
  if (type.includes('application/graphql-response+json') || type.includes('application/json')) {
    try {
      value = JSON.parse(body);
    } catch (error) {
      return error as Error;
    }
  }
  if (!isPlainObject(value)) {
    return new Error(
      `Invalid execution result: result is not object or array. \nGot:\n${String(value)}`,
    );
  }
  const result: ExecutionResult = {};
  if ('errors' in value) {
    const { errors } = value;
    if (Array.isArray(errors)) result.errors = errors as GraphQLErrorEntry[];
    else if (isPlainObject(errors)) result.errors = [errors as GraphQLErrorEntry];
    else return new Error('Invalid execution result: errors is not plain object OR array');
  }
  if ('data' in value) {
    if (value.data !== null && !isPlainObject(value.data)) {
      return new Error('Invalid execution result: data is not plain object');
    }
    result.data = value.data;
  }
  if ('extensions' in value) {
    if (!isPlainObject(value.extensions)) {
      return new Error('Invalid execution result: extensions is not plain object');
    }
    result.extensions = value.extensions;
  }
  return result;
}

const OPERATION_KEYWORDS = new Set(['query', 'mutation', 'subscription']);

/**
 * The name of the document's operation when it has exactly one, as `graphql-request` sent it; a
 * document with several operations, or one anonymous operation, gets none. A scan of the top-level
 * tokens is enough for that, without parsing the document: strings and comments are dropped first,
 * so nothing inside them is read as a keyword.
 */
export function operationNameOf(document: string): string | undefined {
  const source = document
    .replace(/"""[\s\S]*?"""|"(?:[^"\\\n\r]|\\.)*"/g, '""')
    .replace(/#[^\n\r]*/g, '');
  const operations: (string | undefined)[] = [];
  let braces = 0;
  let parens = 0;
  // The top-level definition being read, and whether an operation's name may come next.
  let definition: 'operation' | 'fragment' | null = null;
  let expectName = false;
  for (const [token] of source.matchAll(/[{}()@]|[_A-Za-z][_0-9A-Za-z]*/g)) {
    const topLevel = braces === 0 && parens === 0;
    if (token === '{') {
      if (topLevel && (definition === null || expectName)) {
        // A selection set with no keyword before it is an anonymous query; one right after the
        // keyword is an anonymous operation.
        operations.push(undefined);
        definition ??= 'operation';
        expectName = false;
      }
      braces++;
    } else if (token === '}') {
      braces--;
      if (braces === 0 && parens === 0) definition = null;
    } else if (token === '(' || token === '@') {
      if (topLevel && expectName) {
        operations.push(undefined);
        expectName = false;
      }
      if (token === '(') parens++;
    } else if (token === ')') {
      parens--;
    } else if (topLevel) {
      if (definition === null) {
        if (OPERATION_KEYWORDS.has(token)) {
          definition = 'operation';
          expectName = true;
        } else if (token === 'fragment') {
          definition = 'fragment';
        }
      } else if (expectName) {
        operations.push(token);
        expectName = false;
      }
    }
  }
  return operations.length === 1 ? operations[0] : undefined;
}
