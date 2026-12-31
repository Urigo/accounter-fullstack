import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import type { DocumentsTableRowType } from '../../columns.js';
import { Creditor } from '../creditor.js';

vi.mock('@/hooks/use-get-businesses.js', () => ({
  useGetBusinesses: () => ({
    fetching: false,
    refresh: vi.fn(),
    businesses: [],
    selectableBusinesses: [],
  }),
}));

vi.mock('@/hooks/use-update-document.js', () => ({
  useUpdateDocument: () => ({ fetching: false, updateDocument: vi.fn() }),
}));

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

describe('documents table creditor cell', () => {
  it('links a stored business creditor to its business page', () => {
    const { container } = renderWithRouter(<Creditor document={makeDocument({ creditor: businessEntity })} />);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/businesses/b-1');
  });

  it('links a stored tax-category creditor to its tax category page', () => {
    const { container } = renderWithRouter(<Creditor document={makeDocument({ creditor: taxCategoryEntity })} />);
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/tax-categories/tc-1');
    expect(link.textContent).toBe('Rent');
  });

  it('links a suggested counterparty (an expense) according to its own type', () => {
    const { container } = renderWithRouter(
      <Creditor
        document={makeDocument({
          missingInfoSuggestions: {
            isIncome: false,
            counterparty: taxCategoryEntity,
            owner: businessEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('links a suggested owner (an income) according to its own type', () => {
    const { container } = renderWithRouter(
      <Creditor
        document={makeDocument({
          missingInfoSuggestions: {
            isIncome: true,
            counterparty: businessEntity,
            owner: taxCategoryEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tax-categories/tc-1');
  });

  it('shows no link for an unprocessed document, even with a stored creditor and a suggestion', () => {
    const { container } = renderWithRouter(
      <Creditor
        document={makeDocument({
          __typename: 'Unprocessed',
          documentType: 'UNPROCESSED',
          creditor: businessEntity,
          missingInfoSuggestions: {
            isIncome: true,
            counterparty: taxCategoryEntity,
            owner: taxCategoryEntity,
          },
        })}
      />,
    );
    expect(container.querySelector('a')).toBeNull();
  });
});
