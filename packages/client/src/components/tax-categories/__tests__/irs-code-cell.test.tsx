import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AllTaxCategoriesForScreenQuery } from '../../../gql/graphql.js';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { IrsCode } from '../cells/irs-code.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = AllTaxCategoriesForScreenQuery['taxCategories'][number];

function row(irsCode: number | null, defaultIrsCode: number | null, withSortCode = true): Row {
  return {
    id: 'tax-category-1',
    name: 'Office supplies',
    sortCode: withSortCode ? { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode } : null,
    irsCode,
    taxExcluded: false,
    revalueAtYearEnd: false,
    businesses: [],
  };
}

describe('Tax categories IRS code cell', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (data: Row): void => act(() => root.render(<IrsCode data={data} />));

  it("shows the sort code's default for a category without an IRS code of its own", () => {
    render(row(null, 2400));

    expect(container.textContent).toBe(formatIrsCode(2400));
    expect(container.querySelector('[data-irs-code-source="derived"]')).not.toBeNull();
  });

  it("marks an IRS code equal to the sort code's default as redundant", () => {
    render(row(2400, 2400));

    expect(container.querySelector('[data-irs-code-source="redundant"]')).not.toBeNull();
  });

  it('shows an overriding IRS code as is', () => {
    render(row(2300, 2400));

    expect(container.textContent).toBe(formatIrsCode(2300));
  });

  it('shows N/A when there is neither', () => {
    render(row(null, null));
    expect(container.textContent).toBe('N/A');

    render(row(null, null, false));
    expect(container.textContent).toBe('N/A');
  });
});
