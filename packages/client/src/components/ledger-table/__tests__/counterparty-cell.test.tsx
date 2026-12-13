import { type ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { CounterpartyCell } from '../counterparty-cell.js';

describe('ledger counterparty cell', () => {
  function render(element: ReactElement): HTMLAnchorElement[] {
    return [...renderWithRouter(element).container.querySelectorAll('a')];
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
        hasDiff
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
        hasDiff
        diffAccount={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
      />,
    );
    expect(links).toHaveLength(1);
    expect(links[0].classList.contains('line-through')).toBe(false);
  });

  it('strikes through the account and marks it removed when the diff drops it', () => {
    const { container } = renderWithRouter(
      <CounterpartyCell
        account={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
        hasDiff
        diffAccount={null}
      />,
    );
    const links = [...container.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].classList.contains('line-through')).toBe(true);
    expect(container.textContent).toContain('Removed');
  });

  it('marks nothing when the row has no diff', () => {
    const { container } = renderWithRouter(
      <CounterpartyCell account={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }} />,
    );
    const links = [...container.querySelectorAll('a')];
    expect(links[0].classList.contains('line-through')).toBe(false);
    expect(container.textContent).not.toContain('Removed');
  });

  it('marks nothing when the diff has no account either', () => {
    const { container } = renderWithRouter(<CounterpartyCell hasDiff diffAccount={null} />);
    expect(container.textContent).toBe('');
  });
});
