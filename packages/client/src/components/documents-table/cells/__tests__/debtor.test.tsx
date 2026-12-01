import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentsTableRowType } from '../../columns.js';
import { Debtor } from '../debtor.js';

vi.mock('@/hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    fetching: false,
    refresh: vi.fn(),
    businesses: [],
    selectableBusinesses: [],
  }),
}));

vi.mock('../../../../hooks/use-update-document.js', () => ({
  useUpdateDocument: () => ({ fetching: false, updateDocument: vi.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Entity = { __typename: string; id: string; name: string };

function makeDocument(fields: Record<string, unknown>): DocumentsTableRowType {
  return {
    __typename: 'Invoice',
    id: 'doc-1',
    documentType: 'INVOICE',
    creditor: null,
    debtor: null,
    missingInfoSuggestions: null,
    onUpdate: vi.fn(),
    editDocument: vi.fn(),
    ...fields,
  } as unknown as DocumentsTableRowType;
}

const businessEntity: Entity = { __typename: 'LtdFinancialEntity', id: 'b-1', name: 'Acme' };
const taxCategoryEntity: Entity = { __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' };

describe('documents table debtor cell', () => {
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

  it('links a stored business debtor to its business page', () => {
    render(<Debtor document={makeDocument({ debtor: businessEntity })} />);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('links a stored tax-category debtor to its tax category page', () => {
    render(<Debtor document={makeDocument({ debtor: taxCategoryEntity })} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('links a suggested counterparty (an income) according to its own type', () => {
    render(
      <Debtor
        document={makeDocument({
          missingInfoSuggestions: {
            isIncome: true,
            counterparty: taxCategoryEntity,
            owner: businessEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('links a suggested owner (an expense) according to its own type', () => {
    render(
      <Debtor
        document={makeDocument({
          missingInfoSuggestions: {
            isIncome: false,
            counterparty: businessEntity,
            owner: taxCategoryEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('shows no link for an unprocessed document, even with a stored debtor and a suggestion', () => {
    render(
      <Debtor
        document={makeDocument({
          __typename: 'Unprocessed',
          documentType: 'UNPROCESSED',
          debtor: businessEntity,
          missingInfoSuggestions: {
            isIncome: false,
            counterparty: taxCategoryEntity,
            owner: taxCategoryEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')).toBeNull();
  });
});
