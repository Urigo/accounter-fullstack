import { describe, expect, it } from 'vitest';
import {
  duplicateReasons,
  findPossibleDuplicates,
  serialNumberKey,
  type DuplicateComparableDocument,
} from './possible-duplicates.helper.js';

const OWNER = 'owner';
const SUPPLIER = 'supplier';
const OTHER_SUPPLIER = 'other-supplier';
const CLIENT = 'client';

let nextId = 0;

/** An invoice the owner got from the supplier; every field can be replaced. */
function document(fields: Partial<DuplicateComparableDocument> = {}): DuplicateComparableDocument {
  nextId += 1;
  return {
    id: `document-${nextId}`,
    owner_id: OWNER,
    type: 'INVOICE',
    file_hash: null,
    creditor_id: SUPPLIER,
    debtor_id: OWNER,
    serial_number: '1042',
    total_amount: 1170,
    currency_code: 'ILS',
    date: '2026-03-01',
    ...fields,
  } as DuplicateComparableDocument;
}

/** The same invoice with no serial number, as a scan that OCR read only partly. */
function unnumbered(fields: Partial<DuplicateComparableDocument> = {}) {
  return document({ serial_number: null, ...fields });
}

describe('serialNumberKey', () => {
  it('keeps the letters and digits, upper-cased, without leading zeros', () => {
    expect(serialNumberKey('INV-0042')).toBe('INV0042');
    expect(serialNumberKey(' inv 0042 ')).toBe('INV0042');
    expect(serialNumberKey('0042')).toBe('42');
    expect(serialNumberKey('2026/0017')).toBe('20260017');
    expect(serialNumberKey('מס׳ 815')).toBe('815');
  });

  it('is null when nothing is left to compare', () => {
    expect(serialNumberKey(null)).toBeNull();
    expect(serialNumberKey(undefined)).toBeNull();
    expect(serialNumberKey('')).toBeNull();
    expect(serialNumberKey(' - ')).toBeNull();
    expect(serialNumberKey('000')).toBeNull();
  });
});

describe('duplicateReasons: the same file', () => {
  it('matches two documents stored from the same file, whatever else they hold', () => {
    const first = document({ type: 'UNPROCESSED', file_hash: '-1837264519', creditor_id: null });
    const second = document({
      type: 'RECEIPT',
      file_hash: '-1837264519',
      serial_number: '77',
      total_amount: 5,
    });
    expect(duplicateReasons(first, second)).toEqual(['SAME_FILE']);
  });

  it('does not match on a missing hash', () => {
    const first = document({ file_hash: null, serial_number: '1' });
    const second = document({ file_hash: null, serial_number: '2' });
    expect(duplicateReasons(first, second)).toEqual([]);
    expect(duplicateReasons(document({ file_hash: '' }), document({ file_hash: '' }))).toEqual([
      'SAME_SERIAL_NUMBER',
    ]);
  });

  it('lists the file before the serial number when both match', () => {
    expect(
      duplicateReasons(document({ file_hash: '90210' }), document({ file_hash: '90210' })),
    ).toEqual(['SAME_FILE', 'SAME_SERIAL_NUMBER']);
  });
});

describe('duplicateReasons: the same serial number', () => {
  it('matches the same issuer and serial number, even when the amount and date differ', () => {
    expect(
      duplicateReasons(document(), document({ total_amount: 1171, date: '2026-03-02' })),
    ).toEqual(['SAME_SERIAL_NUMBER']);
  });

  it('reads through punctuation, case and leading zeros', () => {
    expect(
      duplicateReasons(
        document({ serial_number: 'INV-0042' }),
        document({ serial_number: 'inv 0042' }),
      ),
    ).toEqual(['SAME_SERIAL_NUMBER']);
    expect(
      duplicateReasons(document({ serial_number: '0042' }), document({ serial_number: '42' })),
    ).toEqual(['SAME_SERIAL_NUMBER']);
  });

  it('does not match another issuer with the same serial number', () => {
    expect(duplicateReasons(document(), document({ creditor_id: OTHER_SUPPLIER }))).toEqual([]);
  });

  it('treats an invoice and an invoice-receipt as one kind', () => {
    expect(duplicateReasons(document(), document({ type: 'INVOICE_RECEIPT' }))).toEqual([
      'SAME_SERIAL_NUMBER',
    ]);
  });

  it('does not match two documents with different serial numbers, however alike the rest', () => {
    expect(duplicateReasons(document(), document({ serial_number: '1043' }))).toEqual([]);
  });
});

describe('duplicateReasons: the same amount and date', () => {
  it('matches when one of the two has no serial number', () => {
    expect(duplicateReasons(document(), unnumbered())).toEqual(['SAME_AMOUNT_AND_DATE']);
    expect(duplicateReasons(unnumbered(), document())).toEqual(['SAME_AMOUNT_AND_DATE']);
    expect(duplicateReasons(unnumbered(), unnumbered({ serial_number: ' ' }))).toEqual([
      'SAME_AMOUNT_AND_DATE',
    ]);
  });

  it('compares the total to the cent', () => {
    expect(
      duplicateReasons(unnumbered({ total_amount: 0.1 + 0.2 }), unnumbered({ total_amount: 0.3 })),
    ).toEqual(['SAME_AMOUNT_AND_DATE']);
    expect(
      duplicateReasons(unnumbered({ total_amount: 1170 }), unnumbered({ total_amount: 1170.01 })),
    ).toEqual([]);
  });

  it.each([
    ['another date', { date: '2026-03-02' }],
    ['another currency', { currency_code: 'USD' }],
    ['another issuer', { creditor_id: OTHER_SUPPLIER }],
    ['no date', { date: null }],
    ['no amount', { total_amount: null }],
    ['no currency', { currency_code: null }],
  ])('does not match %s', (_name, fields) => {
    expect(
      duplicateReasons(unnumbered(), unnumbered(fields as Partial<DuplicateComparableDocument>)),
    ).toEqual([]);
  });
});

describe('duplicateReasons: which documents are compared', () => {
  it('never matches a receipt with the invoice it pays', () => {
    const invoice = document();
    expect(duplicateReasons(invoice, document({ type: 'RECEIPT' }))).toEqual([]);
    expect(duplicateReasons(invoice, unnumbered({ type: 'RECEIPT' }))).toEqual([]);
    expect(
      duplicateReasons(document({ type: 'INVOICE_RECEIPT' }), document({ type: 'RECEIPT' })),
    ).toEqual([]);
  });

  it('matches two copies of one receipt', () => {
    expect(duplicateReasons(document({ type: 'RECEIPT' }), document({ type: 'RECEIPT' }))).toEqual([
      'SAME_SERIAL_NUMBER',
    ]);
  });

  it('never matches a credit invoice with the invoice it cancels', () => {
    // a credit invoice has the sides reversed: its issuer, the supplier, is the debtor
    const credit = { type: 'CREDIT_INVOICE', creditor_id: OWNER, debtor_id: SUPPLIER } as const;
    expect(duplicateReasons(document(), document(credit))).toEqual([]);
    expect(duplicateReasons(document(), unnumbered(credit))).toEqual([]);
  });

  it('matches two copies of one credit invoice by its issuer, the debtor', () => {
    const credit = { type: 'CREDIT_INVOICE', creditor_id: OWNER, debtor_id: SUPPLIER } as const;
    expect(duplicateReasons(document(credit), document(credit))).toEqual(['SAME_SERIAL_NUMBER']);
    expect(
      duplicateReasons(document(credit), document({ ...credit, debtor_id: OTHER_SUPPLIER })),
    ).toEqual([]);
  });

  it('never matches a proforma with the tax invoice that follows it', () => {
    expect(duplicateReasons(document({ type: 'PROFORMA' }), document())).toEqual([]);
    expect(
      duplicateReasons(document({ type: 'PROFORMA' }), document({ type: 'PROFORMA' })),
    ).toEqual(['SAME_SERIAL_NUMBER']);
  });

  it('compares unprocessed and other documents by their file alone', () => {
    expect(
      duplicateReasons(document({ type: 'UNPROCESSED' }), document({ type: 'UNPROCESSED' })),
    ).toEqual([]);
    expect(duplicateReasons(document({ type: 'OTHER' }), document({ type: 'OTHER' }))).toEqual([]);
    expect(duplicateReasons(document({ type: 'UNPROCESSED' }), document())).toEqual([]);
  });

  it('ignores a document whose issuer is unknown', () => {
    expect(
      duplicateReasons(document({ creditor_id: null }), document({ creditor_id: null })),
    ).toEqual([]);
    expect(duplicateReasons(document(), document({ creditor_id: null }))).toEqual([]);
  });

  it('accepts an unknown recipient, and refuses two different ones', () => {
    const issued = { creditor_id: OWNER, debtor_id: CLIENT };
    expect(duplicateReasons(document(issued), document({ ...issued, debtor_id: null }))).toEqual([
      'SAME_SERIAL_NUMBER',
    ]);
    expect(
      duplicateReasons(unnumbered(issued), unnumbered({ ...issued, debtor_id: 'another-client' })),
    ).toEqual([]);
  });
});

describe('findPossibleDuplicates', () => {
  it('returns the matching candidates with their reasons, in the given order', () => {
    const subject = document({ file_hash: '4711' });
    const sameFile = document({ type: 'UNPROCESSED', file_hash: '4711', creditor_id: null });
    const unrelated = document({ serial_number: '9000' });
    const sameSerial = document({ total_amount: 12 });

    expect(findPossibleDuplicates(subject, [sameFile, unrelated, sameSerial])).toEqual([
      { document: sameFile, reasons: ['SAME_FILE'] },
      { document: sameSerial, reasons: ['SAME_SERIAL_NUMBER'] },
    ]);
  });

  it('leaves out the document itself, another owner and a repeated candidate', () => {
    const subject = document({ file_hash: '4711' });
    const copy = document({ file_hash: '4711' });
    const foreign = document({ file_hash: '4711', owner_id: 'another-owner' });

    expect(findPossibleDuplicates(subject, [subject, copy, foreign, copy])).toEqual([
      { document: copy, reasons: ['SAME_FILE', 'SAME_SERIAL_NUMBER'] },
    ]);
  });

  it('is empty when there is nothing to compare with', () => {
    expect(findPossibleDuplicates(document(), [])).toEqual([]);
  });
});
