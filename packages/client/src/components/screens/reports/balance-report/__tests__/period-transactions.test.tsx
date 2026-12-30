import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PeriodTransactions, transactionsCsv } from '../period-transactions.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// `useFragment` hands back the plain fixture it is given (see `src/relay/testing.ts`).
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../../../relay/all-charges/prefetch-on-approach.js', () => ({
  usePrefetchChargeDetails: () => vi.fn(),
  usePrefetchOnApproach: () => ({}),
}));
vi.mock('../../../../../relay/all-charges/row-expansion.js', () => ({
  RowExpansion: ({ chargeId, onChange }: { chargeId: string; onChange: () => void }) => (
    <button type="button" data-expansion={chargeId} onClick={onChange} />
  ),
}));
// The dialog has tests of its own; here it is only what a counter opens, and how it is told.
vi.mock('../../../../charges/discussions/item-discussions-dialog.js', () => ({
  ItemDiscussionsDialog: ({
    target,
    onChange,
  }: {
    target: { kind: string; id: string };
    onChange: () => void;
  }) => (
    <button type="button" data-dialog={`${target.kind}:${target.id}`} onClick={onChange} />
  ),
}));

const row = (id: string, changes: object = {}, amountUsd: number | null = -10) => ({
  amountUsd: amountUsd === null ? null : { raw: amountUsd },
  transaction: {
    id,
    chargeId: `charge-${id}`,
    eventDate: '2026-03-03',
    effectiveDate: null,
    sourceDescription: `Transfer ${id}`,
    discussionSummary: { total: 0, open: 0 },
    amount: { raw: -10, currency: 'USD' },
    account: { id: 'account', name: 'Main' },
    counterparty: { __typename: 'LtdFinancialEntity', id: `business-${id}`, name: `Shop ${id}` },
    ...changes,
  },
});

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn<() => void>();

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  onChange.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (transactions: ReturnType<typeof row>[]): Promise<void> =>
  act(async () =>
    root.render(
      <MemoryRouter>
        <PeriodTransactions
          report={{ transactions } as never}
          label="March 2026"
          fileName="transactions"
          onChange={onChange}
        />
      </MemoryRouter>,
    ),
  );
const rows = (): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('tr[data-charge-id]')];
const button = (text: string): HTMLButtonElement =>
  [...container.querySelectorAll('button')].find(({ textContent }) => textContent === text)!;
const press = (element: HTMLElement): Promise<void> => act(async () => element.click());

describe('the transactions of an open period', () => {
  it('opens the charge under a row, from anywhere on it, one at a time', async () => {
    await render([row('a'), row('b')]);
    await press(rows()[0].querySelectorAll('td')[3]);
    await vi.waitFor(() =>
      expect(container.querySelector('[data-expansion="charge-a"]')).not.toBeNull(),
    );
    await press(rows()[1].querySelector('button')!);
    await vi.waitFor(() =>
      expect(container.querySelector('[data-expansion="charge-b"]')).not.toBeNull(),
    );
    expect(container.querySelectorAll('[data-expansion]')).toHaveLength(1);
    // An edit in the charge may change the report.
    await press(container.querySelector<HTMLElement>('[data-expansion]')!);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('links the counterparty to its page', async () => {
    await render([row('a')]);
    expect(rows()[0].querySelector('a')!.getAttribute('href')).toBe('/businesses/business-a');
  });

  it('draws the largest first and the rest on request', async () => {
    await render(Array.from({ length: 120 }, (_, i) => row(String(i))));
    expect(rows()).toHaveLength(50);
    expect(container.textContent).toContain('50 of 120 shown');
    await press(button('Show more'));
    expect(rows()).toHaveLength(100);
    await press(button('Show all'));
    expect(rows()).toHaveLength(120);
    expect(container.textContent).not.toContain('shown');
  });

  it('finds a transaction by its counterparty, description, account or amount', async () => {
    await render([row('a'), row('b', { amount: { raw: -98.5, currency: 'USD' } })]);
    const search = async (text: string) => {
      const input = container.querySelector('input')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      return rows().map(({ dataset }) => dataset['chargeId']);
    };
    expect(await search('shop B')).toEqual(['charge-b']);
    expect(await search('transfer a')).toEqual(['charge-a']);
    expect(await search('98.5')).toEqual(['charge-b']);
    expect(await search('main')).toHaveLength(2);
    expect(await search('nobody')).toEqual([]);
    expect(container.textContent).toContain('No transaction matches the search.');
  });

  it('adds the dollars when a transaction is in another currency, and says when there are none', async () => {
    const headers = () => [...container.querySelectorAll('th')].map(({ textContent }) => textContent);
    await render([row('a')]);
    expect(headers()).not.toContain('In USD');
    await render([
      row('a', { amount: { raw: -37, currency: 'ILS' } }),
      row('b', { amount: { raw: -5, currency: 'GRT' } }, null),
    ]);
    expect(headers()).toContain('In USD');
    expect(rows().map(line => [...line.querySelectorAll('td')].at(-1)!.textContent)).toEqual([
      '-$10.00',
      '–',
    ]);
  });

  it('says when the bank booked it on another day', async () => {
    await render([row('a', { effectiveDate: '2026-03-01' })]);
    expect(rows()[0].querySelectorAll('td')[1].textContent).toBe('01/03/26Booked 03/03/26');
  });

  it('shows the counter of discussions, which opens them and not the charge', async () => {
    await render([
      row('a', { discussionSummary: { total: 2, open: 1 } }),
      row('b', { discussionSummary: { total: 1, open: 0 } }),
      row('c'),
    ]);
    const counters = [...container.querySelectorAll<HTMLElement>('[data-discussion-counter]')];
    expect(counters.map(counter => [counter.dataset['discussionCounter'], counter.textContent])).toEqual(
      [
        ['open', '1'],
        ['quiet', ''],
      ],
    );
    await press(counters[0]);
    await vi.waitFor(() =>
      expect(container.querySelector('[data-dialog="transaction:a"]')).not.toBeNull(),
    );
    expect(container.querySelector('[data-expansion]')).toBeNull();
    await press(container.querySelector<HTMLElement>('[data-dialog]')!);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('the file of the transactions', () => {
  it('has a line a transaction, with its charge', () => {
    const lines = transactionsCsv([
      row('a', { effectiveDate: '2026-03-01', sourceDescription: 'Rent, March' }),
    ] as never).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Rent, March');
    expect(lines[1]).toContain('charge-a');
    expect(lines[1]).toContain('-10.00');
  });
});
