import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetAllOpenContractsResult } from '../../contracts/types.js';
import type { IGetIssuedDocumentsByClientIdsResult } from '../types.js';
import { describeContractsBilling } from './contracts-billing.helper.js';
import { issueOnce } from './issue-once.helper.js';

vi.mock('../providers/issued-documents.provider.js', () => ({
  IssuedDocumentsProvider: class IssuedDocumentsProvider {},
}));

const OWNER = 'owner';
const CLIENT = 'client';
type Contract = IGetAllOpenContractsResult;
type Document = IGetIssuedDocumentsByClientIdsResult;

const contract = (overrides: Partial<Contract> = {}): Contract =>
  ({
    id: 'contract',
    owner_id: OWNER,
    client_id: CLIENT,
    product: 'hive',
    plan: 'pro',
    billing_cycle: 'monthly',
    amount: 1000,
    currency: 'USD',
    document_type: 'PROFORMA',
    start_date: '2026-01-01',
    end_date: '2026-12-31',
    is_active: true,
    ...overrides,
  }) as Contract;

const document = (overrides: Partial<Document> = {}): Document =>
  ({
    id: 'document',
    owner_id: OWNER,
    creditor_id: OWNER,
    debtor_id: CLIENT,
    type: 'PROFORMA',
    status: 'OPEN',
    date: '2026-12-01',
    description: 'GraphQL Hive Pro Plan - November 2026',
    total_amount: 1000,
    vat_amount: null,
    currency_code: 'USD',
    serial_number: '40001',
    ...overrides,
  }) as Document;

const billing = (
  contracts: Contract[],
  documents: Document[],
  { month = '2026-11-15', blocked = false } = {},
) =>
  describeContractsBilling(contracts, documents, month as TimelessDateString, () => blocked).map(
    ({ contract: { id }, status, documents: found }) => [id, status, ...found.map(d => d.id)],
  );

describe('a monthly contract', () => {
  it('is to be issued until a document of its client says the month', () => {
    expect(billing([contract()], [])).toEqual([['contract', 'TO_ISSUE']]);
    expect(billing([contract()], [document()])).toEqual([['contract', 'ISSUED', 'document']]);
    // The month before is another bill
    expect(billing([contract()], [document()], { month: '2026-10-01' })).toEqual([
      ['contract', 'TO_ISSUE'],
    ]);
  });

  it('is to be issued again once its document was cancelled, and is not billed by a receipt', () => {
    for (const other of [
      document({ status: 'CANCELLED_BY_OTHER_DOC' }),
      document({ status: 'CANCELLED' }),
      document({ type: 'RECEIPT' }),
      document({ owner_id: 'another business' }),
    ]) {
      expect(billing([contract()], [other])).toEqual([['contract', 'TO_ISSUE']]);
    }
  });

  it('lists both documents of a month billed twice', () => {
    expect(billing([contract()], [document(), document({ id: 'again' })])).toEqual([
      ['contract', 'ISSUED', 'document', 'again'],
    ]);
  });

  it('leaves out a proforma that was closed without a payment', () => {
    const closed = document({ id: 'closed', status: 'CLOSED', charge_id: 'its charge' });
    expect(billing([contract()], [document(), closed])).toEqual([
      ['contract', 'ISSUED', 'document'],
    ]);
    // With no other, someone has to say whether the month is still to be billed
    expect(billing([contract()], [closed])).toEqual([['contract', 'UNCLEAR', 'closed']]);
    expect(billing([contract()], [{ ...closed, status: 'MANUALLY_CLOSED' }])).toEqual([
      ['contract', 'UNCLEAR', 'closed'],
    ]);
    // An invoice is not taken back by closing it
    expect(billing([contract()], [{ ...closed, type: 'INVOICE' }])).toEqual([
      ['contract', 'ISSUED', 'closed'],
    ]);
  });

  it('counts a closed proforma that was paid, by a receipt that names it or is in its charge', () => {
    const paid = document({ status: 'CLOSED', charge_id: 'charge' });
    const receipt = document({ id: 'receipt', type: 'INVOICE_RECEIPT', status: 'CLOSED' });
    for (const settles of [
      { linked_document_ids: ['document'] },
      { charge_id: 'charge' },
      // One receipt can settle several and name only some of them
      { charge_id: 'charge', linked_document_ids: ['another'] },
    ]) {
      expect(billing([contract()], [paid, { ...receipt, ...settles }])).toEqual([
        ['contract', 'ISSUED', 'document'],
      ]);
    }
    // The receipt names one of two that say the same: the other is a copy that was closed
    expect(
      billing(
        [contract()],
        [
          paid,
          { ...paid, id: 'copy', status: 'MANUALLY_CLOSED' },
          { ...receipt, charge_id: 'charge', linked_document_ids: ['document'] },
        ],
      ),
    ).toEqual([['contract', 'ISSUED', 'document']]);
  });

  it('is issued by an invoice-receipt when it has no other bill', () => {
    const receipt = document({ id: 'receipt', type: 'INVOICE_RECEIPT', status: 'CLOSED' });
    expect(billing([contract()], [receipt])).toEqual([['contract', 'ISSUED', 'receipt']]);
  });

  it('counts a document of the month whose product or plan was worded otherwise', () => {
    expect(
      billing([contract()], [document({ description: 'Hive, as agreed - November 2026' })]),
    ).toEqual([['contract', 'ISSUED', 'document']]);
  });

  it('is unclear when a document of that day does not say what it is for', () => {
    expect(billing([contract()], [document({ description: 'Consulting' })])).toEqual([
      ['contract', 'UNCLEAR', 'document'],
    ]);
    expect(
      billing([contract()], [document({ description: 'Consulting', date: '2026-12-09' })]),
    ).toEqual([['contract', 'TO_ISSUE']]);
  });

  it('is not billed by the document of the client’s other contract', () => {
    const other = contract({ id: 'other', product: 'stellate' });
    expect(billing([contract(), other], [document()])).toEqual([
      ['contract', 'ISSUED', 'document'],
      ['other', 'TO_ISSUE'],
    ]);
    // Same product and plan: told apart by the amount
    const twin = contract({ id: 'twin', amount: 250 });
    expect(billing([contract(), twin], [document()])).toEqual([
      ['contract', 'ISSUED', 'document'],
      ['twin', 'TO_ISSUE'],
    ]);
  });

  it('is not due before it starts, nor after it ended, unless it was still billed since', () => {
    expect(billing([contract({ start_date: '2026-12-01' })], [])).toEqual([
      ['contract', 'NOT_DUE'],
    ]);
    const ended = contract({ end_date: '2026-06-30' });
    expect(billing([ended], [])).toEqual([['contract', 'NOT_DUE']]);
    const september = document({ description: 'GraphQL Hive Pro Plan - September 2026' });
    expect(billing([ended], [september])).toEqual([['contract', 'TO_ISSUE']]);
    // Its last bill was taken back
    expect(billing([ended], [{ ...september, status: 'CLOSED' }])).toEqual([
      ['contract', 'NOT_DUE'],
    ]);
  });

  it('is blocked only while there is something to issue', () => {
    expect(billing([contract()], [], { blocked: true })).toEqual([['contract', 'BLOCKED']]);
    expect(billing([contract()], [document()], { blocked: true })).toEqual([
      ['contract', 'ISSUED', 'document'],
    ]);
    // Without a product there is no text to compare, and nothing breaks
    expect(billing([contract({ product: null })], [], { blocked: true })).toEqual([
      ['contract', 'BLOCKED'],
    ]);
  });
});

describe('a yearly contract', () => {
  const yearly = (start_date: string) =>
    contract({ billing_cycle: 'annual', start_date, end_date: '2027-12-31' } as Partial<Contract>);
  const bill = document({ description: 'Hive credits for the year', date: '2026-11-01' });

  it('is listed when its term starts with the month’s documents', () => {
    expect(billing([yearly('2026-12-01')], [])).toEqual([['contract', 'TO_ISSUE']]);
    expect(billing([yearly('2027-01-01')], [])).toEqual([]);
    expect(billing([yearly('2026-10-31')], [])).toEqual([]);
  });

  it('is issued by a document for its amount near its start, and unclear for another amount', () => {
    expect(billing([yearly('2026-12-01')], [bill])).toEqual([['contract', 'ISSUED', 'document']]);
    expect(billing([yearly('2026-12-01')], [{ ...bill, total_amount: 7 }])).toEqual([
      ['contract', 'UNCLEAR', 'document'],
    ]);
    expect(billing([yearly('2026-12-01')], [{ ...bill, date: '2026-08-01' }])).toEqual([
      ['contract', 'TO_ISSUE'],
    ]);
    // A month's bill is not the year's
    expect(billing([yearly('2026-12-01')], [document()])).toEqual([['contract', 'TO_ISSUE']]);
  });

  it('that started in the month billed stays listed until it is billed', () => {
    expect(billing([yearly('2026-11-10')], [])).toEqual([['contract', 'TO_ISSUE']]);
    expect(billing([yearly('2026-11-10')], [bill])).toEqual([]);
  });
});

describe('issueOnce', () => {
  const input = (overrides: object = {}): DocumentIssueInput =>
    ({
      client: { id: CLIENT, name: 'Client' },
      type: 'PROFORMA',
      date: '2026-12-01',
      currency: 'USD',
      description: 'GraphQL Hive Pro Plan - November 2026',
      income: [{ price: 1000, quantity: 1 }],
      ...overrides,
    }) as unknown as DocumentIssueInput;
  const injector = (documents: Document[]) =>
    ({
      get: () => ({ getIssuedDocumentsByClientIdLoader: { load: async () => documents } }),
    }) as unknown as Injector;

  it('refuses what was already issued, naming the document', async () => {
    const issue = vi.fn();
    await expect(issueOnce(injector([document()]), OWNER, input(), issue)).rejects.toThrow(
      'The same document was already issued: 40001',
    );
    expect(issue).not.toHaveBeenCalled();
    // With local VAT the stored total includes it
    await expect(
      issueOnce(
        injector([document({ total_amount: 1180, vat_amount: 180 })]),
        OWNER,
        input(),
        issue,
      ),
    ).rejects.toThrow('already issued');
  });

  it('issues what differs in any way, or replaces a document that no longer stands', async () => {
    const issue = vi.fn(async () => 'issued');
    for (const other of [
      input({ description: 'GraphQL Hive Pro Plan - December 2026' }),
      input({ date: '2026-12-02' }),
      input({ type: 'INVOICE' }),
      input({ currency: 'EUR' }),
      input({ income: [{ price: 1000, quantity: 2 }] }),
      input({ client: { id: 'someone else' } }),
    ]) {
      await expect(issueOnce(injector([document()]), OWNER, other, issue)).resolves.toBe('issued');
    }
    for (const status of ['CANCELLED', 'CLOSED'] as const) {
      await expect(
        issueOnce(injector([document({ status })]), OWNER, input(), issue),
      ).resolves.toBe('issued');
    }
    const receipt = document({
      id: 'receipt',
      type: 'INVOICE_RECEIPT',
      linked_document_ids: ['document'],
    });
    await expect(
      issueOnce(injector([document({ status: 'CLOSED' }), receipt]), OWNER, input(), issue),
    ).rejects.toThrow('already issued');
  });

  it('lets one of two sent together through, and another try after a failure', async () => {
    let finish!: () => void;
    const issue = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
    const first = issueOnce(injector([]), OWNER, input(), issue);
    await expect(issueOnce(injector([]), OWNER, input(), issue)).rejects.toThrow(
      'already being issued',
    );
    finish();
    await first;
    expect(issue).toHaveBeenCalledTimes(1);

    await expect(
      issueOnce(injector([]), OWNER, input(), async () => Promise.reject(new Error('refused'))),
    ).rejects.toThrow('refused');
    await expect(issueOnce(injector([]), OWNER, input(), async () => 'issued')).resolves.toBe(
      'issued',
    );
  });
});
