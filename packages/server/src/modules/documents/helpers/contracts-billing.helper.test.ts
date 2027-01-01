import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetAllOpenContractsResult } from '../../contracts/types.js';
import type { IGetIssuedDocumentsByClientIdsResult } from '../types.js';
import { billingPeriodOf, describeContractsBilling } from './contracts-billing.helper.js';

const OWNER = 'owner';
const CLIENT = 'client';
type Contract = IGetAllOpenContractsResult;
type Document = IGetIssuedDocumentsByClientIdsResult;
type Attempt = Parameters<typeof describeContractsBilling>[2][number];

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

/** What issuing a document here for the contract's November leaves behind. */
const attempt = (overrides: Partial<Attempt> = {}): Attempt => ({
  contract_id: 'contract',
  billing_period: '2026-11-01' as TimelessDateString,
  external_id: 'issued here',
  is_here: true,
  ...overrides,
});

const billing = (
  contracts: Contract[],
  documents: Document[],
  {
    month = '2026-11-15',
    blocked = false,
    attempts = [],
  }: { month?: string; blocked?: boolean; attempts?: Attempt[] } = {},
) =>
  describeContractsBilling(
    contracts,
    documents,
    attempts,
    month as TimelessDateString,
    () => blocked,
  ).map(({ contract: { id }, status, documents: found }) => [id, status, ...found.map(d => d.id)]);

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

describe('a contract whose document was issued here', () => {
  const edited = document({
    external_id: 'issued here',
    description: 'As agreed',
    total_amount: 7,
  });

  it('is billed by it, whatever it says, for its own month only', () => {
    const attempts = [attempt()];
    expect(billing([contract()], [edited], { attempts })).toEqual([
      ['contract', 'ISSUED', 'document'],
    ]);
    for (const month of ['2026-10-01', '2026-12-01']) {
      expect(billing([contract()], [edited], { attempts, month })).toEqual([
        ['contract', 'TO_ISSUE'],
      ]);
    }
    // Even where the text is another month's, or another contract's
    const misleading = document({ external_id: 'issued here' });
    const october = [attempt({ billing_period: '2026-10-01' as TimelessDateString })];
    expect(billing([contract()], [misleading], { attempts: october })).toEqual([
      ['contract', 'TO_ISSUE'],
    ]);
    expect(
      billing([contract()], [misleading], { attempts: [attempt({ contract_id: 'another' })] }),
    ).toEqual([['contract', 'TO_ISSUE']]);
  });

  it('tells two contracts that ask for the same document apart', () => {
    const twins = [contract(), contract({ id: 'twin' })];
    const mine = document({ external_id: 'issued here' });
    expect(billing(twins, [mine], { attempts: [attempt()] })).toEqual([
      ['contract', 'ISSUED', 'document'],
      ['twin', 'TO_ISSUE'],
    ]);
    const other = document({ id: 'other', external_id: 'issued too' });
    const attempts = [attempt(), attempt({ contract_id: 'twin', external_id: 'issued too' })];
    expect(billing(twins, [mine, other], { attempts })).toEqual([
      ['contract', 'ISSUED', 'document'],
      ['twin', 'ISSUED', 'other'],
    ]);
  });

  it('is to be billed again once it was cancelled, and asked about once it was closed unpaid', () => {
    const attempts = [attempt()];
    expect(billing([contract()], [{ ...edited, status: 'CANCELLED' }], { attempts })).toEqual([
      ['contract', 'TO_ISSUE'],
    ]);
    expect(billing([contract()], [{ ...edited, status: 'CLOSED' }], { attempts })).toEqual([
      ['contract', 'UNCLEAR', 'document'],
    ]);
  });

  it('is pending while it is not known what became of it, whatever else is there', () => {
    for (const pending of [
      attempt({ external_id: null, is_here: false }),
      // Issued, and not saved here yet
      attempt({ is_here: false }),
    ]) {
      const attempts = [pending];
      for (const options of [{ attempts }, { attempts, blocked: true }]) {
        expect(billing([contract()], [], options)).toEqual([['contract', 'PENDING']]);
      }
      expect(billing([contract()], [document()], { attempts })).toEqual([['contract', 'PENDING']]);
      expect(billing([contract()], [], { attempts, month: '2026-10-01' })).toEqual([
        ['contract', 'TO_ISSUE'],
      ]);
    }
  });
});

describe('the term a yearly contract is billed for', () => {
  const termOf = (start_date: string, end_date: string, month: string) =>
    billingPeriodOf({ billing_cycle: 'annual', start_date, end_date } as Contract, month as never);

  it.each([
    ['a year', '2026-10-31'],
    ['a year to its anniversary', '2026-11-01'],
    ['a year and a half', '2027-04-30'],
  ])('is its only one for a contract of %s', (_, end) => {
    for (const month of ['2025-09-01', '2026-03-01', '2026-10-01', '2027-10-01']) {
      expect(termOf('2025-11-01', end, month)).toBe('2025-11-01');
    }
  });

  it('is the year that has begun for a contract of several', () => {
    const term = (month: string) => termOf('2026-11-01', '2029-10-31', month);
    // The documents for September are dated in October, and those for October in November
    expect(['2026-10-01', '2027-09-15', '2027-10-01', '2028-09-30'].map(term)).toEqual([
      '2026-11-01',
      '2026-11-01',
      '2027-11-01',
      '2027-11-01',
    ]);
    expect(['2028-10-01', '2029-10-01', '2035-01-01'].map(term)).toEqual([
      '2028-11-01',
      '2028-11-01',
      '2028-11-01',
    ]);
  });

  it('lists a contract of several years once a year, and counts each year by itself', () => {
    const years = contract({
      billing_cycle: 'annual',
      start_date: '2026-11-01',
      end_date: '2028-10-31',
    } as Partial<Contract>);
    const first = document({ description: 'The first year', date: '2026-11-01' });
    expect(billing([years], [first], { month: '2026-10-01' })).toEqual([
      ['contract', 'ISSUED', 'document'],
    ]);
    expect(billing([years], [first], { month: '2027-03-01' })).toEqual([]);
    expect(billing([years], [first], { month: '2027-10-01' })).toEqual([['contract', 'TO_ISSUE']]);
    // There is no third year
    expect(billing([years], [first], { month: '2028-10-01' })).toEqual([]);
  });

  it('can be a few days off in an attempt, as the start of a contract can be corrected', () => {
    const yearly = contract({ billing_cycle: 'annual', start_date: '2026-12-05' } as never);
    const attempts = [
      attempt({ billing_period: '2026-12-01' as TimelessDateString, is_here: false }),
    ];
    expect(billing([yearly], [], { attempts })).toEqual([['contract', 'PENDING']]);
  });
});
