import type { GraphQLResponse, RequestParameters } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ENGLISH = 'Tax category not found';
const HEBREW = 'קטגוריית המס לא נמצאה';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../i18n/server-he/index.js', () => ({ serverHebrew: { [ENGLISH]: HEBREW } }));

const body = {
  data: null,
  errors: [{ message: ENGLISH, path: ['node'], extensions: { code: 'NOT_FOUND' } }],
};

/** Loads the modules anew in an interface language, with a server that answers with an error. */
function start(language: 'en' | 'he'): void {
  localStorage.setItem('accounter-lang', language);
  (globalThis as { __accounterHebrew?: object }).__accounterHebrew = {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body)),
  );
}

async function urqlError() {
  const { getUrqlClient } = await import('../providers/urql.js');
  const { error } = await getUrqlClient().query('query Node { __typename }', {}).toPromise();
  return error;
}

async function relayError(): Promise<Error> {
  const { fetchGraphQL } = await import('../relay/network.js');
  const request = { name: 'Node', operationKind: 'query', text: 'query Node { __typename }' };
  return new Promise((resolve, reject) => {
    const observable = fetchGraphQL(request as RequestParameters, {}, {}) as unknown as {
      subscribe(observer: {
        next: (response: GraphQLResponse) => void;
        error: (error: Error) => void;
        complete: () => void;
      }): unknown;
    };
    observable.subscribe({
      next: response => {
        const [error] = (response as unknown as { errors: Error[] }).errors;
        resolve(error);
      },
      error: resolve,
      complete: () => reject(new Error('No error arrived')),
    });
  });
}

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  delete (globalThis as { __accounterHebrew?: object }).__accounterHebrew;
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  document.documentElement.removeAttribute('dir');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GraphQL errors in the interface language', () => {
  it('arrive in Hebrew through urql, with their code and path', async () => {
    start('he');
    const error = await urqlError();
    expect(error?.message).toBe(`[GraphQL] ${HEBREW}`);
    expect(error?.graphQLErrors[0]).toMatchObject({
      message: HEBREW,
      path: ['node'],
      extensions: { code: 'NOT_FOUND' },
    });
  });

  it('arrive in Hebrew through Relay', async () => {
    start('he');
    expect((await relayError()).message).toContain(HEBREW);
  });

  it('stay as the server wrote them in English', async () => {
    start('en');
    expect((await urqlError())?.graphQLErrors[0].message).toBe(ENGLISH);
    expect((await relayError()).message).toContain(ENGLISH);
  });
});
