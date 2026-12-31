import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
  type Variables,
} from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { taxCategoryQuery } from '../../components/screens/tax-categories/tax-category.js';
import type { TaxCategoryQuery } from '../__generated__/TaxCategoryQuery.graphql.js';
import { useFormQuery } from '../form-query.js';

const { current } = vi.hoisted(() => ({ current: { environment: null as unknown } }));

vi.mock('../environment.js', () => ({
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));

/** The name the server has for each category, or the failure it answers with. */
let names: Record<string, string | Error>;
let requests: Variables[];
let pending: (() => void)[];
let environment: Environment;

function createEnvironment(): Environment {
  return new Environment({
    network: Network.create((_request, variables) => {
      requests.push(variables);
      const id = variables.taxCategoryId as string;
      return Observable.create<GraphQLResponse>(sink => {
        pending.push(() => {
          const name = names[id]!;
          if (name instanceof Error) {
            sink.error(name);
            return;
          }
          sink.next({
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
          } as GraphQLResponse);
          sink.complete();
        });
      });
    }),
    store: new Store(new RecordSource(), { gcScheduler: () => undefined }),
  });
}

function Form({ id, pause }: { id: string; pause?: boolean }): ReactElement {
  const { data, fetching, error } = useFormQuery<TaxCategoryQuery>(
    taxCategoryQuery,
    { taxCategoryId: id },
    { pause },
  );
  if (fetching) return <span>loading</span>;
  return <span>{error?.message ?? data?.financialEntity.name}</span>;
}

let root: Root;
let container: HTMLDivElement;

const open = (id: string): Promise<void> => act(async () => root.render(<Form id={id} />));
const close = (): Promise<void> => act(async () => root.render(null));
const answer = (): Promise<void> =>
  act(async () => {
    for (const send of pending.splice(0)) send();
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  names = { 'tc-1': 'Office supplies', 'tc-2': 'Travel' };
  requests = [];
  pending = [];
  environment = createEnvironment();
  current.environment = environment;
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

describe('useFormQuery', () => {
  // The edit was saved outside Relay, so the store still has the old value.
  it('waits for the server when it opens again, instead of showing what the store has', async () => {
    await open('tc-1');
    await answer();
    expect(container.textContent).toBe('Office supplies');
    await close();
    names['tc-1'] = 'Stationery';

    await open('tc-1');

    expect(container.textContent).toBe('loading');
    await answer();
    expect(container.textContent).toBe('Stationery');
    expect(requests).toHaveLength(2);
  });

  it('keeps what it opened with when the store changes', async () => {
    await open('tc-1');
    await answer();

    await act(async () => {
      environment.commitUpdate(store => {
        const record = store.get("tc-1");
        expect(record).toBeTruthy();
        record!.setValue('Renamed elsewhere', 'name');
      });
    });

    expect(container.textContent).toBe('Office supplies');
  });

  it('shows nothing of the last object when it is given another', async () => {
    await open('tc-1');
    await answer();

    await open('tc-2');

    expect(container.textContent).toBe('loading');
    await answer();
    expect(container.textContent).toBe('Travel');
  });

  it('reports a failure', async () => {
    names['tc-1'] = new Error('no answer');

    await open('tc-1');
    await answer();

    expect(container.textContent).toBe('no answer');
  });

  // A confirmation that stays mounted while it is closed.
  it('asks nothing while paused, and afresh each time the pause is lifted', async () => {
    const show = (pause: boolean): Promise<void> =>
      act(async () => root.render(<Form id="tc-1" pause={pause} />));
    await show(true);
    expect(requests).toHaveLength(0);
    expect(container.textContent).toBe('');

    await show(false);
    expect(container.textContent).toBe('loading');
    await answer();
    expect(container.textContent).toBe('Office supplies');

    await show(true);
    expect(container.textContent).toBe('');
    names['tc-1'] = 'Stationery';
    await show(false);
    expect(container.textContent).toBe('loading');
    await answer();
    expect(container.textContent).toBe('Stationery');
    expect(requests).toHaveLength(2);
  });
});
