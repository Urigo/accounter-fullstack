import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { TaxCategory } from '../tax-category.js';

describe('charges table tax category cell', () => {
  it('links a tax category to its page', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={{ id: 'tc-1', name: 'Rent' }} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('shows N/A and no link when there is no tax category', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={undefined} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('N/A');
  });

  it('shows the red indicator when the tax category is missing', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={undefined} isMissing />);
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });

  it('hides the red indicator when the tax category is not flagged', () => {
    const { container } = renderWithRouter(<TaxCategory taxCategory={{ id: 'tc-1', name: 'Rent' }} />);
    expect(container.querySelector('.bg-red-500')).toBeNull();
  });
});
