import { act, useLayoutEffect, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  commitLocalUpdate,
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
  type Variables,
} from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaxCategoryQuery } from '../__generated__/TaxCategoryQuery.graphql.js';
import { taxCategoryQuery } from '../../components/screens/tax-categories/tax-category.js';
import { noteMutationAnswered } from '../../helpers/mutation-generation.js';
import { noteFetched } from '../network.js';
import {
  fetchSectionQuery,
  prefetchSectionQuery,
  useSectionQuery,
  type SectionQueryResult,
} from '../section-query.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));

vi.mock('../environment.js', () => ({
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

const answerFor = (id: string, name: string) => ({
  data: {
    financialEntity: {
      __typename: 'TaxCategory',
      id,
      name,
      createdAt: '2026-01-01T00:00:00Z',
      isActive: true,
      taxExcluded: false,
      revalueAtYearEnd: false,
      irsCode: null,
      ownerId: 'owner-1',
      sortCode: null,
      businesses: [],
    },
  },
});

let names: Record<string, string>;
const requests: Variables[] = [];
/** When set, answers wait in `pending` until a test lets them through. */
let delayAnswers: boolean;
/** When set, a delayed answer leaves its request open: its end waits in `pending` in turn. */
let endLater: boolean;
/** When set, the server cannot be reached. */
let failing: boolean;
const pending: (() => void)[] = [];

function createEnvironment(): Environment {
  return new Environment({
    network: Network.create((_request, variables) => {
      requests.push(variables);
      if (failing) {
        return Observable.create(sink => sink.error(new Error('offline')));
      }
      const id = variables.taxCategoryId as string;
      const answer = answerFor(id, names[id] ?? 'unknown') as GraphQLResponse;
      if (!delayAnswers) {
        return Observable.from(answer);
      }
      return Observable.create(sink => {
        pending.push(() => {
          sink.next(answer);
          if (endLater) {
            pending.push(() => sink.complete());
          } else {
            sink.complete();
          }
        });
      });
    }),
    store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
  });
}

let root: Root;
let container: HTMLDivElement;
let seen: SectionQueryResult<{ financialEntity: { name: string } }>[];
let refetch: () => Promise<void>;

type ReaderProps = { id: string; keep?: boolean; asAnswered?: boolean; pause?: boolean };

function Reader({ id, keep, asAnswered, pause }: ReaderProps): ReactElement {
  const [result, refetchIt] = useSectionQuery<TaxCategoryQuery>(
    taxCategoryQuery,
    { taxCategoryId: id },
    { keepPreviousData: keep, asAnswered, pause },
  );
  seen.push(result as (typeof seen)[number]);
  refetch = refetchIt;
  return <span>{result.data?.financialEntity.name ?? '-'}</span>;
}

async function render(id: string, keep = false): Promise<void> {
  await act(async () => root.render(<Reader id={id} keep={keep} />));
}

async function answerPending(): Promise<void> {
  await act(async () => {
    for (const answer of pending.splice(0)) {
      answer();
    }
  });
}

/** Lets the answers through after the render it is part of, before that render's effects run. */
function AnswerOnLayout(): null {
  useLayoutEffect(() => {
    for (const answer of pending.splice(0)) {
      answer();
    }
  }, []);
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  current.environment = createEnvironment();
  names = { 'tc-1': 'Office supplies', 'tc-2': 'Travel' };
  delayAnswers = false;
  endLater = false;
  failing = false;
  pending.length = 0;
  requests.length = 0;
  seen = [];
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

describe('useSectionQuery', () => {
  it('fetches what the store does not have, and reports it as fetching until it is in', async () => {
    await render('tc-1');

    expect(requests).toEqual([{ taxCategoryId: 'tc-1' }]);
    expect(seen[0]).toMatchObject({ data: undefined, fetching: true });
    expect(seen.at(-1)).toMatchObject({ fetching: false });
    expect(container.textContent).toBe('Office supplies');
  });

  // The route loader fetched it a moment ago: the screen shows it without asking again.
  it('reads what a loader fetched recently from the store, without a request', async () => {
    await fetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    requests.length = 0;

    await render('tc-1');

    expect(requests).toEqual([]);
    expect(seen[0]).toMatchObject({ fetching: false });
    expect(container.textContent).toBe('Office supplies');
  });

  it('shows the new data after a refetch', async () => {
    await render('tc-1');
    names['tc-1'] = 'Office equipment';

    await act(async () => refetch());

    expect(requests).toHaveLength(2);
    expect(container.textContent).toBe('Office equipment');
  });

  describe('when another query brings the same object, without what its fragments read', () => {
    const bringPart = (id: string): void =>
      act(() =>
        commitLocalUpdate(current.environment as Environment, store => {
          const entity = store.create(id, 'TaxCategory');
          entity.setValue(id, 'id').setValue('From elsewhere', 'name');
          store.getRoot().setLinkedRecord(entity, 'financialEntity', { id });
        }),
      );

    it('waits for its own answer', async () => {
      names['tc-slow'] = 'Its own';
      delayAnswers = true;
      await render('tc-slow');
      bringPart('tc-slow');
      expect(container.textContent).toBe('-');
      expect(seen.at(-1)).toMatchObject({ data: undefined, fetching: true });

      await answerPending();
      expect(container.textContent).toBe('Its own');
    });

    it('still reports that its own request failed, until another try', async () => {
      failing = true;
      await render('tc-failed');
      bringPart('tc-failed');
      expect(seen.at(-1)?.data).toBeUndefined();
      expect(seen.at(-1)?.error?.message).toBe('offline');

      failing = false;
      names['tc-failed'] = 'Its own';
      await act(async () => refetch());
      expect(container.textContent).toBe('Its own');
      expect(seen.at(-1)?.error).toBeUndefined();
    });
  });

  it('asks again when a refetch joined a request sent before the last save', async () => {
    delayAnswers = true;
    await render('tc-1');
    await answerPending();
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    // one refetch is under way when something is saved, and the save asks for another
    await act(async () => void refetch());
    noteMutationAnswered();
    names['tc-1'] = 'Renamed';
    const sentBefore = requests.length;
    await act(async () => void refetch());
    expect(requests).toHaveLength(sentBefore);
    await answerPending();
    expect(requests).toHaveLength(sentBefore + 1);
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    await answerPending();
    expect(container.textContent).toBe('Renamed');
    expect(requests).toHaveLength(sentBefore + 1);
  });

  it('waits for the rest of a request sent before the last save, then asks again', async () => {
    delayAnswers = true;
    endLater = true;
    await render('tc-1');
    await answerPending();
    await answerPending();
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    // a refetch has its first part, and deferred parts are still to come, when something is saved
    await act(async () => void refetch());
    await answerPending();
    noteMutationAnswered();
    names['tc-1'] = 'Renamed';
    const sentBefore = requests.length;
    await act(async () => void refetch());
    expect(requests).toHaveLength(sentBefore);

    // the old request ends: only now can the new one be sent and not join it
    await answerPending();
    expect(requests).toHaveLength(sentBefore + 1);
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    await answerPending();
    expect(container.textContent).toBe('Renamed');
    expect(requests).toHaveLength(sentBefore + 1);
  });

  it('reads again when the variables change, and never shows the other read’s data', async () => {
    await render('tc-1');
    seen = [];

    await render('tc-2');

    expect(requests.at(-1)).toEqual({ taxCategoryId: 'tc-2' });
    expect(seen.map(result => result.data?.financialEntity.name)).not.toContain('Office supplies');
    expect(container.textContent).toBe('Travel');
  });

  it('shows nothing of the other read while the new one is under way', async () => {
    await render('tc-1');
    delayAnswers = true;
    seen = [];

    await render('tc-2');
    expect(container.textContent).toBe('-');
    expect(seen.at(-1)?.fetching).toBe(true);

    await answerPending();
    expect(seen.map(result => result.data?.financialEntity.name)).not.toContain('Office supplies');
    expect(container.textContent).toBe('Travel');
  });

  it('with keepPreviousData, does not pass the last read’s data for the answer of one that failed', async () => {
    await render('tc-1', true);
    failing = true;
    await render('tc-2', true);
    expect(container.textContent).toBe('-');
    expect(seen.at(-1)?.error?.message).toBe('offline');
    expect(seen.at(-1)?.fetching).toBe(false);
  });

  it('says parts are still to come until the answer is complete', async () => {
    delayAnswers = true;
    await render('tc-1');
    expect(seen.at(-1)?.hasNext).toBe(true);
    await answerPending();
    expect(seen.at(-1)?.hasNext).toBe(false);
  });

  it('asAnswered: gives each answer as it came, and follows no other change in the store', async () => {
    await act(async () => {
      await fetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, { taxCategoryId: 'tc-1' });
    });
    delayAnswers = true;
    await act(async () => root.render(<Reader id="tc-1" asAnswered />));
    // What the store has is not shown: a draft starts from the server's answer.
    expect(container.textContent).toBe('-');
    await answerPending();
    expect(container.textContent).toBe('Office supplies');
    const first = seen.at(-1)?.data;

    act(() =>
      commitLocalUpdate(current.environment as Environment, store =>
        store.get('tc-1')?.setValue('Renamed elsewhere', 'name'),
      ),
    );
    expect(seen.at(-1)?.data).toBe(first);

    names['tc-1'] = 'Renamed on the server';
    delayAnswers = false;
    await act(async () => refetch());
    expect(container.textContent).toBe('Renamed on the server');
  });

  it('with keepPreviousData, keeps the last read’s data until the new one is in', async () => {
    await render('tc-1', true);
    delayAnswers = true;

    await render('tc-2', true);
    expect(container.textContent).toBe('Office supplies');
    expect(seen.at(-1)?.fetching).toBe(true);

    await answerPending();
    expect(container.textContent).toBe('Travel');
    expect(seen.at(-1)?.fetching).toBe(false);
  });
});

// Each test uses its own ids: what was sent when is kept by the module, from one test to the next.
describe('prefetchSectionQuery', () => {
  it('fetches into the store for a section that opens later, which then sends nothing', async () => {
    names['tc-3'] = 'Prefetched';
    const request = prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, {
      taxCategoryId: 'tc-3',
    });
    expect(request).not.toBeNull();
    expect(requests).toEqual([{ taxCategoryId: 'tc-3' }]);
    await request;
    // The network layer notes a request as it sends it; this test's network does not.
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-3' });
    // What the server has now: the section shows what was prefetched, without asking.
    names['tc-3'] = 'Changed since';
    requests.length = 0;

    await render('tc-3');

    expect(requests).toEqual([]);
    expect(seen[0]).toMatchObject({ fetching: false });
    expect(container.textContent).toBe('Prefetched');
  });

  describe('when the answer arrives between the render of the section and its effects', () => {
    const openAsTheAnswerArrives = async (id: string) => {
      names[id] = 'Prefetched';
      delayAnswers = true;
      void prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, { taxCategoryId: id });
      noteFetched(taxCategoryQuery, { taxCategoryId: id });
      await act(async () =>
        root.render(
          <>
            <Reader id={id} />
            <AnswerOnLayout />
          </>,
        ),
      );
    };

    it('shows it, and sends nothing', async () => {
      await openAsTheAnswerArrives('tc-6');

      expect(requests).toEqual([{ taxCategoryId: 'tc-6' }]);
      expect(seen[0]).toMatchObject({ data: undefined, fetching: true });
      expect(seen.at(-1)).toMatchObject({ fetching: false, hasNext: false });
      expect(container.textContent).toBe('Prefetched');
    });

    it('follows a request that has more to come', async () => {
      endLater = true;
      await openAsTheAnswerArrives('tc-7');

      expect(container.textContent).toBe('Prefetched');
      expect(seen.at(-1)).toMatchObject({ fetching: false, hasNext: true });

      await answerPending();
      expect(seen.at(-1)?.hasNext).toBe(false);
      expect(requests).toHaveLength(1);
    });
  });

  it('fetches for a section that waits to be opened, which then sends nothing', async () => {
    names['tc-8'] = 'Prefetched';
    await act(async () => root.render(<Reader id="tc-8" pause />));
    await act(async () => {
      await prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, { taxCategoryId: 'tc-8' });
    });
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-8' });
    expect(container.textContent).toBe('-');

    await act(async () => root.render(<Reader id="tc-8" />));

    expect(requests).toHaveLength(1);
    expect(container.textContent).toBe('Prefetched');
  });

  it('sends nothing for what went out a moment ago, or is on its way', () => {
    noteFetched(taxCategoryQuery, { taxCategoryId: 'tc-4' });

    expect(
      prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, { taxCategoryId: 'tc-4' }),
    ).toBeNull();
    expect(requests).toEqual([]);
  });

  // The network layer notes what it sends in Relay's form, where a variable left out is null.
  it('takes a variable left undefined as the null that was sent', () => {
    noteFetched(taxCategoryQuery, { taxCategoryId: null });

    expect(
      prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, {
        taxCategoryId: undefined as unknown as string,
      }),
    ).toBeNull();
    expect(requests).toEqual([]);
  });

  it('resolves once the data is in, not before', async () => {
    delayAnswers = true;
    let done = false;
    void prefetchSectionQuery<TaxCategoryQuery>(taxCategoryQuery, {
      taxCategoryId: 'tc-5',
    })?.then(() => {
      done = true;
    });
    await act(async () => undefined);
    expect(done).toBe(false);

    await answerPending();
    expect(done).toBe(true);
  });
});
