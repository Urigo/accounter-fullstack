import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DepositsScreen } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: unknown) => unknown>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));
vi.mock('@/components/bank-deposits/deposit-dialog.js', () => ({ DepositDialog: () => null }));
// The table and the dialog have tests of their own: here they are what the screen hands props to.
vi.mock('@/components/bank-deposits/index.js', () => ({
  DepositsTransactionsTable: ({
    reassignToken,
    onOpenDiscussions,
  }: {
    reassignToken?: number;
    onOpenDiscussions?: (transactionId: string) => void;
  }) => (
    <div data-table data-token={reassignToken}>
      <button type="button" data-open onClick={() => onOpenDiscussions?.('tx-1')} />
    </div>
  ),
}));
vi.mock('@/components/charges/discussions/item-discussions-dialog.js', () => ({
  ItemDiscussionsDialog: ({
    target,
    onChange,
  }: {
    target: { kind: string; id: string } | null;
    onChange: () => void;
  }) => (
    <div data-dialog-target={target ? `${target.kind}:${target.id}` : ''}>
      <button type="button" data-dialog-change onClick={onChange} />
    </div>
  ),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  useQueryMock.mockReset();
  refetchMock.mockReset();
  useQueryMock.mockReturnValue([
    {
      fetching: false,
      data: {
        allDeposits: [
          {
            id: 'deposit-1',
            name: 'Deposit',
            currency: 'ILS',
            openDate: '2026-01-01',
            closeDate: null,
            isOpen: true,
            metadata: {
              id: 'metadata-1',
              currentBalance: { raw: 1000, formatted: '1,000.00' },
              totalDeposit: { raw: 1000, formatted: '1,000.00' },
              totalInterest: { raw: 0, formatted: '0.00' },
            },
          },
        ],
      },
    },
    refetchMock,
  ]);
  act(() => root.render(<DepositsScreen />));
  // Open the deposit's transactions.
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!.click());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const dialogTarget = (): string | undefined =>
  container.querySelector<HTMLElement>('[data-dialog-target]')?.dataset['dialogTarget'];

describe('the bank deposits screen: discussions', () => {
  it('opens the dialog on the transaction whose counter was pressed', () => {
    expect(dialogTarget()).toBe('');

    act(() => container.querySelector<HTMLButtonElement>('[data-open]')!.click());

    expect(dialogTarget()).toBe('transaction:tx-1');
  });

  it('reads the transactions of every open deposit again after a change, and not the deposits', () => {
    const token = (): string | undefined =>
      container.querySelector<HTMLElement>('[data-table]')?.dataset['token'];
    expect(token()).toBe('0');

    act(() => container.querySelector<HTMLButtonElement>('[data-dialog-change]')!.click());

    expect(token()).toBe('1');
    expect(refetchMock).not.toHaveBeenCalled();
  });
});
