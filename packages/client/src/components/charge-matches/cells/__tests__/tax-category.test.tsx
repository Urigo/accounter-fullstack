import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TaxCategory } from '../tax-category.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('charge matches tax category cell', () => {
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

  it('links a tax category with an id to its page', () => {
    render(<TaxCategory taxCategory={{ id: 'tc-1', name: 'Rent' }} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('renders plain text when there is no id', () => {
    render(<TaxCategory taxCategory={{ name: 'Rent' }} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('Rent');
  });

  it('renders an empty cell when there is no tax category', () => {
    render(<TaxCategory taxCategory={{}} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
