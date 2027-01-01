import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentIssueInput } from '../../../__generated__/types.js';
import { GreenInvoiceClientProvider } from '../../app-providers/green-invoice-client.js';
import { ContractsProvider } from '../../contracts/providers/contracts.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import { DocumentIssueAttemptsProvider } from '../providers/document-issue-attempts.provider.js';
import { IssuedDocumentsProvider } from '../providers/issued-documents.provider.js';
import { contentKey } from './document-content.helper.js';
import { checkContent, checkDocumentIssue } from './issue-check.helper.js';

vi.mock('../../app-providers/green-invoice-client.js', () => ({
  GreenInvoiceClientProvider: class GreenInvoiceClientProvider {},
  upstreamErrorDetails: () => null,
}));

const OWNER = 'owner';
const CLIENT = 'client';
const GREEN_INVOICE_ID = '0f0b1f0e-8d0c-4a58-9d0b-3b1f9a4f2c11';

const contract = (overrides: object = {}) => ({
  id: 'contract',
  owner_id: OWNER,
  client_id: CLIENT,
  product: 'hive',
  plan: 'pro',
  billing_cycle: 'monthly',
  amount: 1000,
  currency: 'USD',
  document_type: 'PROFORMA',
  start_date: '2026-11-01',
  end_date: '2027-12-31',
  is_active: true,
  ...overrides,
});

const issued = (overrides: object = {}) => ({
  id: 'document',
  owner_id: OWNER,
  creditor_id: OWNER,
  debtor_id: CLIENT,
  type: 'PROFORMA',
  status: 'OPEN',
  date: '2026-12-01',
  description: 'GraphQL Hive Pro Plan - November 2026',
  remarks: null,
  total_amount: 1000,
  vat_amount: null,
  currency_code: 'USD',
  serial_number: '40001',
  external_id: 'gi-1',
  ...overrides,
});

const input = (overrides: object = {}): DocumentIssueInput =>
  ({
    client: { id: CLIENT, name: 'Client', emails: ['billing@client.test'] },
    type: 'PROFORMA',
    date: '2026-12-01',
    dueDate: '2026-12-31',
    currency: 'USD',
    description: 'GraphQL Hive Pro Plan - November 2026',
    income: [{ price: 1000, quantity: 1, currency: 'USD' }],
    ...overrides,
  }) as unknown as DocumentIssueInput;
const bill = (overrides: object = {}) =>
  input({ billing: { contractId: 'contract', issueMonth: '2026-11-01' }, ...overrides });

/** The client's document of November, made on Green Invoice's own site. */
const inGreenInvoice = (overrides: object = {}) => ({
  id: 'gi-9',
  number: '50009',
  type: '_300',
  status: 0,
  documentDate: '2026-12-01',
  currency: 'USD',
  amount: 1000,
  vat: 0,
  description: 'GraphQL Hive Pro Plan - November 2026',
  remarks: '',
  client: { id: GREEN_INVOICE_ID },
  income: [{ price: 1000, quantity: 1 }],
  payment: [],
  ...overrides,
});

const attempt = (of: DocumentIssueInput, overrides: object = {}) => ({
  id: 'attempt',
  owner_id: OWNER,
  input: of,
  content_key: contentKey(of),
  contract_id: null,
  billing_period: null,
  external_id: null,
  is_here: false,
  ...overrides,
});

type World = {
  documents?: object[];
  /** What Green Invoice lists. */
  listed?: () => object[] | Promise<object[]>;
  attempts?: { external_id?: string | null }[];
  contracts?: { id: string }[];
  greenInvoiceId?: string | null;
  greenInvoiceClient?: () => unknown;
};

async function check(
  document: DocumentIssueInput,
  {
    documents = [],
    listed = () => [],
    attempts = [],
    contracts = [contract()],
    greenInvoiceId = GREEN_INVOICE_ID,
    greenInvoiceClient = () => ({ id: 'gi-client', emails: ['in-gi@client.test'] }),
  }: World = {},
  options: Parameters<typeof checkDocumentIssue>[3] = { sendEmail: true },
) {
  const loader = (load: (id: string) => unknown) => ({ load: async (id: string) => load(id) });
  const providers = new Map<unknown, unknown>([
    [
      DocumentIssueAttemptsProvider,
      {
        getAttemptsByOwnerIdLoader: loader(() => attempts),
        getKnownExternalIds: async () =>
          new Set([...(documents as typeof attempts), ...attempts].map(known => known.external_id)),
      },
    ],
    [IssuedDocumentsProvider, { getIssuedDocumentsByClientIdLoader: loader(() => documents) }],
    [
      ClientsProvider,
      { getClientByIdLoader: loader(() => ({ integrations: { greenInvoiceId } })) },
    ],
    [
      ContractsProvider,
      {
        getContractsByClientIdLoader: loader(() => contracts),
        getContractsByIdLoader: loader(id => contracts.find(found => found.id === id)),
      },
    ],
    [
      GreenInvoiceClientProvider,
      { clientLoader: loader(greenInvoiceClient), getNewestDocuments: async () => listed() },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return checkDocumentIssue(injector, OWNER, document, options);
}
const warningsOf = async (...args: Parameters<typeof check>) => (await check(...args)).warnings;
const problemsOf = async (...args: Parameters<typeof check>) => (await check(...args)).problems;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the document by itself', () => {
  it('is fine as it is drafted', async () => {
    await expect(check(bill())).resolves.toEqual({
      recipients: ['ap@the-guild.dev', 'billing@client.test'],
      problems: [],
      warnings: [],
      isUnconfirmed: false,
    });
  });

  it('is not issued for nothing', () => {
    for (const income of [null, [], [{ price: 0, quantity: 1 }], [{ price: Number.NaN }]]) {
      expect(checkContent(input({ income })).problems).toEqual(['The document has no amount']);
    }
    expect(checkContent(input({ discount: { type: 'PERCENTAGE', amount: 100 } })).problems).toEqual(
      ['The document has no amount'],
    );
    const payment = [{ price: 1000 }];
    expect(checkContent(input({ type: 'RECEIPT', income: [], payment })).problems).toEqual([]);
    expect(checkContent(input({ type: 'RECEIPT' })).problems).toEqual([
      'The receipt has no payment',
    ]);
    expect(checkContent(input({ type: 'INVOICE_RECEIPT' })).problems).toEqual([
      'The receipt has no payment',
    ]);
  });

  it('has dates that are days, and that make sense together', () => {
    expect(checkContent(input({ date: '2026-02-30', dueDate: 'soon' })).problems).toEqual([
      '"2026-02-30" is not a date',
      '"soon" is not a date',
    ]);
    expect(checkContent(input({ date: '2026-12-02' })).warnings).toEqual([
      'The document is dated in the future: 2026-12-02',
    ]);
    expect(checkContent(input({ dueDate: '2026-11-30' })).warnings).toEqual([
      'The document is due on 2026-11-30, before its own date',
    ]);
    // With no date it is dated today
    expect(checkContent(input({ date: null, dueDate: null }))).toEqual({
      problems: [],
      warnings: [],
    });
  });

  it('warns of a line in another currency', () => {
    const income = [{ price: 1000, quantity: 1, currency: 'ILS' }];
    expect(checkContent(input({ income })).warnings).toEqual([
      'One of its lines is in ILS, and the document is in USD',
    ]);
  });
});

describe('who it is sent to', () => {
  const to = (...emails: string[]) => bill({ client: { id: CLIENT, emails } });

  it('is listed, each address once', async () => {
    await expect(check(to('A@client.test', ' a@client.test'))).resolves.toMatchObject({
      recipients: ['ap@the-guild.dev', 'A@client.test'],
      problems: [],
    });
    await expect(check(to())).resolves.toMatchObject({
      recipients: ['ap@the-guild.dev', 'in-gi@client.test'],
      warnings: [],
    });
    await expect(check(to('not an address'), {}, { sendEmail: false })).resolves.toMatchObject({
      recipients: [],
      problems: [],
      warnings: [],
    });
  });

  it('is asked about when it is nobody, or not an address', async () => {
    await expect(
      warningsOf(to(), { greenInvoiceClient: () => ({ id: 'gi-client', emails: null }) }),
    ).resolves.toEqual(['There is no email address for the client, so only our own copy is sent']);
    await expect(
      problemsOf(to('one@client.test, two@client.test', 'client.test')),
    ).resolves.toEqual([
      '"one@client.test, two@client.test" is not an email address',
      '"client.test" is not an email address',
    ]);
  });

  it('has to be known', async () => {
    const greenInvoiceClient = () => Promise.reject(new Error('fetch failed'));
    await expect(check(to(), { greenInvoiceClient })).resolves.toMatchObject({
      recipients: [],
      problems: ['Green Invoice did not give the details of the client'],
    });
    await expect(problemsOf(bill(), { greenInvoiceId: null })).resolves.toEqual([
      'The client is not connected to Green Invoice',
    ]);
    await expect(problemsOf(input({ client: null }))).resolves.toEqual([
      'The document has no client',
    ]);
  });
});

describe('the contract it bills', () => {
  it('is one of the client, of this business', async () => {
    for (const contracts of [
      [],
      [contract({ client_id: 'another' })],
      [contract({ owner_id: 'another' })],
    ]) {
      await expect(problemsOf(bill(), { contracts })).resolves.toEqual([
        'The contract this document is for is not one of this client',
      ]);
    }
  });

  it('was not billed for the period yet, by this document or by any other', async () => {
    const already = 'The contract was already billed for this period: 40001';
    await expect(problemsOf(bill(), { documents: [issued()] })).resolves.toEqual([already]);
    await expect(
      problemsOf(bill({ description: 'Another text', income: [{ price: 7, quantity: 1 }] }), {
        documents: [issued()],
      }),
    ).resolves.toEqual([already]);
    await expect(
      check(bill(), { documents: [issued({ description: 'Consulting' })] }),
    ).resolves.toMatchObject({
      problems: [],
      warnings: ['The contract may be billed already for this period: 40001'],
    });
    for (const status of ['CANCELLED', 'CANCELLED_BY_OTHER_DOC']) {
      await expect(check(bill(), { documents: [issued({ status })] })).resolves.toMatchObject({
        problems: [],
        warnings: [],
      });
    }
  });

  it('is compared with the document', async () => {
    const contracts = [contract({ is_active: false, end_date: '2026-10-31', amount: 1200 })];
    await expect(warningsOf(bill({ type: 'INVOICE' }), { contracts })).resolves.toEqual([
      'The contract is no longer active',
      'The contract ended on 2026-10-31',
      expect.stringMatching(/^The contract is for another amount: .*1,200/),
      'The contract asks for another type of document: Proforma Invoice',
    ]);
    await expect(warningsOf(bill({ currency: 'EUR' }))).resolves.toContainEqual(
      expect.stringMatching(/^The contract is for another amount/),
    );
  });

  it('is compared with the month before', async () => {
    const contracts = [contract({ start_date: '2026-01-01' })];
    const october = issued({ description: 'GraphQL Hive Pro Plan - October 2026' });
    await expect(warningsOf(bill(), { contracts })).resolves.toEqual([
      'The contract was not billed for the month before',
    ]);
    await expect(warningsOf(bill(), { contracts, documents: [october] })).resolves.toEqual([]);
    await expect(
      warningsOf(bill(), { contracts, documents: [{ ...october, total_amount: 900 }] }),
    ).resolves.toEqual([expect.stringMatching(/^The month before was for another amount: .*900/)]);
    // There is no month before in a yearly contract
    await expect(
      warningsOf(bill(), { contracts: [contract({ billing_cycle: 'annual' })] }),
    ).resolves.toEqual([]);
  });
});

describe('a document that is not for a contract', () => {
  it('is not the same as one the client has', async () => {
    await expect(problemsOf(input(), { documents: [issued()] })).resolves.toEqual([
      'The same document was already issued: 40001. If this is meant to be another one, change its description or remarks',
    ]);
    for (const other of [
      issued({ description: 'Another' }),
      issued({ remarks: 'PO 7' }),
      issued({ date: '2026-11-30' }),
    ]) {
      await expect(check(input(), { documents: [other] })).resolves.toMatchObject({
        problems: [],
        warnings: [
          'A document of the same type and amount was issued to this client within a week of this one: 40001',
        ],
      });
    }
  });

  it('is not the same as a credit invoice that stands, though it cancelled another', async () => {
    const credit = { type: 'CREDIT_INVOICE', status: 'CANCELLED_BY_OTHER_DOC' };
    await expect(
      problemsOf(input({ type: 'CREDIT_INVOICE' }), { documents: [issued(credit)] }),
    ).resolves.toEqual([expect.stringContaining('already issued: 40001')]);
  });

  it('may be like one that is older, of another kind or sum, or no longer stands', async () => {
    for (const other of [
      issued({ description: 'Another', date: '2026-11-20' }),
      issued({ type: 'INVOICE' }),
      issued({ total_amount: 999 }),
      issued({ currency_code: 'EUR' }),
      issued({ owner_id: 'another business' }),
      issued({ status: 'CANCELLED' }),
      issued({ status: 'CLOSED' }),
    ]) {
      await expect(check(input(), { documents: [other] })).resolves.toMatchObject({
        problems: [],
        warnings: [],
      });
    }
  });

  it('is the same as one that was issued from it here, though the sum came out otherwise', async () => {
    const documents = [issued({ description: 'As Green Invoice has it', total_amount: 1000.4 })];
    const attempts = [attempt(input(), { external_id: 'gi-1', is_here: true })];
    await expect(problemsOf(input(), { documents, attempts })).resolves.toEqual([
      expect.stringContaining('already issued: 40001'),
    ]);
  });

  it('is not issued while it is not known what became of it', async () => {
    const notConfirmed =
      'This document was sent to Green Invoice, and it is not known yet whether it was issued';
    const attempts = [attempt(input())];
    await expect(check(input(), { attempts })).resolves.toMatchObject({
      problems: [notConfirmed],
      isUnconfirmed: true,
    });
    await expect(
      check(input(), { attempts }, { sendEmail: true, attemptId: 'attempt' }),
    ).resolves.toMatchObject({ problems: [], isUnconfirmed: false });
    await expect(check(input({ description: 'Another' }), { attempts })).resolves.toMatchObject({
      problems: [],
      warnings: [
        'A document of the same type and amount was sent to Green Invoice for this client, and it is not known yet whether it was issued',
      ],
      isUnconfirmed: false,
    });
  });
});

describe('a document that is only in Green Invoice', () => {
  const NOT_HERE =
    'Green Invoice has documents of this client that are not here: 50009. Use Pull Green Invoice Documents in the user menu to bring them';

  it('bills the contract like one that is here', async () => {
    await expect(check(bill(), { listed: () => [inGreenInvoice()] })).resolves.toMatchObject({
      problems: ['The contract was already billed for this period: 50009'],
      warnings: [NOT_HERE],
    });
    const listed = () => [inGreenInvoice({ description: 'Consulting' })];
    await expect(check(bill(), { listed })).resolves.toMatchObject({
      problems: [],
      warnings: ['The contract may be billed already for this period: 50009', NOT_HERE],
    });
  });

  it('is the same as one that is asked for, or may be', async () => {
    await expect(check(input(), { listed: () => [inGreenInvoice()] })).resolves.toMatchObject({
      problems: [expect.stringContaining('The same document was already issued: 50009')],
      warnings: [NOT_HERE],
    });
    const listed = () => [inGreenInvoice({ documentDate: '2026-12-03', amount: 1180, vat: 180 })];
    await expect(check(input(), { listed })).resolves.toMatchObject({
      problems: [],
      warnings: [
        'A document of the same type and amount was issued to this client within a week of this one: 50009',
        NOT_HERE,
      ],
    });
  });

  it('does not count when it is of another client, was cancelled, or is here as well', async () => {
    for (const world of [
      { listed: () => [inGreenInvoice({ client: { id: 'another' } })] },
      { listed: () => [inGreenInvoice({ status: 4 })] },
      {
        listed: () => [inGreenInvoice({ id: 'gi-1' })],
        documents: [issued({ status: 'CANCELLED' })],
      },
    ]) {
      await expect(check(bill(), world)).resolves.toMatchObject({ problems: [], warnings: [] });
    }
  });

  it('is left to the attempt it is the answer to', async () => {
    const attempts = [attempt(input(), { sent_at: new Date() })];
    await expect(
      check(input(), { attempts, listed: () => [inGreenInvoice()] }),
    ).resolves.toMatchObject({
      problems: [expect.stringContaining('not known yet whether it was issued')],
      isUnconfirmed: true,
    });
  });

  it('has to be known before anything is issued', async () => {
    const listed = () => Promise.reject(new Error('fetch failed'));
    await expect(check(bill(), { listed })).rejects.toThrow(
      'Green Invoice did not list its documents, so it is not known what was issued there',
    );
  });
});

describe('two contracts of a client that ask for the same document', () => {
  const contracts = [contract(), contract({ id: 'twin' })];
  const ofTwin = { contract_id: 'twin', billing_period: '2026-11-01' };

  it('are billed each by its own', async () => {
    await expect(
      check(bill(), {
        contracts,
        documents: [issued()],
        attempts: [attempt(bill(), { ...ofTwin, external_id: 'gi-1', is_here: true })],
      }),
    ).resolves.toMatchObject({ problems: [], warnings: [] });
    await expect(
      check(bill(), { contracts, attempts: [attempt(bill(), ofTwin)] }),
    ).resolves.toMatchObject({ problems: [], warnings: [], isUnconfirmed: false });
  });

  it('wait for an answer each for its own, whatever the document was changed to', async () => {
    const attempts = [
      attempt(bill({ description: 'Edited' }), { ...ofTwin, contract_id: 'contract' }),
    ];
    await expect(check(bill(), { contracts, attempts })).resolves.toMatchObject({
      problems: [expect.stringContaining('not known yet')],
      isUnconfirmed: true,
    });
  });
});
