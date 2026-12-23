import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimilarTransactionsModal } from '../similar-transactions-modal.js';

const { updateTransactions, similarTransactions } = vi.hoisted(() => ({
  updateTransactions: vi.fn(async (_variables: unknown) => undefined),
  similarTransactions: [
    {
      id: 'transaction-1',
      account: { id: 'account-1', name: '12-345678', type: 'BANK_ACCOUNT' },
      amount: { raw: -7.5, formatted: '$ -7.50' },
      eventDate: '2026-12-21',
      effectiveDate: '2026-12-21',
      sourceDescription: 'Swift Fee: FIRST',
    },
    {
      id: 'transaction-2',
      account: { id: 'account-1', name: '12-345678', type: 'BANK_ACCOUNT' },
      amount: { raw: -8, formatted: '$ -8.00' },
      eventDate: '2026-12-22',
      effectiveDate: '2026-12-24',
      sourceDescription: 'Swift Fee: SECOND',
    },
  ],
}));

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useQuery: () => [{ data: { similarTransactions }, fetching: false }, vi.fn()],
}));

vi.mock('../../../../hooks/use-update-transactions.js', () => ({
  useUpdateTransactions: () => ({ fetching: false, updateTransactions }),
}));

describe('SimilarTransactionsModal', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onOpenChange = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        <SimilarTransactionsModal
          transactionId="transaction-0"
          counterpartyId="counterparty-1"
          open
          onOpenChange={onOpenChange}
        />,
      ),
    );
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const approve = () =>
    [...dialog().querySelectorAll('button')].find(b => b.textContent === 'Approve selected')!;
  const checkboxes = () => [...dialog().querySelectorAll<HTMLElement>('[role="checkbox"]')];

  it('shows a value date only where it differs from the event date', () => {
    const [first, second] = dialog().querySelectorAll('tbody tr');
    expect(first.textContent).toContain('2026-12-21');
    expect(first.textContent).not.toContain('Value date');
    expect(second.textContent).toContain('2026-12-22');
    expect(second.textContent).toContain('Value date 2026-12-24');
  });

  it('approves only the selected transactions, and nothing when none is selected', async () => {
    expect(dialog().textContent).toContain('0 of 2 selected');
    expect(approve().disabled).toBe(true);

    await act(async () => checkboxes()[2].click());
    expect(dialog().textContent).toContain('1 of 2 selected');
    await act(async () => approve().click());

    expect(updateTransactions).toHaveBeenCalledExactlyOnceWith({
      transactionIds: ['transaction-2'],
      fields: { counterpartyId: 'counterparty-1' },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
