import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinancialEntityLink } from '../financial-entity-link.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('FinancialEntityLink', () => {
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

  function render(element: ReactElement): HTMLAnchorElement {
    act(() => {
      root.render(<MemoryRouter>{element}</MemoryRouter>);
    });
    return container.querySelector('a')!;
  }

  it.each([
    ['LtdFinancialEntity', '/businesses/entity-1'],
    ['PersonalFinancialEntity', '/businesses/entity-1'],
    ['TaxCategory', '/tax-categories/entity-1'],
    [undefined, '/businesses/entity-1'],
  ] as const)('links a %s to %s', (__typename, href) => {
    const link = render(<FinancialEntityLink entity={{ id: 'entity-1', __typename, name: 'X' }} />);
    expect(link.getAttribute('href')).toBe(href);
  });

  it('opens in a new tab by default, and shows the name', () => {
    const link = render(
      <FinancialEntityLink entity={{ id: 'e', __typename: 'TaxCategory', name: 'Rent' }} />,
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(link.textContent).toBe('Rent');
  });

  it('drops the target with newTab={false}', () => {
    const link = render(
      <FinancialEntityLink
        entity={{ id: 'e', __typename: 'TaxCategory', name: 'Rent' }}
        newTab={false}
      />,
    );
    expect(link.hasAttribute('target')).toBe(false);
    expect(link.hasAttribute('rel')).toBe(false);
  });

  it('lets children override the name, and merges className', () => {
    const link = render(
      <FinancialEntityLink
        entity={{ id: 'e', __typename: 'LtdFinancialEntity', name: 'Acme' }}
        className="line-through"
      >
        Custom label
      </FinancialEntityLink>,
    );
    expect(link.textContent).toBe('Custom label');
    expect(link.classList.contains('line-through')).toBe(true);
    expect(link.classList.contains('font-semibold')).toBe(true);
  });

  it('renders no text when the entity has no name and no children', () => {
    const link = render(<FinancialEntityLink entity={{ id: 'e', __typename: undefined }} />);
    expect(link.textContent).toBe('');
  });

  it('does not let a click reach a parent onClick', () => {
    const onParentClick = vi.fn();
    act(() => {
      root.render(
        <MemoryRouter>
          <div onClick={onParentClick}>
            <FinancialEntityLink
              entity={{ id: 'e', __typename: 'LtdFinancialEntity', name: 'Acme' }}
              newTab={false}
            />
          </div>
        </MemoryRouter>,
      );
    });
    act(() => {
      container.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onParentClick).not.toHaveBeenCalled();
  });
});
