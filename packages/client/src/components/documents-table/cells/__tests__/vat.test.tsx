import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '@/providers/user-context.js';
import type { DocumentsTableRowType } from '../../columns.js';
import { hasForeignCounterparty, Vat } from '../vat.js';

const updateDocument = vi.fn((_: unknown) => Promise.resolve());

vi.mock('@/hooks/use-update-document.js', () => ({
  useUpdateDocument: () => ({ fetching: false, updateDocument }),
}));

const OWNER_ID = 'owner-1';
const LOCALITY = 'ISR';

function makeDocument(fields: Record<string, unknown>): DocumentsTableRowType {
  return {
    __typename: 'Receipt',
    id: 'doc-1',
    documentType: 'RECEIPT',
    amount: { raw: 25, formatted: '₪25.00', currency: 'ILS' },
    vat: null,
    creditor: null,
    debtor: null,
    missingInfoSuggestions: null,
    onUpdate: vi.fn(),
    editDocument: vi.fn(),
    ...fields,
  } as unknown as DocumentsTableRowType;
}

const owner = {
  __typename: 'LtdFinancialEntity',
  id: OWNER_ID,
  name: 'Me Ltd',
  country: { code: LOCALITY },
};
const foreignBusiness = {
  __typename: 'LtdFinancialEntity',
  id: 'b-foreign',
  name: 'OpenAI',
  country: { code: 'USA' },
};
const localBusiness = {
  __typename: 'LtdFinancialEntity',
  id: 'b-local',
  name: 'Local Ltd',
  country: { code: LOCALITY },
};
const taxCategory = { __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' };

const own = new Set([OWNER_ID]);

describe('hasForeignCounterparty', () => {
  it('is true for a stored foreign creditor against the owner', () => {
    expect(
      hasForeignCounterparty(
        makeDocument({ creditor: foreignBusiness, debtor: owner }),
        own,
        LOCALITY,
      ),
    ).toBe(true);
  });

  it('is true for a stored foreign debtor when the owner is not set', () => {
    expect(hasForeignCounterparty(makeDocument({ debtor: foreignBusiness }), own, LOCALITY)).toBe(
      true,
    );
  });

  it('is false for a local counterparty', () => {
    expect(
      hasForeignCounterparty(
        makeDocument({ creditor: localBusiness, debtor: owner }),
        own,
        LOCALITY,
      ),
    ).toBe(false);
  });

  it('is false for a counterparty with no country (a tax category)', () => {
    expect(
      hasForeignCounterparty(makeDocument({ creditor: taxCategory, debtor: owner }), own, LOCALITY),
    ).toBe(false);
  });

  it('is false with no counterparty set, even if one is suggested', () => {
    expect(
      hasForeignCounterparty(
        makeDocument({
          debtor: owner,
          missingInfoSuggestions: { isIncome: false, counterparty: foreignBusiness, owner },
        }),
        own,
        LOCALITY,
      ),
    ).toBe(false);
  });

  it('is false when neither side is the owner, as it cannot tell which is the counterparty', () => {
    expect(
      hasForeignCounterparty(
        makeDocument({ creditor: foreignBusiness, debtor: localBusiness }),
        own,
        LOCALITY,
      ),
    ).toBe(false);
  });

  it('is false without a known locality', () => {
    expect(
      hasForeignCounterparty(
        makeDocument({ creditor: foreignBusiness, debtor: owner }),
        own,
        undefined,
      ),
    ).toBe(false);
  });
});

function render(document: DocumentsTableRowType): HTMLDivElement {
  const userContext = {
    context: {
      adminBusinessId: OWNER_ID,
      activeReadScope: [OWNER_ID],
      memberships: [],
      locality: LOCALITY,
      defaultLocalCurrency: 'ILS',
    },
  } as unknown as UserInfo;
  const container = window.document.createElement('div');
  window.document.body.append(container);
  act(() => {
    createRoot(container).render(
      <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
        <Vat document={document} />
      </UserContext.Provider>,
    );
  });
  return container;
}

describe('documents table VAT cell', () => {
  it('offers a zero VAT for a foreign counterparty and saves it in the document currency', () => {
    updateDocument.mockClear();
    const container = render(makeDocument({ creditor: foreignBusiness, debtor: owner }));
    expect(container.textContent).toBe('0');
    const button = container.querySelector('button')!;
    act(() => button.click());
    expect(updateDocument).toHaveBeenCalledWith({
      documentId: 'doc-1',
      fields: { vat: { raw: 0, currency: 'ILS' } },
    });
  });

  it('offers nothing when the VAT is already set', () => {
    const container = render(
      makeDocument({
        creditor: foreignBusiness,
        debtor: owner,
        vat: { raw: 0, formatted: '₪0.00', currency: 'ILS' },
      }),
    );
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toBe('₪0.00');
  });

  it('offers nothing for a local counterparty', () => {
    const container = render(makeDocument({ creditor: localBusiness, debtor: owner }));
    expect(container.querySelector('button')).toBeNull();
  });

  it('offers the calculated VAT of a local business invoice and saves it', () => {
    updateDocument.mockClear();
    const container = render(
      makeDocument({
        __typename: 'Invoice',
        documentType: 'INVOICE',
        creditor: localBusiness,
        debtor: owner,
        amount: { raw: 118, formatted: '₪118.00', currency: 'ILS' },
        missingInfoSuggestions: { vat: { raw: 18, formatted: '₪18.00', currency: 'ILS' } },
      }),
    );
    expect(container.textContent).toBe('₪18.00');
    const button = container.querySelector('button')!;
    act(() => button.click());
    expect(updateDocument).toHaveBeenCalledWith({
      documentId: 'doc-1',
      fields: { vat: { raw: 18, currency: 'ILS' } },
    });
  });

  it('ignores a calculated VAT when the VAT is already set', () => {
    const container = render(
      makeDocument({
        creditor: localBusiness,
        debtor: owner,
        vat: { raw: 17, formatted: '₪17.00', currency: 'ILS' },
        missingInfoSuggestions: { vat: { raw: 18, formatted: '₪18.00', currency: 'ILS' } },
      }),
    );
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toBe('₪17.00');
  });
});
