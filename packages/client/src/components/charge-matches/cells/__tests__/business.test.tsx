import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { Business } from '../business.js';

describe('charge matches business cell', () => {
  it('links a business to its business page', () => {
    const { container } = renderWithRouter(<Business business={{ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' }} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/businesses/b-1');
    expect(link.textContent).toBe('Acme');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('links a tax category to its tax category page', () => {
    const { container } = renderWithRouter(<Business business={{ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' }} />);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('renders an empty cell when there is no business', () => {
    const { container } = renderWithRouter(<Business business={undefined} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
