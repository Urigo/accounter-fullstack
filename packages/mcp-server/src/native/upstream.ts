import { withDevAuthHeader } from '../auth/local-dev-auth.js';
import { env, type AppConfig } from '../config/env.js';
import { withSpan } from '../observability/tracing.js';
import type { BlobPart, FetchBody } from '../upstream/fetch-types.js';
import {
  AGENT_CLIENT_HEADER,
  AGENT_CONFIRM_HEADER,
  BUSINESS_SCOPE_HEADER,
  UpstreamError,
  type UpstreamRequestContext,
} from '../upstream/graphql-client.js';
import { getServiceVersion } from '../version.js';

/**
 * The GraphQL server as the tools use it.
 *
 * It hands back the GraphQL response as it is: data, errors and extensions together. An agent
 * that wrote the operation itself needs the server's own words to fix it (a validation error
 * with the definition it is about, a partial result with the path that failed), so nothing here
 * summarises or hides them.
 *
 * Every request names the adapter in `X-Agent-Client`. The server narrows what such a request may
 * do (only mutations marked `@agent`, a preview before a destructive one), which is why none of
 * that is checked here.
 */

export { AGENT_CLIENT_HEADER, AGENT_CONFIRM_HEADER };

export interface GraphQLErrorEntry {
  message: string;
  path?: Array<string | number>;
  extensions?: {
    code?: string;
    /** The definition of the type or field the error is about, as SDL. */
    hint?: { coordinate: string; sdl: string };
    [key: string]: unknown;
  };
}

export interface GraphQLResponse {
  data?: Record<string, unknown> | null;
  errors?: GraphQLErrorEntry[];
  extensions?: {
    transaction?: { mode: 'dryRun' | 'atomic'; committed: boolean; failed?: string[] };
    confirmation?: { token: string; expiresAt: string; fields?: string[] };
    [key: string]: unknown;
  };
}

/**
 * A binary file sent alongside a mutation via the GraphQL multipart request
 * spec. `variablePath` is the dot path of the `null` placeholder it replaces in
 * the operation variables, e.g. `variables.documents.0`.
 */
export interface UploadFile {
  variablePath: string;
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface ExecuteRequest {
  query: string;
  variables?: Record<string, unknown>;
  /** Files for `Upload`-typed variables, as a GraphQL multipart request. */
  files?: readonly UploadFile[];
  /** A confirmation token from an earlier preview of this same operation. */
  confirm?: string;
  /** Reads are repeated on a transport failure; writes never are. */
  kind: 'query' | 'mutation';
  longRunning?: boolean;
}

/** A ready-made operation the server publishes: see the server's `agent/catalog`. */
export interface CatalogOperation {
  name: string;
  kind: 'query' | 'mutation';
  description: string;
  variables: string;
  rootFields: string[];
  document: string;
}

export interface SchemaSearchResponse {
  sdl: string | null;
  coordinates: string[];
  operations: CatalogOperation[];
  /** Operations that matched after those, named with their variables and one sentence. */
  related?: Array<{ name: string; kind: 'query' | 'mutation'; variables: string; summary: string }>;
  notes: Array<{ id: string; title: string; body: string }>;
  unknown: string[];
  /** Matches that did not fit the budget. */
  omitted?: string[];
  /**
   * Set when the schema part was tightened to fit: `inputs` keeps the descriptions of arguments
   * and input fields only, `names` has no descriptions at all.
   */
  detail?: 'inputs' | 'names';
}

export interface SchemaSearchRequest {
  q?: readonly string[];
  coordinates?: readonly string[];
  budget?: number;
}

export interface NativeUpstreamConfig {
  /** The GraphQL endpoint. Schema search is served under it, at `<endpoint>/schema`. */
  endpoint: string;
  timeoutMs: number;
  longRunningTimeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  /** Value of `X-Agent-Client`. */
  agentClient: string;
  /** How long a fetched catalog is reused. */
  catalogTtlMs?: number;
  now?: () => number;
}

const DEFAULT_CATALOG_TTL_MS = 5 * 60 * 1000;

/**
 * The server answered, and its answer was "no": the request was turned away before anything ran.
 * Told apart from the failures where no answer came back, because for a write the two mean
 * different things: after a refusal nothing changed, after silence nobody knows.
 */
export class UpstreamRefusal extends UpstreamError {
  constructor(message: string) {
    super('UPSTREAM_ERROR', message, false);
    this.name = 'UpstreamRefusal';
  }
}

export class NativeUpstream {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly catalogTtlMs: number;
  private readonly now: () => number;
  private catalog: { at: number; operations: Map<string, CatalogOperation> } | null = null;

  constructor(private readonly config: NativeUpstreamConfig) {
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.maxRetries = config.maxRetries ?? 2;
    this.catalogTtlMs = config.catalogTtlMs ?? DEFAULT_CATALOG_TTL_MS;
    this.now = config.now ?? Date.now;
  }

  /** Runs an operation and returns the server's response whole. Throws only when there is none. */
  async execute(
    request: ExecuteRequest,
    context: UpstreamRequestContext,
  ): Promise<GraphQLResponse> {
    const timeoutMs = request.longRunning
      ? Math.max(this.config.longRunningTimeoutMs ?? 0, this.config.timeoutMs)
      : this.config.timeoutMs;
    const payload = { query: request.query, variables: request.variables ?? {} };
    const build = (): { headers: Record<string, string>; body: FetchBody } => {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (request.confirm) {
        headers[AGENT_CONFIRM_HEADER] = request.confirm;
      }
      if (!request.files?.length) {
        return {
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        };
      }
      const form = new FormData();
      form.set('operations', JSON.stringify(payload));
      form.set(
        'map',
        JSON.stringify(
          Object.fromEntries(
            request.files.map((file, index) => [String(index), [file.variablePath]]),
          ),
        ),
      );
      for (const [index, file] of request.files.entries()) {
        form.append(
          String(index),
          new Blob([file.content as BlobPart], { type: file.contentType }),
          file.filename,
        );
      }
      return { headers, body: form };
    };

    const retries = request.kind === 'query' ? this.maxRetries : 0;
    return withSpan('upstream:graphql', context.correlationId, async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const { headers, body } = build();
          const response = await this.send(this.config.endpoint, 'POST', headers, body, context, {
            timeoutMs,
          });
          return await readGraphQLResponse(response);
        } catch (error) {
          const timedOut = error instanceof UpstreamError && error.code === 'TIMEOUT_ERROR';
          if (request.kind === 'mutation' && timedOut) {
            throw new UpstreamError(
              'TIMEOUT_ERROR',
              `The server did not answer within ${Math.round(timeoutMs / 1000)}s. The write may still be running and may yet succeed: read the data back before sending it again, or it may be applied twice.`,
              false,
            );
          }
          const retryable = error instanceof UpstreamError && error.retryable;
          if (!retryable || (request.longRunning && timedOut) || attempt >= retries) {
            throw error;
          }
        }
      }
    });
  }

  /** Schema search: the part of the schema, the ready-made operations and the notes for an intent. */
  async search(
    request: SchemaSearchRequest,
    context: UpstreamRequestContext,
  ): Promise<SchemaSearchResponse> {
    const response = await this.send(
      `${this.config.endpoint}/schema`,
      'POST',
      { Accept: 'application/json', 'Content-Type': 'application/json' },
      JSON.stringify({
        q: request.q ?? [],
        coordinates: request.coordinates ?? [],
        ...(request.budget ? { budget: request.budget } : {}),
      }),
      context,
      { timeoutMs: this.config.timeoutMs },
    );
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 300);
      throw new UpstreamError(
        'UPSTREAM_ERROR',
        `Schema search answered ${response.status}${detail ? `: ${detail}` : ''}`,
        response.status >= 500,
      );
    }
    return (await response.json()) as SchemaSearchResponse;
  }

  /** A ready-made operation by name, from the server's catalog. */
  async operation(name: string, context: UpstreamRequestContext): Promise<CatalogOperation | null> {
    if (!this.catalog || this.now() - this.catalog.at > this.catalogTtlMs) {
      const response = await this.send(
        `${this.config.endpoint}/schema/operations`,
        'GET',
        { Accept: 'application/json' },
        undefined,
        context,
        { timeoutMs: this.config.timeoutMs },
      );
      if (!response.ok) {
        throw new UpstreamError(
          'UPSTREAM_ERROR',
          `The operations catalog answered ${response.status}`,
          response.status >= 500,
        );
      }
      const body = (await response.json()) as { operations?: CatalogOperation[] };
      this.catalog = {
        at: this.now(),
        operations: new Map((body.operations ?? []).map(operation => [operation.name, operation])),
      };
    }
    return this.catalog.operations.get(name) ?? null;
  }

  /** Names of the catalog's operations, for a message about one that was not found. */
  operationNames(): string[] {
    return this.catalog ? [...this.catalog.operations.keys()] : [];
  }

  private async send(
    url: string,
    method: 'GET' | 'POST',
    headers: Record<string, string>,
    body: FetchBody | undefined,
    context: UpstreamRequestContext,
    options: { timeoutMs: number },
  ): Promise<Response> {
    const all: Record<string, string> = {
      ...headers,
      [AGENT_CLIENT_HEADER]: this.config.agentClient,
      'X-Correlation-Id': context.correlationId,
    };
    if (context.authorization) {
      all['Authorization'] = context.authorization;
    }
    const scope = context.businessScope?.filter(Boolean) ?? [];
    if (scope.length) {
      all[BUSINESS_SCOPE_HEADER] = scope.join(',');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      // The body is read before the timer is cleared, so a stalled body times out too.
      const response = await this.fetchImpl(url, {
        method,
        headers: all,
        body,
        signal: controller.signal,
      });
      const buffered = await response.arrayBuffer();
      return new Response(buffered.byteLength ? buffered : null, {
        status: response.status,
        headers: response.headers,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new UpstreamError('TIMEOUT_ERROR', 'The server did not answer in time', true);
      }
      throw new UpstreamError('UPSTREAM_ERROR', 'The server could not be reached', true);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * A GraphQL response is whatever the body says, whatever the status: a validation error comes
 * back as 400 with `errors`, and that body is the answer the agent needs.
 */
async function readGraphQLResponse(response: Response): Promise<GraphQLResponse> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const record = body && typeof body === 'object' ? (body as GraphQLResponse) : null;
  if (record && (Array.isArray(record.errors) || 'data' in record)) {
    return record;
  }
  if (response.status === 401 || response.status === 403) {
    throw new UpstreamRefusal(
      `The server refused the request (${response.status}). The session may have expired: reconnect and try again.`,
    );
  }
  if (response.status >= 400 && response.status < 500) {
    throw new UpstreamRefusal(`The server refused the request (${response.status}).`);
  }
  throw new UpstreamError(
    'UPSTREAM_ERROR',
    response.ok
      ? 'The server returned a response that is not GraphQL'
      : `The server answered ${response.status}`,
    response.status >= 500,
  );
}

let cached: NativeUpstream | undefined;

export function createNativeUpstream(
  config: Pick<AppConfig, 'upstream' | 'localDevAuth'>,
  fetchImpl: typeof fetch = globalThis.fetch,
): NativeUpstream {
  return new NativeUpstream({
    endpoint: config.upstream.graphqlUrl,
    timeoutMs: config.upstream.timeoutMs,
    longRunningTimeoutMs: config.upstream.longTimeoutMs,
    agentClient: `accounter-mcp/${getServiceVersion()}`,
    fetchImpl: config.localDevAuth
      ? withDevAuthHeader(config.localDevAuth.userId, fetchImpl)
      : fetchImpl,
  });
}

export function getNativeUpstream(): NativeUpstream {
  cached ??= createNativeUpstream(env);
  return cached;
}

/** For tests: replaces (or with no argument, forgets) the shared upstream. */
export function setNativeUpstream(upstream?: NativeUpstream): void {
  cached = upstream;
}
