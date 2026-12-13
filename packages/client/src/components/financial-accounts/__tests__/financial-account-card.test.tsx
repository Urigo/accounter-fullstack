import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency, FinancialAccountType } from '@/gql/graphql.js';
import { FinancialAccountCard } from '../financial-account-card.js';
import type { FinancialAccount } from '../types.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account: FinancialAccount = {
  id: 'fa-1',
  name: 'Main',
  number: '1234',
  type: FinancialAccountType.BankAccount,
  currencies: [
    { currency: Currency.Ils, taxCategory: { id: 'tc-ils', name: 'Bank ILS' } },
    { currency: Currency.Usd, taxCategory: { id: 'tc-usd', name: 'Bank USD' } },
  ],
};

describe('financial account card', () => {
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
      root.render(<MemoryRouter>{element}</MemoryRouter>);
    });
  }

  it('links each currency badge to its tax category page', () => {
    render(<FinancialAccountCard account={account} handleOpenModal={vi.fn()} />);
    const links = [...container.querySelectorAll('a')];
    expect(links.map(a => a.getAttribute('href'))).toEqual([
      '/tax-categories/tc-ils',
      '/tax-categories/tc-usd',
    ]);
    expect(links[0].textContent).toContain('Bank ILS');
    expect(links[0].getAttribute('target')).toBe('_blank');
  });

  it('renders no badge links for an account without currencies', () => {
    render(
      <FinancialAccountCard account={{ ...account, currencies: [] }} handleOpenModal={vi.fn()} />,
    );
    expect(container.querySelector('a')).toBeNull();
  });
});
