import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { Client, Provider } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemDiscussions } from '../../charges/discussions/discussion-counter.js';
import { TransactionsTable } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const transaction = (id: string) =>
  ({
    id,
    isFee: false,
    swiftStatus: null,
    chargeId: 'charge-1',
    eventDate: '2026-03-03',
    effectiveDate: null,
    sourceEffectiveDate: null,
    amount: { raw: -1000, formatted: '-1,000.00' },
    cryptoExchangeRate: null,
    account: { id: 'account-1', name: 'Main account', type: 'BANK_ACCOUNT' },
    sourceDescription: 'Bank transfer',
    referenceKey: id,
    counterparty: null,
    missingInfoSuggestions: null,
    // A raw fixture stands in for the masked fragment.
  }) as never;

describe('the transactions table: the discussion counter on a row', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (discussions?: ItemDiscussions): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <Provider value={new Client({ url: 'http://localhost/graphql', exchanges: [] })}>
            <TransactionsTable
              transactionsProps={[transaction('tx-1'), transaction('tx-2')]}
              discussions={discussions}
            />
          </Provider>
        </MemoryRouter>,
      ),
    );

  const counters = (): HTMLButtonElement[] => [
    ...container.querySelectorAll<HTMLButtonElement>('[data-discussion-counter]'),
  ];

  it('shows a counter on the rows that have discussions, and opens the item it is on', () => {
    const onOpen = vi.fn<(itemId: string) => void>();
    render({
      summaries: new Map([
        ['tx-1', { total: 2, open: 1 }],
        ['tx-2', { total: 0, open: 0 }],
      ]),
      onOpen,
    });

    expect(counters().map(button => [button.dataset.discussionCounter, button.textContent])).toEqual(
      [['open', '1']],
    );
    act(() => counters()[0]!.click());
    expect(onOpen).toHaveBeenCalledWith('tx-1');
  });

  it('shows no counter where the table is not given the discussions', () => {
    render(undefined);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(counters()).toEqual([]);
  });
});
