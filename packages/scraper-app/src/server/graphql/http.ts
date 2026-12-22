type GraphQLErrorEntry = { message: string; extensions?: Record<string, unknown> };

/** The server answered, with a non-2xx status or with GraphQL errors. It never holds the request. */
export class GraphQLRequestError extends Error {
  override name = 'GraphQLRequestError';

  readonly response: { status: number; body: string; errors?: GraphQLErrorEntry[] };

  constructor(response: GraphQLRequestError['response']) {
    super(response.errors?.[0]?.message ?? `GraphQL Error (Code: ${response.status})`);
    this.response = response;
  }
}

/** Sends one named operation to the Accounter server and resolves to its `data`. */
export async function requestGraphQL<TData>(request: {
  url: string;
  query: string;
  variables: object;
  headers: Record<string, string>;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
}): Promise<TData> {
  const { url, query, variables, headers, signal, fetch = globalThis.fetch } = request;
  // The server's logs name the operation.
  const operationName = /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
  const response = await fetch(url, {
    method: 'POST',
    headers: new Headers({
      'Content-Type': 'application/json',
      Accept: 'application/graphql-response+json, application/json',
      ...headers,
    }),
    body: JSON.stringify({ query, variables, operationName }),
    ...(signal && { signal }),
  });
  const body = await response.text();
  let result: { data?: TData; errors?: GraphQLErrorEntry[] } | null = null;
  try {
    result = JSON.parse(body);
  } catch (error) {
    if (response.ok) throw error;
  }
  if (!response.ok || result?.errors?.length) {
    throw new GraphQLRequestError({ status: response.status, body, errors: result?.errors });
  }
  return result?.data as TData;
}
