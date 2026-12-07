import { createHash } from 'node:crypto';
import type { Plugin } from 'graphql-yoga';
import type {
  SchemaSearchRequest,
  SchemaSearchResult,
} from '../agent/schema-search/schema-search.js';

export interface SchemaSearchPluginOptions {
  /** Path of the endpoint, next to the GraphQL endpoint: `/graphql/schema`. */
  path: string;
  /** The full schema as SDL, served for a request without a search. */
  sdl(request: Request): string;
  search(search: SchemaSearchRequest, request: Request): SchemaSearchResult;
  /** The catalog of ready-made operations, served at `<path>/operations`. */
  operations?(request: Request): unknown;
}

const MAX_INTENTS = 8;
const MAX_COORDINATES = 40;
const MAX_INTENT_LENGTH = 400;
const MAX_BODY_BYTES = 64 * 1024;
const TEXT = 'text/plain; charset=utf-8';
const JSON_TYPE = 'application/json; charset=utf-8';

/**
 * Schema search over HTTP, as proposed by the GraphQL AI working group: a client describes what it
 * needs in natural language and gets back the part of the schema that covers it, as SDL.
 *
 * - `GET <path>` returns the full schema as SDL.
 * - `GET <path>?q=<intent>&q=<intent>` (or `POST`/`QUERY` with a JSON body `{ "q": [...] }`)
 *   returns a schema slice: `200` with `text/plain` SDL, or `204` when nothing matches.
 *
 * Two additions to the proposal, both optional for a client:
 * - `coordinate` (`coordinates` in a body) looks definitions up by schema coordinate
 *   (`Charge`, `Query.allCharges`), to expand what an earlier slice left out.
 * - A client that sends `Accept: application/json` gets the slice in a JSON object, next to the
 *   ready-made operations and domain notes that matched. Those are not schema, so they cannot be
 *   in the SDL.
 *
 * The schema is as public here as it is through introspection, so the endpoint takes no
 * credentials: nothing it returns depends on who asks.
 */
export function schemaSearchPlugin(options: SchemaSearchPluginOptions): Plugin {
  let cachedSdl: { sdl: string; etag: string } | null = null;

  return {
    async onRequest({ request, url, endResponse, fetchAPI }) {
      const respond = (body: string | null, status: number, headers: Record<string, string>) =>
        endResponse(new fetchAPI.Response(body, { status, headers }));

      if (url.pathname === `${options.path}/operations` && options.operations) {
        if (request.method !== 'GET') {
          respond(null, 405, { allow: 'GET' });
          return;
        }
        respond(JSON.stringify(options.operations(request)), 200, {
          'content-type': JSON_TYPE,
          'cache-control': 'no-cache',
        });
        return;
      }
      if (url.pathname !== options.path) {
        return;
      }

      let intents: string[];
      let coordinates: string[];
      let budget: number | undefined;
      if (request.method === 'GET') {
        intents = url.searchParams.getAll('q');
        coordinates = url.searchParams.getAll('coordinate');
        budget = numberOf(url.searchParams.get('budget'));
      } else if (request.method === 'POST' || request.method === 'QUERY') {
        // Form bodies are refused: a browser sends them cross-site without a preflight.
        if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
          respond('The body must be JSON (Content-Type: application/json).', 415, {
            'content-type': TEXT,
          });
          return;
        }
        // Refused before it is read: this path answers before Yoga's own body limit applies, and
        // it needs no authentication.
        const text = await readBody(request, MAX_BODY_BYTES);
        if (text === null) {
          respond('The request body is too large.', 413, { 'content-type': TEXT });
          return;
        }
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          respond('The body is not valid JSON.', 400, { 'content-type': TEXT });
          return;
        }
        const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        intents = stringsOf(record['q']);
        coordinates = stringsOf(record['coordinates']);
        budget = numberOf(record['budget']);
      } else {
        respond(null, 405, { allow: 'GET, POST, QUERY' });
        return;
      }

      // An empty parameter is an absent one, so `?q=` asks for the whole schema.
      intents = intents.map(intent => intent.trim()).filter(Boolean);
      coordinates = coordinates.map(coordinate => coordinate.trim()).filter(Boolean);
      if (
        intents.length > MAX_INTENTS ||
        coordinates.length > MAX_COORDINATES ||
        intents.some(intent => intent.length > MAX_INTENT_LENGTH)
      ) {
        respond(
          `At most ${MAX_INTENTS} intents of ${MAX_INTENT_LENGTH} characters and ${MAX_COORDINATES} coordinates per request.`,
          400,
          { 'content-type': TEXT },
        );
        return;
      }

      if (!intents.length && !coordinates.length) {
        const sdl = options.sdl(request);
        if (cachedSdl?.sdl !== sdl) {
          cachedSdl = {
            sdl,
            etag: `"${createHash('sha256').update(sdl).digest('hex').slice(0, 32)}"`,
          };
        }
        const headers = { etag: cachedSdl.etag, 'cache-control': 'no-cache' };
        if (request.headers.get('if-none-match') === cachedSdl.etag) {
          respond(null, 304, headers);
          return;
        }
        respond(sdl, 200, { ...headers, 'content-type': TEXT });
        return;
      }

      const result = options.search({ intents, coordinates, budget }, request);
      if (wantsJson(request.headers.get('accept'))) {
        respond(JSON.stringify(result), 200, { 'content-type': JSON_TYPE });
        return;
      }
      if (!result.sdl) {
        respond(null, 204, {});
        return;
      }
      respond(result.sdl, 200, { 'content-type': TEXT });
    },
  };
}

function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function numberOf(value: unknown): number | undefined {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
}

/** JSON only when the client asks for it and does not also take plain text: SDL is the default. */
function wantsJson(accept: string | null): boolean {
  if (!accept) {
    return false;
  }
  const types = accept.split(',').map(part => part.split(';')[0]!.trim().toLowerCase());
  return types.includes('application/json') && !types.includes('text/plain');
}

/**
 * The body as text, or null when it is larger than `maxBytes`. A body that declares its length is
 * refused on the declaration; one that does not (chunked) is read only up to the limit and then
 * dropped, so memory is bounded either way.
 */
async function readBody(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (declared > maxBytes) {
    return null;
  }
  if (!request.body) {
    return '';
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
