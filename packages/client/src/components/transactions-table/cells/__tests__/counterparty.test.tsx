import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import type { TransactionsTableRowType } from '../../columns.js';
import { Counterparty } from '../counterparty.js';

vi.mock('@/hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    fetching: false,
    refresh: vi.fn(),
    businesses: [],
    selectableBusinesses: [],
  }),
}));

vi.mock('@/hooks/use-get-security-businesses.js', () => ({
  useGetSecurityBusinesses: () => ({ fetching: false, selectableSecurityBusinesses: [] }),
}));

vi.mock('@/hooks/use-update-transaction.js', () => ({
  useUpdateTransaction: () => ({ fetching: false, updateTransaction: vi.fn() }),
}));

vi.mock('@/components/common/modals/similar-transactions-modal.js', () => ({
  SimilarTransactionsModal: () => null,
}));

function makeTransaction(
  counterparty: { __typename: string; id: string; name: string } | null,
): TransactionsTableRowType {
  return {
    __typename: 'CommonTransaction',
    id: 'tx-1',
    isFee: false,
    chargeId: 'charge-1',
    eventDate: '2024-01-01',
    effectiveDate: '2024-01-02',
    sourceEffectiveDate: null,
    sourceDescription: 'Payment',
    referenceKey: null,
    amount: { raw: -10, formatted: '-10 ILS' },
    cryptoExchangeRate: null,
    account: { id: 'acc-1', name: 'Bank', type: 'BANK_ACCOUNT' },
    counterparty,
    missingInfoSuggestions: null,
    onUpdate: vi.fn(),
    editTransaction: vi.fn(),
  } as unknown as TransactionsTableRowType;
}

describe('transactions table counterparty cell', () => {
  it('links a business counterparty to its business page', () => {
    const { container } = renderWithRouter(
      <Counterparty
        transaction={makeTransaction({
          __typename: 'LtdFinancialEntity',
          id: 'b-1',
          name: 'Acme',
        })}
      />,
    );
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/businesses/b-1');
    expect(link.textContent).toBe('Acme');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('links a tax-category counterparty to its tax category page', () => {
    const { container } = renderWithRouter(
      <Counterparty
        transaction={makeTransaction({ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('renders the picker and no link when there is no counterparty', () => {
    const { container } = renderWithRouter(<Counterparty transaction={makeTransaction(null)} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('button')).not.toBeNull();
  });
});
