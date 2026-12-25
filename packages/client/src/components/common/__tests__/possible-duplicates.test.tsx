import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import {
  PossibleDuplicatesBadge,
  PossibleDuplicatesList,
  type PossibleDuplicate,
} from '../documents/possible-duplicates.js';
import { NewDocumentsList } from '../new-documents-list.js';

const sameSerial: PossibleDuplicate = {
  reasons: ['SAME_SERIAL_NUMBER'],
  document: {
    id: 'document-2',
    documentType: 'INVOICE',
    charge: { id: 'charge-2' },
    serialNumber: 'INV-0042',
    date: '2026-03-01',
    amount: { formatted: '₪1,170.00' },
  },
};

const sameFile: PossibleDuplicate = {
  reasons: ['SAME_FILE', 'SAME_AMOUNT_AND_DATE'],
  document: { id: 'document-3', documentType: 'UNPROCESSED', charge: null },
};

describe('PossibleDuplicatesList', () => {
  it('names each document, says why it matched and links to its charge', () => {
    const { container } = renderWithRouter(<PossibleDuplicatesList duplicates={[sameSerial]} />);
    const item = container.querySelector('li')!;

    expect(item.textContent).toContain('Tax Invoice');
    expect(item.textContent).toContain('INV-0042 · 01/03/26 · ₪1,170.00');
    expect(item.textContent).toContain('Same issuer and serial number');

    const link = item.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/charges/charge-2');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('lists every reason, and says so when the other document has no charge', () => {
    const { container } = renderWithRouter(<PossibleDuplicatesList duplicates={[sameFile]} />);
    const item = container.querySelector('li')!;

    expect(item.textContent).toContain('Unprocessed Document');
    expect(item.textContent).toContain('Same file, Same issuer, amount and date');
    expect(item.textContent).toContain('The other document is not on a charge');
    expect(item.querySelector('a')).toBeNull();
  });

  it('still shows a document whose type or reason this build does not know', () => {
    const { container } = renderWithRouter(
      <PossibleDuplicatesList
        duplicates={[{ reasons: ['A_NEW_REASON'], document: { id: 'd', documentType: 'A_NEW_TYPE' } }]}
      />,
    );
    expect(container.textContent).toContain('Document');
    expect(container.textContent).toContain('Looks like the same document');
  });
});

describe('PossibleDuplicatesBadge', () => {
  it('renders nothing for a document with no possible duplicates', () => {
    expect(renderWithRouter(<PossibleDuplicatesBadge duplicates={[]} />).container.innerHTML).toBe(
      '',
    );
    expect(
      renderWithRouter(<PossibleDuplicatesBadge duplicates={undefined} />).container.innerHTML,
    ).toBe('');
  });

  it('shows the warning, and opens the list of the other documents', () => {
    const { container } = renderWithRouter(
      <PossibleDuplicatesBadge duplicates={[sameSerial, sameFile]} />,
    );
    const badge = container.querySelector('button')!;
    expect(badge.textContent).toBe('Possible duplicate');
    expect(document.body.querySelector('[data-slot="popover-content"]')).toBeNull();

    act(() => badge.click());

    const popover = document.body.querySelector('[data-slot="popover-content"]')!;
    expect(popover.textContent).toContain('This document may be stored more than once');
    expect(popover.querySelectorAll('li')).toHaveLength(2);
    expect(popover.querySelector('a')!.getAttribute('href')).toBe('/charges/charge-2');
  });
});

describe('NewDocumentsList', () => {
  const charge = { id: 'charge-1', userDescription: 'Office rent', counterparty: { name: 'Acme' } };

  it('warns about an uploaded document that may already be stored', () => {
    const { container } = renderWithRouter(
      <NewDocumentsList
        data={[
          { id: 'document-1', charge, possibleDuplicates: [sameSerial] },
          { id: 'document-4', charge, possibleDuplicates: [] },
        ]}
      />,
    );

    const warnings = container.querySelectorAll('[role="alert"]');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].textContent).toContain(
      'Possible duplicate: this document may already be stored',
    );
    expect(warnings[0].querySelector('a')!.getAttribute('href')).toBe('/charges/charge-2');
    // the uploaded documents' own links are still there
    expect(container.querySelectorAll('a[href="/charges/charge-1"]')).toHaveLength(2);
  });

  it('shows no warning when the upload selected no duplicates', () => {
    const { container } = renderWithRouter(
      <NewDocumentsList data={[{ id: 'document-1', charge }]} />,
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toBe('Acme - Office rent');
  });
});
