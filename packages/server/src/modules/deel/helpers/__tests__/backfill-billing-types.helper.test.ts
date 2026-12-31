import { describe, expect, it } from 'vitest';
import type { Invoice } from '../../../app-providers/deel/schemas.js';
import type { IGetInvoicesByIdsResult } from '../../types.js';
import { getBillingTypeUpdates } from '../backfill-billing-types.helper.js';

function invoice(id: string, billingType: Invoice['billing_type']): Invoice {
  return { id, billing_type: billingType } as Invoice;
}

function record(
  id: string,
  billingType: string | null,
  contractId: string | null = 'contract-1',
): IGetInvoicesByIdsResult {
  return {
    id,
    billing_type: billingType,
    contract_id: contractId,
    document_id: `document-${id}`,
  } as IGetInvoicesByIdsResult;
}

function byId(...records: IGetInvoicesByIdsResult[]) {
  return new Map(records.map(r => [r.id, r]));
}

describe('getBillingTypeUpdates', () => {
  it('reroutes a fee billed on a worker contract and stored without a billing type', () => {
    expect(getBillingTypeUpdates([invoice('a', 'FEE')], byId(record('a', null)))).toEqual([
      { invoiceId: 'a', billingType: 'FEE', reroutedDocumentId: 'document-a' },
    ]);
  });

  it("stores a worker's pay without rerouting it", () => {
    expect(getBillingTypeUpdates([invoice('a', 'WORK')], byId(record('a', null)))).toEqual([
      { invoiceId: 'a', billingType: 'WORK', reroutedDocumentId: null },
    ]);
  });

  it('does not reroute a fee that has no contract, as no worker books it', () => {
    expect(getBillingTypeUpdates([invoice('a', 'FEE')], byId(record('a', null, null)))).toEqual([
      { invoiceId: 'a', billingType: 'FEE', reroutedDocumentId: null },
    ]);
  });

  it('stores a deposit without rerouting it', () => {
    expect(getBillingTypeUpdates([invoice('a', 'RESERVE')], byId(record('a', null)))).toEqual([
      { invoiceId: 'a', billingType: 'RESERVE', reroutedDocumentId: null },
    ]);
  });

  it('skips a record already up to date, and an invoice that is not recorded', () => {
    expect(
      getBillingTypeUpdates(
        [invoice('a', 'FEE'), invoice('b', 'WORK')],
        byId(record('a', 'FEE')),
      ),
    ).toEqual([]);
  });

  it('reroutes back to the worker an invoice Deel reclassifies as pay', () => {
    expect(getBillingTypeUpdates([invoice('a', 'WORK')], byId(record('a', 'FEE')))).toEqual([
      { invoiceId: 'a', billingType: 'WORK', reroutedDocumentId: 'document-a' },
    ]);
  });
});
