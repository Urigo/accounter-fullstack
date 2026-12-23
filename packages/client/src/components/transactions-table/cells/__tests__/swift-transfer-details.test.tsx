import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useQuery } from 'urql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Amount } from '../amount.js';

vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useQuery: vi.fn(),
}));

const query = vi.mocked(useQuery);
let container: HTMLDivElement;
let root: Root;

function answer(result: { data?: unknown; fetching?: boolean; error?: { message: string } }): void {
  query.mockReturnValue([{ fetching: false, stale: false, ...result }, vi.fn()] as never);
}

function render(swiftStatus: { state: string; description: string } | null): void {
  act(() => {
    root.render(
      <Amount
        transaction={
          { id: 'tx-1', amount: { raw: -7.5, formatted: '$ -7.50' }, isFee: true, swiftStatus } as never
        }
      />,
    );
  });
}

function open(): string {
  act(() => container.querySelector<HTMLButtonElement>('button')?.click());
  return document.querySelector('[role="dialog"]')?.textContent ?? '';
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  query.mockReset();
});

describe('SWIFT details of a transaction', () => {
  it('opens the message of a completed transfer, without the fields it does not have', () => {
    answer({
      data: {
        transactionsByIDs: [
          {
            id: 'tx-1',
            swiftStatus: { state: 'DONE', description: 'bank description' },
            swiftTransfer: {
              partyName: 'EXAMPLE LTD',
              orderingCustomer: '1/EXAMPLE LTD\n2/1 EXAMPLE STREET',
              instructedAmount: 'USD5000,00',
              valueDateAndAmount: '240115USD4980,00',
              detailsOfCharges: 'SHA',
              remittanceInformation: '/ROC/123',
              exchangeRate: null,
            },
          },
        ],
      },
    });
    render({ state: 'DONE', description: 'bank description' });
    expect(query).not.toHaveBeenCalled();

    const text = open();

    expect(query.mock.calls[0][0].variables).toEqual({ transactionIds: ['tx-1'] });
    for (const shown of [
      '1/EXAMPLE LTD\n2/1 EXAMPLE STREET',
      'USD 5,000.00',
      'USD 4,980.00',
      '15/01/24',
      'Shared (SHA)',
      '/ROC/123',
      'bank description',
    ]) {
      expect(text).toContain(shown);
    }
    expect(text).not.toContain('Exchange rate');
  });

  it('says so when the details do not load', () => {
    answer({ error: { message: 'No connection' } });
    render({ state: 'DONE', description: '' });

    const text = open();

    expect(text).toContain('The SWIFT details could not be loaded');
    expect(text).toContain('No connection');
  });

  it('has no button on a transaction that is not from a SWIFT transfer', () => {
    render(null);
    expect(container.querySelector('button')).toBe(null);
  });
});
