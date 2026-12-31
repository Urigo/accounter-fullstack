import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BankBalanceChange } from '../bank-balance.js';
import { Breakdown } from '../breakdown.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// `useFragment` hands back the plain fixture it is given (see `src/relay/testing.ts`).
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key ?? null,
}));

const paid = (id: string | null, raw: number, transactionsCount = 1) => ({
  counterparty: id && { __typename: 'LtdFinancialEntity', id, name: `Shop ${id}` },
  amount: { raw },
  transactionsCount,
});
const report = (changes: object = {}) => ({
  incomeByCounterparty: [paid('client', 1000)],
  expenseByCounterparty: [paid('a', -75, 2), paid(null, -25)],
  incomeByTag: [],
  expenseByTag: [
    { tag: { id: 't', name: 'Rent', namePath: ['Office'] }, amount: { raw: -100 }, transactionsCount: 3 },
  ],
  ...changes,
});

let container: HTMLDivElement;
let root: Root;
const onNarrow = vi.fn<(narrowing: unknown) => void>();

beforeEach(() => {
  container = window.document.createElement('div');
  window.document.body.append(container);
  root = createRoot(container);
  onNarrow.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (shown: object, before?: object): void =>
  act(() =>
    root.render(
      <MemoryRouter>
        <Breakdown report={shown as never} before={before as never} onNarrow={onNarrow} />
      </MemoryRouter>,
    ),
  );
const list = (side: 0 | 1): string[] =>
  [...container.querySelectorAll('h3')[side].parentElement!.querySelectorAll('li')].map(
    ({ textContent }) => textContent,
  );
const press = (label: string): void =>
  act(() =>
    [...container.querySelectorAll('button')]
      .find(button => [button.textContent, button.getAttribute('aria-label')].includes(label))!
      .click(),
  );

describe('who paid and who was paid', () => {
  it('lists each side with the part of each', () => {
    render(report());
    expect(list(0)).toEqual(['Shop clientOpen$1,000100%']);
    expect(list(1)).toEqual(['Shop aOpen-$7575%', 'No counterparty-$2525%']);
  });

  it('narrows the report to a name, or leaves it out', () => {
    render(report());
    press('Show only Shop a');
    press('Leave out Shop a');
    press('Tags');
    press('Show only Rent');
    expect(onNarrow.mock.calls).toEqual([
      [{ by: 'counterparty', id: 'a', mode: 'only' }],
      [{ by: 'counterparty', id: 'a', mode: 'without' }],
      [{ by: 'tag', id: 't', mode: 'only' }],
    ]);
    expect(list(0)).toEqual([]);
    expect(container.textContent).toContain('No money came in.');
  });

  it('sums what it does not show, and shows it on request', () => {
    const many = Array.from({ length: 10 }, (_, i) => paid(String(i), -100 + i));
    render(report({ expenseByCounterparty: many }));
    expect(list(1)).toHaveLength(7);
    press('Show 3 more -$276');
    expect(list(1)).toHaveLength(10);
  });

  it('sets each beside the year before', () => {
    render(report(), report({ expenseByCounterparty: [paid('a', -60)] }));
    expect(list(1)[0]).toContain('-$60\u2069 the year before');
    expect(list(1)[1]).toContain('New');
  });
});

describe('why the bank balance changed', () => {
  const usd = (raw: number) => ({ raw });
  const change = {
    opening: usd(1000),
    net: usd(-50),
    moves: [
      {
        kind: 'SECURITIES',
        amount: usd(-400),
        counterparties: [
          { counterparty: { __typename: 'LtdFinancialEntity', id: 'f', name: 'Fund' }, amount: usd(-500) },
          { counterparty: { __typename: 'LtdFinancialEntity', id: 'g', name: 'Bond' }, amount: usd(100) },
        ],
      },
    ],
    otherAccounts: usd(0.2),
    timing: usd(480),
    other: usd(0),
    closing: usd(1030),
  };
  const show = (bankBalanceChange: object | null): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <BankBalanceChange report={{ bankBalanceChange } as never} />
        </MemoryRouter>,
      ),
    );

  it('goes from the opening balance to the closing one, without the lines that are nothing', () => {
    show(change);
    expect(
      [...container.querySelectorAll('dl > div')].map(line => [
        line.querySelector('dt')!.firstChild!.textContent,
        line.querySelector('dd')!.textContent,
      ]),
    ).toEqual([
      ['Opening bank balance', '$1,000.00'],
      ['Net', '-$50.00'],
      ['To and from securities', '-$400.00'],
      ['Booked on another day', '+$480.00'],
      ['Closing bank balance', '$1,030.00'],
    ]);
    expect([...container.querySelectorAll('dl li')].map(({ textContent }) => textContent)).toEqual([
      'Fund-$500',
      'Bond$100',
    ]);
  });

  it('says nothing where the server cannot explain it', () => {
    show(null);
    expect(container.textContent).toBe('');
  });
});
