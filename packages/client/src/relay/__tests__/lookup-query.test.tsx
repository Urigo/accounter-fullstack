import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UseGetTagsQuery, {
  type UseGetTagsQuery as TagsQuery,
} from '../__generated__/UseGetTagsQuery.graphql.js';
import { noteMutationAnswered } from '../../helpers/mutation-generation.js';
import {
  LOOKUP_TTL_MS,
  LookupError,
  prefetchLookup,
  readLookup,
  refreshLookup,
  useLookupQuery,
} from '../lookup-query.js';
import { createTestEnvironment, type TestPayload } from '../testing-environment.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));
vi.mock('../environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tagsNamed = (name: string): TestPayload => ({
  data: { allTags: [{ id: 'tag-1', name, namePath: null }] },
});

let sent: number;
/** What the server says to the n-th request, from 1. */
let server: (request: number) => TestPayload | Promise<TestPayload>;
let root: Root;
let container: HTMLDivElement;
let renders: string[];
let refresh: () => void;

const newEnvironment = () =>
  createTestEnvironment(() => {
    sent += 1;
    return server(sent);
  });

function Reader({ pause }: { pause?: boolean }): ReactElement {
  const [{ data, fetching, error }, ask] = useLookupQuery<TagsQuery>(
    UseGetTagsQuery,
    {},
    { pause },
  );
  refresh = ask;
  const shown = `${data?.allTags[0]?.name ?? '-'}|${fetching ? 'fetching' : 'idle'}|${error?.message ?? ''}`;
  renders.push(shown);
  return <output>{shown}</output>;
}

/** Lets a request leave and its answer come in. */
const settle = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  });
const render = async (element: ReactElement): Promise<void> => {
  await act(async () => root.render(element));
  await settle();
};
const shown = (): string | null | undefined => container.querySelector('output')?.textContent;

/** A server that keeps its answers until the test gives them, by request number. */
function heldServer(): (request: number, payload: TestPayload) => Promise<void> {
  const waiting = new Map<number, (payload: TestPayload) => void>();
  server = request => new Promise(resolve => waiting.set(request, resolve));
  return async (request, payload) => {
    waiting.get(request)!(payload);
    await settle();
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  sent = 0;
  renders = [];
  server = request => tagsNamed(`answer ${request}`);
  current.environment = newEnvironment();
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

describe('useLookupQuery', () => {
  it('says it is fetching from its first render, then shows the answer', async () => {
    await render(<Reader />);

    expect(renders[0]).toBe('-|fetching|');
    expect(shown()).toBe('answer 1|idle|');
  });

  it('sends one request for all who read the same list, together or later', async () => {
    await render(
      <>
        <Reader key="a" />
        <Reader key="b" />
      </>,
    );
    await render(<Reader key="c" />);

    expect(sent).toBe(1);
    expect(renders.at(-1)).toBe('answer 1|idle|');
  });

  it('gives a later reader the answer in its first render', async () => {
    await render(<Reader key="a" />);
    renders = [];
    await render(<Reader key="b" />);

    expect(new Set(renders)).toEqual(new Set(['answer 1|idle|']));
  });

  it('asks again once the answer is five minutes old, showing it meanwhile', async () => {
    await render(<Reader key="a" />);
    vi.setSystemTime(Date.now() + LOOKUP_TTL_MS - 1);
    await render(<Reader key="b" />);
    expect(sent).toBe(1);

    vi.setSystemTime(Date.now() + 1);
    renders = [];
    await render(<Reader key="c" />);
    expect(sent).toBe(2);
    expect(renders[0]).toBe('answer 1|fetching|');
    expect(shown()).toBe('answer 2|idle|');
  });

  it('asks again after a mutation', async () => {
    await render(<Reader key="a" />);
    noteMutationAnswered();
    await render(<Reader key="b" />);

    expect(sent).toBe(2);
    expect(shown()).toBe('answer 2|idle|');
  });

  it('does not reuse an answer sent for before a mutation was answered', async () => {
    const answer = heldServer();
    await render(<Reader key="a" />);
    noteMutationAnswered();
    await answer(1, tagsNamed('before the edit'));
    await render(<Reader key="b" />);
    expect(sent).toBe(2);

    await answer(2, tagsNamed('after the edit'));
    expect(shown()).toBe('after the edit|idle|');
  });

  it('refreshes past an older request that is still in flight', async () => {
    const answer = heldServer();
    await render(<Reader />);
    await act(async () => refresh());
    await settle();
    expect(sent).toBe(2);

    // The older answer comes last, and changes nothing.
    await answer(2, tagsNamed('new'));
    await answer(1, tagsNamed('old'));
    expect(shown()).toBe('new|idle|');
  });

  it('reads nothing while paused, even what is there', async () => {
    await readLookup<TagsQuery>(UseGetTagsQuery, {});
    await render(<Reader pause />);
    expect(shown()).toBe('-|idle|');

    renders = [];
    await render(<Reader />);
    expect(sent).toBe(1);
    expect(new Set(renders)).toEqual(new Set(['answer 1|idle|']));
  });

  it('starts over in a new store', async () => {
    await render(<Reader />);
    current.environment = newEnvironment();
    renders = [];
    await render(<Reader />);

    expect(renders[0]).toBe('-|fetching|');
    expect(shown()).toBe('answer 2|idle|');
  });

  it('reports a server that cannot be reached, and lets the next reader ask again', async () => {
    server = request => {
      if (request === 1) {
        throw new TypeError('Failed to fetch');
      }
      return tagsNamed('back');
    };
    await render(<Reader key="a" />);
    expect(shown()).toBe('-|idle|Failed to fetch');

    await render(<Reader key="b" />);
    expect(shown()).toBe('back|idle|');
  });

  it('reports the errors that come beside data, and does not reuse that answer', async () => {
    server = request =>
      request === 1 ? { ...tagsNamed('part'), errors: [{ message: 'nope' }] } : tagsNamed('whole');
    await render(<Reader key="a" />);
    expect(shown()).toBe('part|idle|nope');

    await render(<Reader key="b" />);
    expect(shown()).toBe('whole|idle|');
  });
});

describe('reading outside React', () => {
  it('shares one request between a route loader and the component', async () => {
    const answer = heldServer();
    const loader = readLookup<TagsQuery>(UseGetTagsQuery, {});
    await render(<Reader />);
    await answer(1, tagsNamed('shared'));

    expect((await loader).allTags[0]!.name).toBe('shared');
    expect(shown()).toBe('shared|idle|');
    expect(sent).toBe(1);
  });

  it('rejects a read that fails, and never a prefetch', async () => {
    server = () => {
      throw new TypeError('Failed to fetch');
    };

    await expect(readLookup<TagsQuery>(UseGetTagsQuery, {})).rejects.toBeInstanceOf(LookupError);
    await expect(prefetchLookup<TagsQuery>(UseGetTagsQuery, {})).resolves.toBeUndefined();
  });

  it('refreshes in the background: readers are not told to wait', async () => {
    const answer = heldServer();
    await render(<Reader />);
    await answer(1, tagsNamed('first'));
    renders = [];

    void refreshLookup<TagsQuery>(UseGetTagsQuery, {});
    await settle();
    await answer(2, tagsNamed('second'));
    expect(shown()).toBe('second|idle|');
    expect(renders.some(line => line.includes('fetching'))).toBe(false);
  });

  it('keeps what readers show when a background refresh fails', async () => {
    await render(<Reader />);
    server = () => {
      throw new TypeError('Failed to fetch');
    };
    await act(() => refreshLookup<TagsQuery>(UseGetTagsQuery, {}));

    expect(shown()).toBe('answer 1|idle|Failed to fetch');
  });
});
