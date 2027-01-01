import { describe, expect, it } from 'vitest';
import { DocumentType } from '../../../shared/enums.js';
import {
  asInvoiceReceipt,
  EMAIL_BODY_FILENAME,
  findLoneReceipt,
  isSuppliersOnlyDocument,
  markExtraCopies,
  type EmailDocument,
  type LoneReceipt,
  type SupplierDocument,
} from '../helpers/email-documents.helper.js';

const OWNER = 'owner';
const SUPPLIER = 'supplier';

type Spec = Partial<EmailDocument['params']> & {
  filename?: string | null;
  invoiceNumber?: string | null;
};

/** An invoice of the supplier for 130 USD, attached to the email, unless it says so. */
function emailDocument({ filename, invoiceNumber, ...params }: Spec = {}): EmailDocument {
  return {
    filename: filename === undefined ? 'invoice.pdf' : filename,
    invoiceNumber: invoiceNumber ?? null,
    params: {
      documentType: DocumentType.Invoice,
      serialNumber: 'INV-1001',
      amount: 130,
      currencyCode: 'USD',
      date: '2026-06-30',
      creditorId: SUPPLIER,
      debtorId: OWNER,
      description: null,
      remarks: 'email-ingestion: msg-1',
      ...params,
    } as EmailDocument['params'],
  };
}

const body = (spec: Spec = {}) => emailDocument({ filename: EMAIL_BODY_FILENAME, ...spec });
const typesOf = (documents: EmailDocument[]) => documents.map(d => d.params.documentType);

const { Invoice, InvoiceReceipt, Receipt, CreditInvoice, Proforma, Other, Unprocessed } =
  DocumentType;

describe('markExtraCopies', () => {
  it('keeps the attachment and marks the rendered body, whichever comes first', () => {
    expect(typesOf(markExtraCopies([emailDocument(), body()]))).toEqual([Invoice, Other]);
    expect(typesOf(markExtraCopies([body(), emailDocument()]))).toEqual([Other, Invoice]);
  });

  it('keeps the body when it is the only document', () => {
    expect(typesOf(markExtraCopies([body()]))).toEqual([Invoice]);
  });

  it('keeps the first of two attachments, and of two rendered files', () => {
    expect(
      typesOf(markExtraCopies([emailDocument(), emailDocument({ filename: 'copy.pdf' })])),
    ).toEqual([Invoice, Other]);
    const receipt = { documentType: Receipt };
    expect(typesOf(markExtraCopies([body(receipt), body(receipt)]))).toEqual([Receipt, Other]);
  });

  it('keeps one of three copies', () => {
    expect(
      typesOf(markExtraCopies([body(), emailDocument(), emailDocument({ filename: null })])),
    ).toEqual([Other, Invoice, Other]);
  });

  it('takes an invoice and an invoice-receipt for the same paper', () => {
    expect(
      typesOf(markExtraCopies([body({ documentType: InvoiceReceipt }), emailDocument()])),
    ).toEqual([Other, Invoice]);
  });

  it('compares numbers as the duplicate check does, and amounts to the cent', () => {
    const copy = body({ serialNumber: 'inv 1001', amount: 130.000_01 });
    expect(typesOf(markExtraCopies([emailDocument(), copy]))).toEqual([Invoice, Other]);
  });

  it.each([Receipt, CreditInvoice, Proforma])('marks a copy of a %s too', documentType => {
    expect(
      typesOf(markExtraCopies([emailDocument({ documentType }), body({ documentType })])),
    ).toEqual([documentType, Other]);
  });

  it('marks the copies of two invoices, each against its own', () => {
    const second = { serialNumber: 'INV-1002', amount: 75 };
    expect(
      typesOf(
        markExtraCopies([emailDocument(), emailDocument(second), body(), body(second)]),
      ),
    ).toEqual([Invoice, Invoice, Other, Other]);
  });

  it('keeps an invoice, its receipt, and marks the copy of the invoice only', () => {
    expect(
      typesOf(
        markExtraCopies([
          emailDocument(),
          emailDocument({ filename: 'invoice-2.pdf' }),
          emailDocument({ documentType: Receipt, serialNumber: '2000-0001' }),
        ]),
      ),
    ).toEqual([Invoice, Other, Receipt]);
  });

  it.each<[string, Spec]>([
    ['a receipt with the number of the invoice', { documentType: Receipt }],
    ['a credit invoice', { documentType: CreditInvoice }],
    ['a proforma', { documentType: Proforma }],
    ['another number', { serialNumber: 'INV-1002' }],
    ['no number', { serialNumber: null }],
    ['a number without letters or digits', { serialNumber: ' - ' }],
    ['another amount', { amount: 130.01 }],
    ['no amount', { amount: null }],
    ['another currency', { currencyCode: 'EUR' }],
    ['no currency', { currencyCode: null }],
    ['another supplier', { creditorId: 'another-supplier' }],
    ['another recipient', { debtorId: 'another-owner' }],
    ['a document that was not read', { documentType: Unprocessed }],
  ])('keeps both when the second has %s', (_what, spec) => {
    const documents = [emailDocument(), emailDocument(spec)];
    expect(markExtraCopies(documents)).toEqual(documents);
  });

  it.each([Unprocessed, Other])('does not compare two %s documents', documentType => {
    const documents = [emailDocument({ documentType }), body({ documentType })];
    expect(markExtraCopies(documents)).toEqual(documents);
  });

  it('does not take two documents without a number for copies', () => {
    const documents = [emailDocument({ serialNumber: null }), body({ serialNumber: null })];
    expect(markExtraCopies(documents)).toEqual(documents);
  });

  it('takes a copy without a recognised supplier', () => {
    expect(typesOf(markExtraCopies([emailDocument(), body({ creditorId: null })]))).toEqual([
      Invoice,
      Other,
    ]);
  });

  it('keeps what was read from the copy, and says why it is OTHER', () => {
    const copy = body();
    const [, marked] = markExtraCopies([emailDocument(), copy]);
    expect(marked!.params).toEqual({
      ...copy.params,
      documentType: Other,
      remarks: 'email-ingestion: msg-1; another copy of INV-1001 from the same email',
    });
  });

  it('leaves the documents it is given as they are', () => {
    const copy = body();
    markExtraCopies([emailDocument(), copy]);
    expect(copy).toEqual(body());
  });
});

const receipt = (spec: Spec = {}) =>
  emailDocument({
    documentType: Receipt,
    serialNumber: '70001234',
    invoiceNumber: 'ABCD-0054',
    filename: 'receipt.pdf',
    ...spec,
  });

describe('findLoneReceipt', () => {
  it('finds the only document of an email, when it is a receipt that names its invoice', () => {
    const document = receipt({ invoiceNumber: ' ABCD-0054 ' });
    expect(findLoneReceipt([document], OWNER)).toEqual({
      document,
      supplierId: SUPPLIER,
      invoiceNumber: 'ABCD-0054',
      date: '2026-06-30',
    });
  });

  it('looks past files that are no accounting document, a copy of the receipt included', () => {
    const documents = markExtraCopies([
      body({ documentType: Receipt, serialNumber: '70001234', invoiceNumber: 'ABCD-0054' }),
      receipt(),
      emailDocument({ documentType: Other, filename: 'terms.pdf' }),
    ]);
    expect(findLoneReceipt(documents, OWNER)?.document.filename).toBe('receipt.pdf');
  });

  it.each([Invoice, InvoiceReceipt, CreditInvoice, Proforma, Receipt, Unprocessed])(
    'finds nothing next to a %s',
    documentType => {
      const other = emailDocument({ documentType });
      expect(findLoneReceipt([receipt(), other], OWNER)).toBeNull();
      expect(findLoneReceipt([other, receipt()], OWNER)).toBeNull();
    },
  );

  it.each([Invoice, InvoiceReceipt, CreditInvoice, Proforma, Other, Unprocessed])(
    'finds nothing in an email with only a %s',
    documentType => {
      expect(findLoneReceipt([receipt({ documentType })], OWNER)).toBeNull();
    },
  );

  it.each<[string, Spec]>([
    ['no invoice number', { invoiceNumber: null }],
    ['a blank invoice number', { invoiceNumber: ' - ' }],
    ['no supplier', { creditorId: null }],
    ['no date', { date: null }],
    ['the business itself as the issuer', { creditorId: OWNER, debtorId: 'client' }],
  ])('finds nothing when the receipt has %s', (_what, spec) => {
    expect(findLoneReceipt([receipt(spec)], OWNER)).toBeNull();
  });

  it('finds nothing in an email without documents', () => {
    expect(findLoneReceipt([], OWNER)).toBeNull();
  });
});

function loneReceipt(spec: Spec = {}): LoneReceipt {
  const found = findLoneReceipt([receipt(spec)], OWNER);
  if (!found) throw new Error('not a lone receipt');
  return found;
}

/** An invoice-receipt of an earlier month, on its own charge, unless it says so. */
const earlier = (spec: Partial<SupplierDocument> = {}): SupplierDocument => ({
  type: 'INVOICE_RECEIPT',
  serial_number: 'ABCD-0053',
  date: '2026-05-31',
  total_amount: 130,
  currency_code: 'USD',
  charge_id: 'charge-may',
  ...spec,
});

describe('isSuppliersOnlyDocument', () => {
  it('holds when the supplier sent invoice-receipts', () => {
    expect(isSuppliersOnlyDocument(loneReceipt(), [earlier()])).toBe(true);
  });

  it('holds when the supplier sent receipts that no invoice followed', () => {
    expect(isSuppliersOnlyDocument(loneReceipt(), [earlier({ type: 'RECEIPT' })])).toBe(true);
  });

  it('holds when one of the earlier documents was read as an invoice', () => {
    const misread = earlier({ type: 'INVOICE', serial_number: '70001111' });
    const before = earlier({ date: '2026-04-30', charge_id: 'charge-april' });
    expect(isSuppliersOnlyDocument(loneReceipt(), [misread, before])).toBe(true);
  });

  it('does not hold for a supplier without earlier documents', () => {
    expect(isSuppliersOnlyDocument(loneReceipt(), [])).toBe(false);
  });

  it('does not hold for a supplier that sent invoices only', () => {
    expect(isSuppliersOnlyDocument(loneReceipt(), [earlier({ type: 'INVOICE' })])).toBe(false);
  });

  it('does not hold when an earlier charge has an invoice and a receipt', () => {
    expect(
      isSuppliersOnlyDocument(loneReceipt(), [
        earlier({ type: 'INVOICE', total_amount: null }),
        earlier({ type: 'RECEIPT', serial_number: '70001111' }),
      ]),
    ).toBe(false);
  });

  it('does not hold when an invoice and its receipt came in separate emails, on two charges', () => {
    expect(
      isSuppliersOnlyDocument(loneReceipt(), [
        earlier({ type: 'INVOICE', date: '2026-05-28' }),
        earlier({ type: 'RECEIPT', serial_number: '70001111', charge_id: 'charge-may-2' }),
      ]),
    ).toBe(false);
  });

  it.each<[string, Partial<SupplierDocument>]>([
    ['amount', { total_amount: 99 }],
    ['currency', { currency_code: 'EUR' }],
    ['month', { date: '2026-04-30' }],
  ])('does not pair an invoice and a receipt of another %s', (_what, spec) => {
    expect(
      isSuppliersOnlyDocument(loneReceipt(), [
        earlier({ type: 'RECEIPT', serial_number: '70001111' }),
        earlier({ type: 'INVOICE', charge_id: 'another', ...spec }),
      ]),
    ).toBe(true);
  });

  it.each(['INVOICE', 'INVOICE_RECEIPT'])(
    'does not hold when the %s the receipt names is stored, dated or not',
    type => {
      for (const date of ['2026-06-29', '2026-03-01', null]) {
        expect(
          isSuppliersOnlyDocument(loneReceipt(), [
            earlier(),
            earlier({ type, serial_number: 'abcd 0054', total_amount: 1, date, charge_id: 'x' }),
          ]),
        ).toBe(false);
      }
    },
  );

  it('does not hold when an invoice of the same total arrived just before', () => {
    expect(
      isSuppliersOnlyDocument(loneReceipt(), [
        earlier(),
        earlier({ type: 'INVOICE', serial_number: 'X-9', date: '2026-06-29', charge_id: 'x' }),
      ]),
    ).toBe(false);
  });

  it('does not count a receipt so recent that its invoice may still arrive', () => {
    const recent = earlier({ type: 'RECEIPT', date: '2026-06-20', charge_id: 'charge-june' });
    expect(isSuppliersOnlyDocument(loneReceipt(), [recent])).toBe(false);
    expect(isSuppliersOnlyDocument(loneReceipt(), [{ ...recent, date: null }])).toBe(false);
    expect(isSuppliersOnlyDocument(loneReceipt(), [recent, earlier()])).toBe(true);
  });
});

describe('asInvoiceReceipt', () => {
  it('goes by the invoice number, and keeps the receipt number in the description', () => {
    const result = asInvoiceReceipt(loneReceipt({ description: 'Monthly plan' }));
    expect(result.params).toEqual({
      ...receipt().params,
      documentType: InvoiceReceipt,
      serialNumber: 'ABCD-0054',
      description: 'Monthly plan; Receipt number 70001234',
    });
  });

  it.each<[string, Spec, string | null]>([
    ['there is no description', {}, 'Receipt number 70001234'],
    ['the description has it', { description: 'Receipt 70001234' }, 'Receipt 70001234'],
    ['the serial number is the invoice number', { serialNumber: 'abcd-0054' }, null],
    ['there is no receipt number', { serialNumber: null }, null],
  ])('describes the document when %s', (_when, spec, description) => {
    expect(asInvoiceReceipt(loneReceipt(spec)).params).toMatchObject({
      serialNumber: 'ABCD-0054',
      description,
    });
  });
});
