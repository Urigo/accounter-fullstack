import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { TaxCategory } from '../tax-category.js';

describe('charge matches tax category cell', () => {
  it('links a tax category with an id to its page', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={{ id: 'tc-1', name: 'Rent' }} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('renders plain text when there is no id', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={{ name: 'Rent' }} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('Rent');
  });

  it('renders an empty cell when there is no tax category', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={{}} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
