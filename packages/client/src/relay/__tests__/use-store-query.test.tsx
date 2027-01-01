import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RelayEnvironmentProvider } from 'react-relay';
import {
  commitLocalUpdate,
  Environment,
  Network,
  Observable,
  RecordSource,
  Store,
  type GraphQLResponse,
} from 'relay-runtime';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { TaxCategoryQuery } from '../__generated__/TaxCategoryQuery.graphql.js';
import { taxCategoryQuery } from '../../components/screens/tax-categories/tax-category.js';
import { useStoreQuery } from '../use-store-query.js';

const VARIABLES = { taxCategoryId: 'tc-1' };

let answer: () => void;
let environment: Environment;
let container: HTMLDivElement;
let root: Root;

function Reader(): ReactElement {
  const data = useStoreQuery<TaxCategoryQuery>(taxCategoryQuery, VARIABLES, 'store-or-network');
  return <span>{data?.financialEntity?.name ?? '-'}</span>;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  environment = new Environment({
    network: Network.create(() =>
      Observable.create(sink => {
        answer = () => {
          sink.next({
            data: {
              financialEntity: {
                __typename: 'TaxCategory',
                id: 'tc-1',
                name: 'Office supplies',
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
        };
      }),
    ),
    store: new Store(new RecordSource()),
  });
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

const rename = (name: string): void =>
  act(() =>
    commitLocalUpdate(environment, store => {
      const entity = store.get('tc-1') ?? store.create('tc-1', 'TaxCategory');
      entity.setValue('tc-1', 'id').setValue(name, 'name');
      store.getRoot().setLinkedRecord(entity, 'financialEntity', { id: 'tc-1' });
    }),
  );

it('waits for its own answer, and follows the store from then on', async () => {
  await act(async () =>
    root.render(
      <RelayEnvironmentProvider environment={environment}>
        <Reader />
      </RelayEnvironmentProvider>,
    ),
  );
  // Another query brought the object, without what this one's fragments read
  rename('From elsewhere');
  expect(container.textContent).toBe('-');

  await act(async () => answer());
  expect(container.textContent).toBe('Office supplies');

  rename('Renamed');
  expect(container.textContent).toBe('Renamed');
});
