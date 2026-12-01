import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TransactionsTableEntityFieldsFragmentDoc } from '../../../../gql/graphql.js';
import type { FragmentType } from '../../../../gql/index.js';
import { Counterparty } from '../counterparty.js';

vi.mock('@/hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    fetching: false,
    refresh: vi.fn(),
    businesses: [],
    selectableBusinesses: [],
  }),
}));

vi.mock('@/hooks/use-update-transaction.js', () => ({
  useUpdateTransaction: () => ({ fetching: false, updateTransaction: vi.fn() }),
}));

vi.mock('@/components/common/modals/similar-transactions-modal.js', () => ({
  SimilarTransactionsModal: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Data = FragmentType<typeof TransactionsTableEntityFieldsFragmentDoc>;

function makeData(counterparty: { __typename: string; id: string; name: string } | null): Data {
  return {
    __typename: 'CommonTransaction',
    id: 'tx-1',
    sourceDescription: 'Payment',
    counterparty,
    missingInfoSuggestions: null,
  } as unknown as Data;
}

describe('transactions table legacy counterparty cell', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(element: ReactElement): void {
    act(() => {
      root.render(
        <MemoryRouter>
          <table>
            <tbody>
              <tr>{element}</tr>
            </tbody>
          </table>
        </MemoryRouter>,
      );
    });
  }

  it('links a business counterparty to its business page', () => {
    render(
      <Counterparty
        data={makeData({ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('links a tax-category counterparty to its tax category page', () => {
    render(
      <Counterparty data={makeData({ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' })} />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('renders the picker and no link when there is no counterparty', () => {
    render(<Counterparty data={makeData(null)} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('button')).not.toBeNull();
  });
});
