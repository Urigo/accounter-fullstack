import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { BusinessNameCell } from '../business-name-cell.js';
import { CounterAccountCell } from '../counter-account-cell.js';

describe('business ledger link cells', () => {
  describe('BusinessNameCell', () => {
    it('links a business to its business page', () => {
      const { container } = renderWithRouter(
        <BusinessNameCell business={{ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' }} />,
      );
      const link = container.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/businesses/b-1');
      expect(link.textContent).toBe('Acme');
      expect(link.getAttribute('target')).toBe('_blank');
    });

    it('links a tax category to its tax category page', () => {
      const { container } = renderWithRouter(<BusinessNameCell business={{ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' }} />);
      expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
    });
  });

  describe('CounterAccountCell', () => {
    it('links a business to its business page', () => {
      const { container } = renderWithRouter(
        <CounterAccountCell
          counterAccount={{ __typename: 'LtdFinancialEntity', id: 'b-2', name: 'Globex' }}
        />,
      );
      const link = container.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/businesses/b-2');
      expect(link.textContent).toBe('Globex');
    });

    it('links a tax category to its tax category page', () => {
      const { container } = renderWithRouter(
        <CounterAccountCell counterAccount={{ __typename: 'TaxCategory', id: 'tc-2', name: 'VAT' }} />,
      );
      expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-2');
    });

    it('renders a dash and no link when there is no counter account', () => {
      const { container } = renderWithRouter(<CounterAccountCell counterAccount={null} />);
      expect(container.querySelector('a')).toBeNull();
      expect(container.textContent).toBe('—');
    });
  });
});
