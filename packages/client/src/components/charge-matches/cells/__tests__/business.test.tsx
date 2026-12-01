import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Business } from '../business.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('charge matches business cell', () => {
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

  it('links a business to its business page', () => {
    render(<Business business={{ __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' }} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/businesses/b-1');
    expect(link.textContent).toBe('Acme');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('links a tax category to its tax category page', () => {
    render(<Business business={{ __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' }} />);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('renders an empty cell when there is no id', () => {
    render(<Business business={{ __typename: undefined, id: undefined, name: undefined }} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
