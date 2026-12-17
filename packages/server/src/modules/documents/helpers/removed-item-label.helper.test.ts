import { describe, expect, it } from 'vitest';
import { documentRemovedItemLabel } from './removed-item-label.helper.js';

describe('documentRemovedItemLabel', () => {
  it('names the type, serial number and date', () => {
    expect(
      documentRemovedItemLabel({ type: 'INVOICE', serial_number: '1042', date: '2026-03-01' }),
    ).toBe('Invoice 1042, 2026-03-01');
    expect(
      documentRemovedItemLabel({
        type: 'INVOICE_RECEIPT',
        serial_number: 'A-7',
        date: '2026-01-31',
      }),
    ).toBe('Invoice-receipt A-7, 2026-01-31');
    expect(
      documentRemovedItemLabel({ type: 'CREDIT_INVOICE', serial_number: '9', date: '2026-02-02' }),
    ).toBe('Credit invoice 9, 2026-02-02');
  });

  it('leaves out what the document lacks', () => {
    expect(
      documentRemovedItemLabel({ type: 'RECEIPT', serial_number: null, date: '2026-03-01' }),
    ).toBe('Receipt, 2026-03-01');
    expect(documentRemovedItemLabel({ type: 'PROFORMA', serial_number: '  ', date: null })).toBe(
      'Proforma',
    );
    expect(documentRemovedItemLabel({ type: 'UNPROCESSED', serial_number: null, date: null })).toBe(
      'Unprocessed document',
    );
  });

  it('calls an untyped or OTHER document a document', () => {
    expect(documentRemovedItemLabel({ type: 'OTHER', serial_number: '5', date: null })).toBe(
      'Document 5',
    );
    expect(documentRemovedItemLabel({ type: null, serial_number: null, date: null })).toBe(
      'Document',
    );
  });
});
