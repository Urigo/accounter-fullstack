import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BusinessNameCell } from '../business-name-cell.js';
import { CounterAccountCell } from '../counter-account-cell.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('business ledger link cells', () => {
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

  describe('BusinessNameCell', () => {
    it('links a business to its business page', () => {
      render(
        <BusinessNameCell business={{ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' }} />,
      );
      const link = container.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/businesses/b-1');
      expect(link.textContent).toBe('Acme');
      expect(link.getAttribute('target')).toBe('_blank');
    });

    it('links a tax category to its tax category page', () => {
      render(<BusinessNameCell business={{ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' }} />);
      expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
    });
  });

  describe('CounterAccountCell', () => {
    it('links a business to its business page', () => {
      render(
        <CounterAccountCell
          counterAccount={{ __typename: 'LtdFinancialEntity', id: 'b-2', name: 'Globex' }}
        />,
      );
      const link = container.querySelector('a')!;
      expect(link.getAttribute('href')).toBe('/businesses/b-2');
      expect(link.textContent).toBe('Globex');
    });

    it('links a tax category to its tax category page', () => {
      render(
        <CounterAccountCell counterAccount={{ __typename: 'TaxCategory', id: 'tc-2', name: 'VAT' }} />,
      );
      expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-2');
    });

    it('renders a dash and no link when there is no counter account', () => {
      render(<CounterAccountCell counterAccount={null} />);
      expect(container.querySelector('a')).toBeNull();
      expect(container.textContent).toBe('—');
    });
  });
});
