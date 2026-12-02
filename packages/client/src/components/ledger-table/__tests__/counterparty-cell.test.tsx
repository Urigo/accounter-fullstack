import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CounterpartyCell } from '../counterparty-cell.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ledger counterparty cell', () => {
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

  function render(element: ReactElement): HTMLAnchorElement[] {
    act(() => {
      root.render(<MemoryRouter>{element}</MemoryRouter>);
    });
    return [...container.querySelectorAll('a')];
  }

  it('links a business account to its business page', () => {
    const [link] = render(
      <CounterpartyCell account={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }} />,
    );
    expect(link.getAttribute('href')).toBe('/businesses/b-1');
    expect(link.textContent).toBe('Acme');
  });

  it('links a tax-category account to its tax category page', () => {
    const [link] = render(
      <CounterpartyCell account={{ id: 'tc-1', __typename: 'TaxCategory', name: 'Rent' }} />,
    );
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('renders both links with a diff account, and strikes through the first', () => {
    const links = render(
      <CounterpartyCell
        account={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Old' }}
        diffAccount={{ id: 'tc-2', __typename: 'TaxCategory', name: 'New' }}
      />,
    );
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('/businesses/b-1');
    expect(links[0].classList.contains('line-through')).toBe(true);
    expect(links[1].getAttribute('href')).toBe('/tax-categories/tc-2');
    expect(links[1].classList.contains('line-through')).toBe(false);
  });

  it('renders only the account when the diff account is the same entity', () => {
    const links = render(
      <CounterpartyCell
        account={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
        diffAccount={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
      />,
    );
    expect(links).toHaveLength(1);
    expect(links[0].classList.contains('line-through')).toBe(false);
  });
});
