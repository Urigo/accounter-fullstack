import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Counterparty } from '../counterparty.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('charges table counterparty cell', () => {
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

  it('links a business counterparty to its business page', () => {
    render(
      <Counterparty
        counterparty={{ id: 'b-1', __typename: 'LtdFinancialEntity', name: 'Acme' }}
        type="CommonCharge"
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('links a tax-category counterparty to its tax category page', () => {
    render(
      <Counterparty
        counterparty={{ id: 'tc-1', __typename: 'TaxCategory', name: 'Rent' }}
        type="CommonCharge"
      />,
    );
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('shows the red indicator and no link when a required counterparty is missing', () => {
    render(<Counterparty counterparty={undefined} type="CommonCharge" isMissing />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('Missing');
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });

  it('lists the securities of a multi-security charge as business links', async () => {
    render(
      <Counterparty
        counterparty={undefined}
        counterparties={[
          { id: 's-1', __typename: 'LtdFinancialEntity', name: 'Security A' },
          { id: 's-2', __typename: 'LtdFinancialEntity', name: 'Security B' },
        ]}
        type="ForeignSecuritiesCharge"
      />,
    );
    const trigger = container.querySelector('button')!;
    expect(trigger.textContent).toContain('2 securities');
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    // The popover content is portalled to the body.
    const hrefs = [...document.body.querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs).toEqual(['/businesses/s-1', '/businesses/s-2']);
  });
});
