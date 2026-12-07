import { buildSchema, printSchema, validateSchema } from 'graphql';
import { createYoga } from 'graphql-yoga';
import { describe, expect, it, vi } from 'vitest';
import {
  agentVisibility,
  buildFixtureSchema,
  HIDDEN_MUTATIONS,
  HIDDEN_ONLY_TYPES,
} from '../../agent/schema-search/__tests__/fixture-schema.js';
import {
  SchemaSearch,
  type SchemaSearchRequest,
  type SchemaSearchResult,
} from '../../agent/schema-search/schema-search.js';
import { schemaSearchPlugin, type SchemaSearchPluginOptions } from '../schema-search-plugin.js';

const PATH = '/graphql/schema';
const URL_BASE = `http://test${PATH}`;
const JSON_HEADERS = { 'content-type': 'application/json' };

const schema = buildFixtureSchema();
const FULL_SDL = printSchema(schema);

const SLICE: SchemaSearchResult = {
  sdl: 'type Query {\n  charge(chargeId: UUID!): Charge\n}',
  coordinates: ['Query.charge'],
  operations: [],
  related: [],
  notes: [],
  unknown: [],
  omitted: [],
};
const NOTHING: SchemaSearchResult = {
  sdl: null,
  coordinates: [],
  operations: [],
  related: [],
  notes: [],
  unknown: ['Nope'],
  omitted: [],
};

/** A Yoga server with the plugin, its collaborators replaced by recording stubs. */
function setup(overrides: Partial<SchemaSearchPluginOptions> = {}) {
  const sdl = vi.fn<SchemaSearchPluginOptions['sdl']>(() => FULL_SDL);
  const search = vi.fn<SchemaSearchPluginOptions['search']>(() => SLICE);
  const yoga = createYoga({
    schema,
    plugins: [schemaSearchPlugin({ path: PATH, sdl, search, ...overrides })],
    maskedErrors: false,
    logging: false,
  });
  const get = (query = '', headers: Record<string, string> = {}) =>
    yoga.fetch(`${URL_BASE}${query}`, { headers });
  const send = (
    body: unknown,
    {
      method = 'POST',
      headers = JSON_HEADERS,
    }: { method?: string; headers?: Record<string, string> } = {},
  ) =>
    yoga.fetch(URL_BASE, {
      method,
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  /** The search request the plugin passed on, or null when it did not search. */
  const searched = (): SchemaSearchRequest | null => search.mock.calls.at(-1)?.[0] ?? null;
  return { yoga, sdl, search, get, send, searched };
}

describe('schemaSearchPlugin', () => {
  describe('the full schema', () => {
    it('serves the schema as plain-text SDL for a request without a search', async () => {
      const { get, sdl, search } = setup();
      const response = await get();

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe(FULL_SDL);
      expect(sdl).toHaveBeenCalledTimes(1);
      expect(sdl.mock.calls[0]![0].url).toBe(URL_BASE);
      expect(search).not.toHaveBeenCalled();
    });

    it('lets a client revalidate it instead of caching blindly', async () => {
      const { get } = setup();
      const response = await get();

      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/);
    });

    it('answers 304 without a body when the client already has this version', async () => {
      const { get } = setup();
      const etag = (await get()).headers.get('etag')!;
      const response = await get('', { 'if-none-match': etag });

      expect(response.status).toBe(304);
      expect(await response.text()).toBe('');
      expect(response.headers.get('etag')).toBe(etag);
      expect(response.headers.get('cache-control')).toBe('no-cache');
    });

    it('answers 200 when the client has another version', async () => {
      const { get } = setup();
      const response = await get('', { 'if-none-match': '"0123456789abcdef0123456789abcdef"' });

      expect(response.status).toBe(200);
      expect(await response.text()).toBe(FULL_SDL);
    });

    it('gives the same schema the same ETag, and another schema another one', async () => {
      let current = FULL_SDL;
      const { get } = setup({ sdl: () => current });
      const first = (await get()).headers.get('etag');
      const again = (await get()).headers.get('etag');
      current = `${FULL_SDL}\n\nscalar Added`;
      const changed = await get('', { 'if-none-match': first! });

      expect(again).toBe(first);
      expect(changed.status).toBe(200);
      expect(changed.headers.get('etag')).not.toBe(first);
      expect(await changed.text()).toBe(current);
    });

    it.todo('matches an If-None-Match that lists several versions, a weak one, or *');

    it.each([
      ['an empty q', '?q='],
      ['a blank q', '?q=%20%20'],
      ['an empty coordinate', '?coordinate='],
      ['only a budget', '?budget=2000'],
      ['parameters it does not know', '?query=charges&coordinates=Charge'],
    ])('serves the whole schema for %s', async (_label, query) => {
      const { get, search } = setup();
      const response = await get(query);

      expect(response.status).toBe(200);
      expect(await response.text()).toBe(FULL_SDL);
      expect(search).not.toHaveBeenCalled();
    });

    it('serves it as text even to a client that asks for JSON', async () => {
      const { get } = setup();
      const response = await get('', { accept: 'application/json' });

      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe(FULL_SDL);
    });

    it.each([
      ['an empty object', {}],
      ['an empty q', { q: [] }],
      ['blank intents', { q: ['', '  '] }],
      ['a JSON array', []],
      ['a JSON string', 'charges'],
      ['a JSON number', 3],
      ['JSON null', null],
    ])('serves the whole schema for a body that is %s', async (_label, body) => {
      const { send, search } = setup();
      const response = await send(JSON.stringify(body));

      expect(response.status).toBe(200);
      expect(await response.text()).toBe(FULL_SDL);
      expect(search).not.toHaveBeenCalled();
    });
  });

  describe('a search by GET', () => {
    it('passes the intents on and answers with the slice as plain-text SDL', async () => {
      const { get, search, sdl } = setup();
      const response = await get('?q=charges%20missing%20documents');

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe(SLICE.sdl);
      expect(search).toHaveBeenCalledTimes(1);
      expect(search.mock.calls[0]![0]).toEqual({
        intents: ['charges missing documents'],
        coordinates: [],
        budget: undefined,
      });
      expect(search.mock.calls[0]![1].url).toBe(`${URL_BASE}?q=charges%20missing%20documents`);
      expect(sdl).not.toHaveBeenCalled();
    });

    it('takes several intents, coordinates and a budget, in the order sent', async () => {
      const { get, searched } = setup();
      await get('?q=vat+report&coordinate=Charge&q=salary&coordinate=Query.allCharges&budget=3000');

      expect(searched()).toEqual({
        intents: ['vat report', 'salary'],
        coordinates: ['Charge', 'Query.allCharges'],
        budget: 3000,
      });
    });

    it('searches by coordinates alone', async () => {
      const { get, searched } = setup();
      await get('?coordinate=Charge.tags');

      expect(searched()).toEqual({ intents: [], coordinates: ['Charge.tags'], budget: undefined });
    });

    it('trims what it is sent and drops what is blank', async () => {
      const { get, searched } = setup();
      await get('?q=%20%20charges%20&q=&q=%09&coordinate=%20Charge%20&coordinate=');

      expect(searched()).toEqual({
        intents: ['charges'],
        coordinates: ['Charge'],
        budget: undefined,
      });
    });

    it.each([
      ['3000', 3000],
      ['1e3', 1000],
      [' 2500 ', 2500],
      ['0', 0],
      ['-5', -5],
      ['12.5', 12.5],
      ['', undefined],
      ['%20', undefined],
      ['lots', undefined],
      ['Infinity', undefined],
      ['NaN', undefined],
      ['3000px', undefined],
    ])('reads budget=%s as %s', async (budget, expected) => {
      const { get, searched } = setup();
      await get(`?q=charges&budget=${budget}`);

      expect(searched()?.budget).toBe(expected);
    });

    it('answers 204 without a body when nothing matched', async () => {
      const { get } = setup({ search: () => NOTHING });
      const response = await get('?q=weather');

      expect(response.status).toBe(204);
      expect(await response.text()).toBe('');
      expect(response.headers.get('content-type')).toBeNull();
    });

    it('does not mark a slice as revalidatable: it has no ETag', async () => {
      const { get } = setup();
      const response = await get('?q=charges');

      expect(response.headers.get('etag')).toBeNull();
    });
  });

  describe('JSON for a client that asks for it', () => {
    it('returns the whole result, the slice inside it', async () => {
      const result: SchemaSearchResult = {
        ...SLICE,
        operations: [
          {
            name: 'ChargeById',
            description: 'One charge.',
            document: 'query ChargeById($id: UUID!) { charge(chargeId: $id) { id } }',
            rootFields: ['Query.charge'],
            variables: '$id: UUID!',
          } as SchemaSearchResult['operations'][number],
        ],
        unknown: ['Nope'],
        omitted: ['Query.vatReport'],
      };
      const { get } = setup({ search: () => result });
      const response = await get('?q=charges', { accept: 'application/json' });

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await response.json()).toEqual(result);
    });

    it('answers 200 with a null slice when nothing matched, so the rest is not lost', async () => {
      const { get } = setup({ search: () => NOTHING });
      const response = await get('?q=weather', { accept: 'application/json' });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(NOTHING);
    });

    it.each([
      ['application/json', true],
      ['APPLICATION/JSON', true],
      ['application/json; charset=utf-8', true],
      ['application/json;q=0.9, text/html', true],
      ['text/html, application/json', true],
      ['application/json, text/plain', false],
      ['text/plain, application/json;q=0.1', false],
      ['text/plain', false],
      ['*/*', false],
      ['application/*', false],
      ['application/graphql-response+json', false],
      ['', false],
    ])('for Accept: %s, JSON is %s', async (accept, json) => {
      const { get } = setup();
      const response = await get('?q=charges', { accept });

      expect(response.headers.get('content-type')).toBe(
        json ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
      );
    });

    it('answers in text without an Accept header', async () => {
      const { yoga } = setup();
      const response = await yoga.fetch(new Request(`${URL_BASE}?q=charges`));

      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    });
  });

  describe('a search by POST or QUERY', () => {
    it.each(['POST', 'QUERY'])('reads a %s body', async method => {
      const { send, searched } = setup();
      const response = await send(
        { q: ['vat report', 'salary'], coordinates: ['Charge'], budget: 4000 },
        { method },
      );

      expect(response.status).toBe(200);
      expect(await response.text()).toBe(SLICE.sdl);
      expect(searched()).toEqual({
        intents: ['vat report', 'salary'],
        coordinates: ['Charge'],
        budget: 4000,
      });
    });

    it('takes one intent or coordinate as a plain string', async () => {
      const { send, searched } = setup();
      await send({ q: 'vat report', coordinates: 'Charge' });

      expect(searched()).toEqual({
        intents: ['vat report'],
        coordinates: ['Charge'],
        budget: undefined,
      });
    });

    it('ignores entries that are not strings', async () => {
      const { send, searched } = setup();
      await send({
        q: ['vat', 3, null, ['nested'], { q: 'x' }, 'salary'],
        coordinates: [true, 'Charge'],
      });

      expect(searched()).toEqual({
        intents: ['vat', 'salary'],
        coordinates: ['Charge'],
        budget: undefined,
      });
    });

    it('trims body entries as it trims parameters', async () => {
      const { send, searched } = setup();
      await send({ q: ['  vat  ', ' '], coordinates: [' Charge ', ''] });

      expect(searched()).toEqual({ intents: ['vat'], coordinates: ['Charge'], budget: undefined });
    });

    it.each([
      [4000, 4000],
      ['4000', 4000],
      [0, 0],
      [null, undefined],
      [true, undefined],
      ['many', undefined],
      [[4000], undefined],
      [{ max: 4000 }, undefined],
    ])('reads a budget of %j as %s', async (budget, expected) => {
      const { send, searched } = setup();
      await send({ q: 'charges', budget });

      expect(searched()?.budget).toBe(expected);
    });

    it('does not take the search from the query string of a POST', async () => {
      const { yoga, search } = setup();
      const response = await yoga.fetch(`${URL_BASE}?q=charges`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: '{}',
      });

      expect(await response.text()).toBe(FULL_SDL);
      expect(search).not.toHaveBeenCalled();
    });

    it('accepts a JSON content type with parameters', async () => {
      const { send, search } = setup();
      const response = await send(
        { q: 'charges' },
        { headers: { 'content-type': 'application/json; charset=utf-8' } },
      );

      expect(response.status).toBe(200);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a form', 'application/x-www-form-urlencoded', 'q=charges'],
      ['plain text', 'text/plain', '{"q":"charges"}'],
      ['multipart', 'multipart/form-data; boundary=x', '--x--'],
    ])(
      'refuses %s with 415: a browser sends those cross-site without a preflight',
      async (_l, type, body) => {
        const { send, search, sdl } = setup();
        const response = await send(body, { headers: { 'content-type': type } });

        expect(response.status).toBe(415);
        expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
        expect(await response.text()).toContain('application/json');
        expect(search).not.toHaveBeenCalled();
        expect(sdl).not.toHaveBeenCalled();
      },
    );

    it('refuses a body without a content type with 415', async () => {
      const { yoga, search } = setup();
      const response = await yoga.fetch(URL_BASE, {
        method: 'POST',
        body: new TextEncoder().encode('{"q":"charges"}'),
      });

      expect(response.status).toBe(415);
      expect(search).not.toHaveBeenCalled();
    });

    it.each([
      ['truncated', '{"q": ["charges"'],
      ['empty', ''],
      ['not JSON at all', 'q=charges'],
    ])('answers 400 to a body that is %s', async (_label, body) => {
      const { send, search, sdl } = setup();
      const response = await send(body);

      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe('The body is not valid JSON.');
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });

    it('answers 413 to a body over 64 KiB, before parsing it', async () => {
      const { send, search } = setup();
      const response = await send(`{"q":"charges","padding":"${'x'.repeat(64 * 1024)}"}`);

      expect(response.status).toBe(413);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(search).not.toHaveBeenCalled();
    });

    it('answers 413 to an oversized body even when it is not JSON', async () => {
      const { send } = setup();
      const response = await send('x'.repeat(64 * 1024 + 1));

      expect(response.status).toBe(413);
    });

    it('takes a body of exactly 64 KiB', async () => {
      const { send, search } = setup();
      const head = '{"q":"charges","padding":"';
      const tail = '"}';
      const body = `${head}${'x'.repeat(64 * 1024 - head.length - tail.length)}${tail}`;
      expect(body).toHaveLength(64 * 1024);
      const response = await send(body);

      expect(response.status).toBe(200);
      expect(search).toHaveBeenCalledTimes(1);
    });

    it('refuses a body on the length it declares, without reading it', async () => {
      const { yoga, search } = setup();
      let pulled = 0;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled++;
          controller.enqueue(new TextEncoder().encode('x'.repeat(1024)));
        },
      });
      const response = await yoga.fetch(
        new Request(URL_BASE, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'content-length': String(10 * 1024 * 1024) },
          body,
          duplex: 'half',
        } as RequestInit),
      );

      expect(response.status).toBe(413);
      expect(pulled).toBeLessThanOrEqual(1);
      expect(search).not.toHaveBeenCalled();
    });

    it('stops reading a body of unknown length once it is over the limit', async () => {
      const { yoga, search } = setup();
      let pulled = 0;
      // Endless: a reader that did not stop would never answer.
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled++;
          controller.enqueue(new TextEncoder().encode('x'.repeat(16 * 1024)));
        },
      });
      const response = await yoga.fetch(
        new Request(URL_BASE, {
          method: 'POST',
          headers: JSON_HEADERS,
          body,
          duplex: 'half',
        } as RequestInit),
      );

      expect(response.status).toBe(413);
      // 64 KiB in chunks of 16 KiB: the fifth chunk is the one over the limit.
      expect(pulled).toBeLessThanOrEqual(8);
      expect(search).not.toHaveBeenCalled();
    });

    it('measures the limit in bytes, not in characters', async () => {
      const { send, search } = setup();
      // 30,000 characters of three bytes each: under 64 Ki characters, about 90 KB on the wire.
      const response = await send(`{"q":"charges","padding":"${'₪'.repeat(30_000)}"}`);

      expect(response.status).toBe(413);
      expect(search).not.toHaveBeenCalled();
    });
  });

  describe('limits', () => {
    const intents = (count: number) =>
      Array.from({ length: count }, (_, index) => `intent ${index}`);
    const coordinates = (count: number) =>
      Array.from({ length: count }, (_, index) => `Type${index}`);

    it('takes 8 intents and 40 coordinates', async () => {
      const { send, searched } = setup();
      const response = await send({ q: intents(8), coordinates: coordinates(40) });

      expect(response.status).toBe(200);
      expect(searched()?.intents).toHaveLength(8);
      expect(searched()?.coordinates).toHaveLength(40);
    });

    it.each([
      ['9 intents', { q: intents(9) }],
      ['41 coordinates', { coordinates: coordinates(41) }],
      ['an intent of 401 characters', { q: ['x'.repeat(401)] }],
      ['one long intent among short ones', { q: ['charges', 'y'.repeat(2000)] }],
    ])('answers 400 to %s, without searching', async (_label, body) => {
      const { send, search, sdl } = setup();
      const response = await send(body);

      expect(response.status).toBe(400);
      expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await response.text()).toBe(
        'At most 8 intents of 400 characters and 40 coordinates per request.',
      );
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });

    it('applies the same limits to a GET', async () => {
      const { get, search } = setup();
      const tooMany = await get(
        `?${intents(9)
          .map(intent => `q=${encodeURIComponent(intent)}`)
          .join('&')}`,
      );
      const tooLong = await get(`?q=${'x'.repeat(401)}`);
      const tooManyCoordinates = await get(
        `?${coordinates(41)
          .map(name => `coordinate=${name}`)
          .join('&')}`,
      );

      expect([tooMany.status, tooLong.status, tooManyCoordinates.status]).toEqual([400, 400, 400]);
      expect(search).not.toHaveBeenCalled();
    });

    it('measures an intent after trimming it, and does not count blank entries', async () => {
      const { send, searched } = setup();
      const response = await send({
        q: [`  ${'x'.repeat(400)}  `, ...intents(7), '', '   '],
        coordinates: [...coordinates(40), ' '],
      });

      expect(response.status).toBe(200);
      expect(searched()?.intents).toHaveLength(8);
      expect(searched()?.intents?.[0]).toHaveLength(400);
      expect(searched()?.coordinates).toHaveLength(40);
    });

    it('puts no limit of its own on the length of a coordinate', async () => {
      const { send, searched } = setup();
      const response = await send({ coordinates: ['T'.repeat(5000)] });

      expect(response.status).toBe(200);
      expect(searched()?.coordinates?.[0]).toHaveLength(5000);
    });
  });

  describe('other methods and paths', () => {
    it.each(['PUT', 'PATCH', 'DELETE'])(
      'answers 405 to %s and names what it takes',
      async method => {
        const { yoga, search, sdl } = setup();
        const response = await yoga.fetch(URL_BASE, {
          method,
          headers: JSON_HEADERS,
          body: '{"q":"charges"}',
        });

        expect(response.status).toBe(405);
        expect(response.headers.get('allow')).toBe('GET, POST, QUERY');
        expect(await response.text()).toBe('');
        expect(search).not.toHaveBeenCalled();
        expect(sdl).not.toHaveBeenCalled();
      },
    );

    it('answers 405 to HEAD as well', async () => {
      const { yoga, sdl } = setup();
      const response = await yoga.fetch(URL_BASE, { method: 'HEAD' });

      expect(response.status).toBe(405);
      expect(sdl).not.toHaveBeenCalled();
    });

    it.each([
      ['a trailing slash', `${PATH}/`],
      ['a longer path', `${PATH}/Charge`],
      ['a path that only starts the same', `${PATH}s`],
      ['another case', '/graphql/Schema'],
      ['the path under another prefix', `/api${PATH}`],
    ])('leaves %s to the rest of the server', async (_label, path) => {
      const { yoga, search, sdl } = setup();
      const response = await yoga.fetch(`http://test${path}?q=charges`);

      expect(response.status).toBe(404);
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });

    it('leaves the GraphQL endpoint alone', async () => {
      const { yoga, search, sdl } = setup();
      const response = await yoga.fetch('http://test/graphql', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ query: '{ __typename }' }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { __typename: 'Query' } });
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });

    it('does not read q off the GraphQL endpoint', async () => {
      const { yoga, search } = setup();
      await yoga.fetch('http://test/graphql?q=charges&query=%7B__typename%7D');

      expect(search).not.toHaveBeenCalled();
    });

    it('serves under whatever path it is given', async () => {
      const search = vi.fn(() => SLICE);
      const yoga = createYoga({
        schema,
        plugins: [schemaSearchPlugin({ path: '/api/search', sdl: () => FULL_SDL, search })],
        maskedErrors: false,
        logging: false,
      });

      expect((await yoga.fetch('http://test/api/search?q=charges')).status).toBe(200);
      expect((await yoga.fetch(`${URL_BASE}?q=charges`)).status).toBe(404);
      expect(search).toHaveBeenCalledTimes(1);
    });
  });

  describe('the operations catalog', () => {
    const catalog = { operations: [{ name: 'ChargeById' }], notes: [{ id: 'vat', title: 'VAT' }] };

    it('serves the catalog as JSON at <path>/operations', async () => {
      const operations = vi.fn(() => catalog);
      const { yoga, search, sdl } = setup({ operations });
      const response = await yoga.fetch(`${URL_BASE}/operations`);

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(await response.json()).toEqual(catalog);
      expect(operations).toHaveBeenCalledTimes(1);
      expect(operations.mock.calls[0]).toHaveLength(1);
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });

    it('serves it whatever the client accepts, and ignores parameters', async () => {
      const { yoga } = setup({ operations: () => catalog });
      const response = await yoga.fetch(`${URL_BASE}/operations?q=charges`, {
        headers: { accept: 'text/plain' },
      });

      expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(await response.json()).toEqual(catalog);
    });

    it.each(['POST', 'QUERY', 'PUT', 'DELETE'])('answers 405 to %s there', async method => {
      const operations = vi.fn(() => catalog);
      const { yoga } = setup({ operations });
      const response = await yoga.fetch(`${URL_BASE}/operations`, {
        method,
        headers: JSON_HEADERS,
        body: '{}',
      });

      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
      expect(operations).not.toHaveBeenCalled();
    });

    it('has no such path when the application offers no catalog', async () => {
      const { yoga, search, sdl } = setup();
      const response = await yoga.fetch(`${URL_BASE}/operations`);

      expect(response.status).toBe(404);
      expect(search).not.toHaveBeenCalled();
      expect(sdl).not.toHaveBeenCalled();
    });
  });

  describe('with the real search over the fixture schema', () => {
    const schemaSearch = new SchemaSearch(schema, {
      isVisible: agentVisibility(schema),
      printedDirectives: ['agent'],
    });
    const real = () =>
      setup({ search: request => schemaSearch.search(request), sdl: () => FULL_SDL });

    it('answers an intent with a slice that is a valid schema', async () => {
      const { get } = real();
      const response = await get('?q=charges%20missing%20documents');
      const sdl = await response.text();

      expect(response.status).toBe(200);
      expect(validateSchema(buildSchema(sdl))).toEqual([]);
      expect(sdl).toContain('allCharges');
      expect(sdl.length).toBeLessThan(FULL_SDL.length);
    });

    it('answers a coordinate lookup, by GET and by POST alike', async () => {
      const { get, send } = real();
      const byGet = await (await get('?coordinate=Charge.tags&budget=2000')).text();
      const byPost = await (await send({ coordinates: ['Charge.tags'], budget: 2000 })).text();

      expect(byGet).toContain('tags: [Tag!]!');
      expect(byPost).toBe(byGet);
    });

    it('answers 204 to an intent nothing in the schema is about', async () => {
      const { get } = real();
      const response = await get('?q=zebra%20crossing');

      expect(response.status).toBe(204);
    });

    it('reports an unknown coordinate in JSON, and with 204 in text', async () => {
      const { get } = real();
      const json = await get('?coordinate=Nope.nothing', { accept: 'application/json' });
      const text = await get('?coordinate=Nope.nothing');

      expect(await json.json()).toMatchObject({ sdl: null, unknown: ['Nope.nothing'] });
      expect(text.status).toBe(204);
    });

    it('holds the slice to the budget it is sent', async () => {
      const { get } = real();
      const small = await (await get('?q=charges&budget=3000')).text();
      const large = await (await get('?q=charges&budget=20000')).text();

      expect(small.length).toBeLessThanOrEqual(3000);
      expect(large.length).toBeGreaterThan(small.length);
      expect(large.length).toBeLessThanOrEqual(20_000);
    });

    it('tells a JSON client what did not fit the budget, which the SDL alone cannot say', async () => {
      const { get } = real();
      const query = '?q=charges&q=vat%20report&q=salary%20records&q=business%20trips&budget=700';
      const json = (await (
        await get(query, { accept: 'application/json' })
      ).json()) as SchemaSearchResult;
      const text = await (await get(query)).text();

      expect(json.omitted.length).toBeGreaterThan(0);
      expect(json.coordinates.length).toBeGreaterThan(0);
      expect(json.omitted.filter(coordinate => json.coordinates.includes(coordinate))).toEqual([]);
      expect(text).toBe(json.sdl);
    });

    it('never shows a mutation that is not marked @agent, whatever is asked', async () => {
      const { get } = real();
      const bodies = await Promise.all(
        [
          '?q=merge%20businesses',
          '?q=rotate%20api%20key',
          '?q=feature%20flag',
          '?coordinate=Mutation',
          '?coordinate=Mutation.rotateApiKey&coordinate=ApiKey',
          '?coordinate=Mutation.mergeBusinesses&q=update%20a%20charge',
        ].map(async query => (await get(query)).text()),
      );

      for (const body of bodies) {
        for (const name of [...HIDDEN_MUTATIONS, ...HIDDEN_ONLY_TYPES]) {
          expect(body).not.toMatch(new RegExp(`\\b${name}\\b`));
        }
      }
    });
  });
});
