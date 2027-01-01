import { randomUUID } from 'node:crypto';
import { createYoga } from 'graphql-yoga';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAdminContext } from '../../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../../__tests__/helpers/db-setup.js';
import { ensureUserAccount } from '../../../../__tests__/helpers/seed-helpers.js';
import { qualifyTable } from '../../../../__tests__/helpers/test-db-config.js';
import { makeUUID } from '../../../../demo-fixtures/helpers/deterministic-uuid.js';
import { env } from '../../../../environment.js';
import { createGraphQLApp } from '../../../../modules-app.js';
import { dbCleanupPlugin } from '../../../../plugins/db-cleanup-plugin.js';
import { CloudinaryProvider } from '../../../app-providers/cloudinary.js';
import { ProviderCredentialsProvider } from '../../../provider-credentials/providers/provider-credentials.provider.js';
import { DocumentIssueAttemptsProvider } from '../../providers/document-issue-attempts.provider.js';
import { IssuedDocumentsProvider } from '../../providers/issued-documents.provider.js';

/**
 * A document goes straight to a client, and Green Invoice issues whatever it is sent. So these run
 * the real application and database against a Green Invoice that fails at every step there is, send
 * the document again, and count what the client got.
 */

/** Green Invoice, as far as issuing goes. `documents` is all it issued, newest last. */
const greenInvoice = vi.hoisted(() => {
  type Input = {
    client?: { id: string; name?: string; emails?: string[] };
    type: string;
    date?: string;
    currency: string;
    description?: string;
    remarks?: string;
    income?: { price: number; quantity: number }[];
    payment?: { price: number }[];
    linkedDocumentIds?: string[];
    linkType?: string;
  };
  type Call =
    | 'getClient_query'
    | 'addDocument_mutation'
    | 'getDocument_query'
    | 'searchDocuments_query'
    | 'getDocumentsDownloadLinks_query'
    | 'closeDocument_mutation';
  type Document = { id: string; input: Input; [field: string]: unknown };

  const documents: Document[] = [];
  /** What is to go wrong with the next calls, in their order; null lets one through. */
  const faults = new Map<Call, (((issue: () => unknown) => unknown) | null)[]>();

  const issue = (input: Input): Document => {
    const sum = (rows: { price: number; quantity?: number }[] = []) =>
      rows.reduce((total, { price, quantity = 1 }) => total + price * quantity, 0);
    const document = {
      id: `gi-${crypto.randomUUID()}`,
      number: String(50_001 + documents.length),
      creationDate: Math.floor(Date.now() / 1000),
      documentDate: input.date ?? new Date().toISOString().slice(0, 10),
      status: 0,
      amount: input.type === '_400' ? sum(input.payment) : sum(input.income),
      vat: 0,
      linkedDocuments: (input.linkedDocumentIds ?? []).map(id => ({ id })),
      ...input,
      // It has one status for a document that cancels another
      ...(input.linkType === 'CANCEL' ? { status: 3 } : {}),
      client: { id: input.client?.id, name: input.client?.name },
      input,
    };
    documents.push(document);
    return document;
  };

  const answer = async (call: Call, respond: () => unknown): Promise<unknown> => {
    const fault = faults.get(call)?.shift();
    return fault ? await fault(respond) : respond();
  };
  const byId = (id: string) => documents.find(document => document.id === id) ?? null;
  const sdk = {
    getClient_query: ({ id }: { id: string }) =>
      answer('getClient_query', () => ({ getClient: { id, emails: ['from-gi@client.test'] } })),
    addDocument_mutation: ({ input }: { input: Input }) =>
      answer('addDocument_mutation', () => ({ addDocument: { id: issue(input).id } })),
    getDocument_query: ({ id }: { id: string }) =>
      answer('getDocument_query', () => ({ getDocument: byId(id) })),
    searchDocuments_query: () =>
      answer('searchDocuments_query', () => ({
        searchDocuments: { items: documents.toReversed() },
      })),
    getDocumentsDownloadLinks_query: () =>
      answer('getDocumentsDownloadLinks_query', () => ({
        getDocumentsDownloadLinks: { en: 'data:application/pdf,document' },
      })),
    closeDocument_mutation: ({ id }: { id: string }) =>
      answer('closeDocument_mutation', () => {
        Object.assign(byId(id) ?? {}, { status: 1 });
        return { closeDocument: true };
      }),
  };
  return { documents, faults, issue, sdk };
});

vi.mock('@accounter/green-invoice-graphql', () => ({
  createGreenInvoiceSdk: () => greenInvoice.sdk,
  GreenInvoiceTokenCache: class {
    epoch = 0;
  },
}));
vi.mock('@accounter/shaam-uniform-format-generator', () => ({ generateUniformFormatReport: vi.fn() }));
// Nothing here is worth the waits between two tries
vi.mock('../../../../shared/helpers/promises.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  sleep: async () => {},
}));

const OWNER_ID = makeUUID('business', 'issue-once-owner');
const SEEDED_ADMIN_ID = makeUUID('business', 'Admin Business');
const USER_ID = makeUUID('user', 'issue-once-user');
const CLIENT_ID = makeUUID('business', 'issue-once-client');
const OTHER_CLIENT_ID = makeUUID('business', 'issue-once-other-client');
const CLIENT_GREEN_INVOICE_ID = randomUUID();

let db: TestDatabase;
let yoga: { fetch: (url: string, init: RequestInit) => Response | Promise<Response> };

const query = async <Row extends object>(text: string, params: unknown[] = []): Promise<Row[]> =>
  (await db.getPool().query<Row>(text, params)).rows;

type Response$1 = { data?: Record<string, unknown> | null; errors?: { message: string }[] };

async function execute(
  operation: string,
  variables: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<Response$1> {
  const response = await yoga.fetch('http://localhost/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: operation, variables }),
    signal,
  });
  return (await response.json()) as Response$1;
}

type Input = Record<string, unknown> & { description?: string };

const clientOf = (overrides: Record<string, unknown> = {}) => ({
  id: CLIENT_ID,
  name: 'Client Ltd',
  country: 'USA',
  emails: ['billing@client.test'],
  ...overrides,
});

/** A proforma for the client, as the single document dialog sends it. */
const document = (overrides: Input = {}): Input => ({
  type: 'PROFORMA',
  date: '2026-12-01',
  dueDate: '2026-12-31',
  language: 'ENGLISH',
  currency: 'USD',
  vatType: 'EXEMPT',
  description: 'Consulting in November',
  client: clientOf(),
  income: [
    { description: 'Consulting', currency: 'USD', price: 1000, quantity: 1, vatType: 'EXEMPT' },
  ],
  ...overrides,
});

const ISSUE = /* GraphQL */ `
  mutation Issue($input: DocumentIssueInput!, $chargeId: UUID, $sendEmail: Boolean) {
    issueGreenInvoiceDocument(input: $input, chargeId: $chargeId, sendEmail: $sendEmail) {
      id
    }
  }
`;
const ISSUE_BATCH = /* GraphQL */ `
  mutation IssueBatch($documents: [DocumentIssueInput!]!) {
    issueGreenInvoiceDocuments(generateDocumentsInfo: $documents) {
      success
      errors
      unconfirmedCount
    }
  }
`;

/** What came of issuing one document: the charge it is on, or why it failed. */
async function issue(
  input: Input = document(),
  options: { chargeId?: string; sendEmail?: boolean } = {},
): Promise<{ chargeId?: string; error?: string }> {
  const { data, errors } = await execute(ISSUE, { input, ...options });
  return errors
    ? { error: errors[0]!.message }
    : { chargeId: (data?.issueGreenInvoiceDocument as { id: string }).id };
}

/** The messages of the documents that failed. */
async function sendBatch(
  documents: Input[],
): Promise<{ errors: string[]; unconfirmedCount: number }> {
  const { data, errors } = await execute(ISSUE_BATCH, { documents });
  expect(errors).toBeUndefined();
  return data?.issueGreenInvoiceDocuments as Awaited<ReturnType<typeof sendBatch>>;
}

/** Why some of them were not issued. */
const issueBatch = async (documents: Input[]): Promise<string[]> =>
  (await sendBatch(documents)).errors;

/** Looks into the unconfirmed documents, as the Check button does. */
async function checkUnconfirmed() {
  const { data, errors } = await execute(/* GraphQL */ `
    mutation Check {
      checkUnconfirmedDocuments {
        saved {
          id
          charge {
            id
          }
        }
        notIssuedCount
        unconfirmed
      }
    }
  `);
  expect(errors).toBeUndefined();
  return data?.checkUnconfirmedDocuments as {
    saved: { id: string; charge: { id: string } }[];
    notIssuedCount: number;
    unconfirmed: string[];
  };
}

const savedDocuments = () =>
  query<{ charge_id: string; external_id: string; status: string; description: string }>(
    `SELECT d.charge_id, d.description, i.external_id, i.status
     FROM ${qualifyTable('documents')} d
     LEFT JOIN ${qualifyTable('documents_issued')} i ON i.id = d.id
     WHERE d.owner_id = $1 ORDER BY d.serial_number`,
    [OWNER_ID],
  );

/** As if that much time had passed since everything was sent. */
const wait = (minutes: number) =>
  query(
    `UPDATE ${qualifyTable('document_issue_attempts')}
     SET created_at = created_at - make_interval(mins => $2),
         sent_at = sent_at - make_interval(mins => $2)
     WHERE owner_id = $1`,
    [OWNER_ID, minutes],
  );

/** The next calls go wrong, each in its own way. */
function breakNext(
  call: Parameters<(typeof greenInvoice)['faults']['get']>[0],
  ...faults: (((issue: () => unknown) => unknown) | null)[]
) {
  greenInvoice.faults.set(call, faults);
}
const lost = () => {
  throw new Error('fetch failed', { cause: { code: 'ECONNRESET' } });
};
const answers = (status: number, errorMessage = 'Something is wrong') => () => {
  throw Object.assign(new Error(`Upstream HTTP Error: ${status}`), {
    extensions: {
      response: { status, headers: { 'retry-after': '0' }, body: { errorCode: 1, errorMessage } },
    },
  });
};
/** It does what it is asked to, and only then goes wrong. */
const after = (fault: () => unknown) => (respond: () => unknown) => {
  respond();
  return fault();
};
const times = <T>(count: number, fault: T): T[] => Array.from({ length: count }, () => fault);

async function insertCharge(): Promise<string> {
  const [charge] = await query<{ id: string }>(
    `INSERT INTO ${qualifyTable('charges')} (owner_id, user_description)
     VALUES ($1, 'The charge it is for') RETURNING id`,
    [OWNER_ID],
  );
  return charge!.id;
}

async function insertContract(overrides: Record<string, unknown> = {}): Promise<string> {
  const contract = {
    owner_id: OWNER_ID,
    client_id: CLIENT_ID,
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
  };
  const [row] = await query<{ id: string }>(
    `INSERT INTO ${qualifyTable('clients_contracts')} (${Object.keys(contract).join(', ')})
     VALUES (${Object.keys(contract).map((_, index) => `$${index + 1}`)}) RETURNING id`,
    Object.values(contract),
  );
  return row!.id;
}

/** The contract's document for November 2026, as its draft says it. */
const bill = (contractId: string, overrides: Input = {}): Input =>
  document({
    description: 'GraphQL Hive Pro Plan - November 2026',
    billing: { contractId, issueMonth: '2026-11-01' },
    ...overrides,
  });

const billingStatus = async () => {
  const { data, errors } = await execute(/* GraphQL */ `
    query Billing {
      contractsBilling(issueMonth: "2026-11-01") {
        outstandingCount
        contracts {
          status
        }
      }
    }
  `);
  expect(errors).toBeUndefined();
  const { outstandingCount, contracts } = data?.contractsBilling as {
    outstandingCount: number;
    contracts: { status: string }[];
  };
  return [outstandingCount, ...contracts.map(({ status }) => status)];
};

const OWNED_TABLES = [
  'document_issue_attempts',
  'documents_issued',
  'documents',
  'files',
  'clients_contracts',
  'charges',
];

async function removeOwnerRows() {
  for (const table of OWNED_TABLES) {
    await query(`DELETE FROM ${qualifyTable(table)} WHERE owner_id = $1`, [OWNER_ID]);
  }
}

async function removeOwner() {
  await removeOwnerRows();
  const businesses = [CLIENT_ID, OTHER_CLIENT_ID];
  await query(`DELETE FROM ${qualifyTable('clients')} WHERE owner_id = $1`, [OWNER_ID]);
  await query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [USER_ID]);
  await query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = ANY($1)`, [businesses]);
  await query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = ANY($1)`, [businesses]);
  await query(`DELETE FROM ${qualifyTable('businesses_admin')} WHERE id = $1`, [OWNER_ID]);
  await query(`UPDATE ${qualifyTable('financial_entities')} SET owner_id = NULL WHERE id = $1`, [
    OWNER_ID,
  ]);
  await query(`DELETE FROM ${qualifyTable('businesses')} WHERE id = $1`, [OWNER_ID]);
  await query(`DELETE FROM ${qualifyTable('financial_entities')} WHERE id = $1`, [OWNER_ID]);
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await removeOwner();

  const pool = db.getPool();
  const client = await pool.connect();
  try {
    const insertBusiness = async (id: string, name: string, ownerId: string | null) => {
      await client.query(
        `INSERT INTO ${qualifyTable('financial_entities')} (id, name, type, owner_id)
         VALUES ($1, $2, 'business', $3)`,
        [id, name, ownerId],
      );
      await client.query(
        `INSERT INTO ${qualifyTable('businesses')} (id, country, owner_id) VALUES ($1, 'USA', $2)`,
        [id, ownerId ?? id],
      );
    };
    await insertBusiness(OWNER_ID, 'Issue once owner', null);
    await client.query(
      `UPDATE ${qualifyTable('financial_entities')} SET owner_id = $1 WHERE id = $1`,
      [OWNER_ID],
    );
    await copyAdminContext(client, SEEDED_ADMIN_ID, OWNER_ID);
    await ensureUserAccount(client, USER_ID);
    await client.query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [USER_ID, OWNER_ID],
    );
    for (const [id, greenInvoiceId] of [
      [CLIENT_ID, CLIENT_GREEN_INVOICE_ID],
      [OTHER_CLIENT_ID, randomUUID()],
    ] as const) {
      await insertBusiness(id, `Issue once client ${id}`, OWNER_ID);
      await client.query(
        `INSERT INTO ${qualifyTable('clients')} (business_id, owner_id, emails, integrations)
         VALUES ($1, $2, '{}', $3)`,
        [id, OWNER_ID, { greenInvoiceId }],
      );
    }
  } finally {
    client.release();
  }

  const { application, transformedSchema } = await createGraphQLApp(env, pool);
  yoga = createYoga({
    maskedErrors: false,
    logging: false,
    plugins: [dbCleanupPlugin(), useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({ env, pool, rawAuth: { authType: 'devBypass', token: USER_ID } }),
  });
});

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(
    ProviderCredentialsProvider.prototype,
    'getGreenInvoiceCredentials',
  ).mockResolvedValue({ id: 'id', secret: 'secret' } as never);
  vi.spyOn(CloudinaryProvider.prototype, 'uploadInvoiceToCloudinary').mockResolvedValue({
    fileUrl: 'https://files.test/document.pdf',
    imageUrl: 'https://files.test/document.jpg',
  } as never);
  greenInvoice.documents.length = 0;
  greenInvoice.faults.clear();
  await removeOwnerRows();
});

afterAll(async () => {
  if (db) {
    vi.restoreAllMocks();
    await removeOwner();
  }
});

describe('a document that is issued', () => {
  it('is issued once, and saved on the charge it is for', async () => {
    const chargeId = await insertCharge();

    await expect(issue(document(), { chargeId })).resolves.toEqual({ chargeId });

    expect(greenInvoice.documents).toHaveLength(1);
    expect(await savedDocuments()).toEqual([
      expect.objectContaining({
        charge_id: chargeId,
        external_id: greenInvoice.documents[0]!.id,
        status: 'OPEN',
      }),
    ]);
  });

  it('has a copy of its own in Accounter, beside its address at Green Invoice', async () => {
    await issue();

    const saved = await query(
      `SELECT d.file_url, d.image_url, f.owner_id, f.storage, f.storage_key
       FROM ${qualifyTable('documents')} d
       JOIN ${qualifyTable('files')} f ON f.id = d.file_id
       WHERE d.owner_id = $1`,
      [OWNER_ID],
    );
    expect(saved).toEqual([
      {
        file_url: 'data:application/pdf,document',
        image_url: 'https://files.test/document.jpg',
        owner_id: OWNER_ID,
        storage: 'CLOUDINARY',
        storage_key: 'https://files.test/document.pdf',
      },
    ]);
  });

  it('is emailed only when asked to, each address once', async () => {
    await issue();
    await issue(document({ remarks: 'second' }), { sendEmail: true });
    await issue(
      document({ remarks: 'third', client: clientOf({ emails: ['A@client.test', 'a@client.test ', ' '] }) }),
      { sendEmail: true },
    );
    // With no address of its own, those Green Invoice has for the client
    await issue(document({ remarks: 'fourth', client: clientOf({ emails: [] }) }), { sendEmail: true });

    expect(greenInvoice.documents.map(({ input }) => input.client?.emails)).toEqual([
      [],
      ['ap@the-guild.dev', 'billing@client.test'],
      ['ap@the-guild.dev', 'A@client.test'],
      ['ap@the-guild.dev', 'from-gi@client.test'],
    ]);
  });

  it('is refused when it is issued again, unless something in it is another', async () => {
    await issue();

    await expect(issue()).resolves.toEqual({
      error:
        'The same document was already issued: 50001. If this is meant to be another one, change its description or remarks',
    });
    expect(greenInvoice.documents).toHaveLength(1);

    await issue(document({ description: 'Consulting in December' }));
    await issue(document({ client: clientOf({ id: OTHER_CLIENT_ID, name: 'Other Ltd' }) }));
    expect(greenInvoice.documents).toHaveLength(3);
  });

  it('is refused when it was made on the site of Green Invoice, and is not here', async () => {
    const contractId = await insertContract();
    greenInvoice.issue({
      client: { id: CLIENT_GREEN_INVOICE_ID },
      type: '_300',
      date: '2026-12-01',
      currency: 'USD',
      description: 'GraphQL Hive Pro Plan - November 2026',
      income: [{ price: 1000, quantity: 1 }],
    });

    const { billing: _, ...sameWithoutContract } = bill(contractId);
    await expect(issue(bill(contractId))).resolves.toEqual({
      error:
        'The contract was already billed for this period: 50001',
    });
    await expect(issue(sameWithoutContract)).resolves.toEqual({
      error: expect.stringContaining('already issued: 50001'),
    });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('is finished and saved though whoever asked for it has left', async () => {
    const leaving = new AbortController();
    breakNext('addDocument_mutation', async respond => {
      leaving.abort();
      await new Promise(resolve => setTimeout(resolve, 50));
      return respond();
    });

    await execute(ISSUE, { input: document() }, leaving.signal).catch(() => {});

    await vi.waitFor(async () => expect(await savedDocuments()).toHaveLength(1), 5000);
    expect(greenInvoice.documents).toHaveLength(1);
    await expect(issue()).resolves.toEqual({ error: expect.stringContaining('already issued') });
  });

  it('can be issued again once it was cancelled', async () => {
    await issue();
    await query(
      `UPDATE ${qualifyTable('documents_issued')} SET status = 'CANCELLED' WHERE owner_id = $1`,
      [OWNER_ID],
    );

    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
    expect(greenInvoice.documents).toHaveLength(2);
  });
});

describe('sent twice at the same moment', () => {
  it.each([2, 5])('one of %i requests for a document issues it', async count => {
    const results = await Promise.all(times(count, null).map(() => issue()));

    expect(greenInvoice.documents).toHaveLength(1);
    const saved = await savedDocuments();
    expect(saved).toHaveLength(1);
    // The others are told so, or are given the document that was issued
    for (const { chargeId, error } of results) {
      expect(chargeId ?? error).toMatch(
        chargeId ? saved[0]!.charge_id : /being issued right now|already issued/,
      );
    }
    expect(results.some(({ chargeId }) => chargeId)).toBe(true);
  });

  it('one of two batches issues each document', async () => {
    const batch = ['first', 'second', 'third', 'fourth', 'fifth'].map(description =>
      document({ description }),
    );

    await Promise.all([issueBatch(batch), issueBatch(batch), issueBatch(batch.toReversed())]);

    expect(greenInvoice.documents.map(({ input }) => input.description).sort()).toEqual(
      batch.map(({ description }) => description).sort(),
    );
    expect(await savedDocuments()).toHaveLength(5);
  });

  it('a batch that holds a document twice issues it once', async () => {
    const contractId = await insertContract();
    await issueBatch([bill(contractId), document(), bill(contractId), document()]);
    await issueBatch([bill(contractId, { remarks: 'edited' }), document()]);

    expect(greenInvoice.documents).toHaveLength(2);
  });
});

describe('when something fails', () => {
  const failSaving = (count: number) => {
    const spy = vi.spyOn(IssuedDocumentsProvider.prototype, 'insertIssuedDocuments');
    for (const _ of times(count, null)) {
      spy.mockRejectedValueOnce(new Error('connection terminated'));
    }
  };
  const failUploading = (count: number) => {
    const spy = vi.mocked(CloudinaryProvider.prototype.uploadInvoiceToCloudinary);
    for (const _ of times(count, null)) {
      spy.mockRejectedValueOnce(new Error('upload failed'));
    }
  };
  const failWriting = (method: 'markIssued' | 'markSaved', count: number) => {
    const spy = vi.spyOn(DocumentIssueAttemptsProvider.prototype, method);
    for (const _ of times(count, null)) {
      spy.mockRejectedValueOnce(new Error('connection terminated'));
    }
  };

  // Whatever goes wrong once the document is out, for a moment or for the whole request
  const AFTER_ISSUING: [string, (isLasting: boolean) => void][] = [
    ['the answer is lost', () => breakNext('addDocument_mutation', after(lost))],
    ['the answer is an error 500', () => breakNext('addDocument_mutation', after(answers(500)))],
    ['the answer is an error 504', () => breakNext('addDocument_mutation', after(answers(504)))],
    ['the answer is a timeout', () => breakNext('addDocument_mutation', after(answers(408)))],
    [
      'the answer does not name the document',
      () =>
        breakNext(
          'addDocument_mutation',
          after(() => ({ addDocument: { errorCode: 1, errorMessage: 'Something is wrong' } })),
        ),
    ],
    [
      'the answer is lost, and the search for it fails',
      isLasting => {
        breakNext('addDocument_mutation', after(lost));
        // The first time is before it is issued, for what else is there
        breakNext('searchDocuments_query', null, ...times(isLasting ? 2 : 1, lost));
      },
    ],
    [
      'the document cannot be read',
      isLasting => breakNext('getDocument_query', ...times(isLasting ? 3 : 1, lost)),
    ],
    [
      'the document reads are limited',
      isLasting => breakNext('getDocument_query', ...times(isLasting ? 15 : 1, answers(429))),
    ],
    [
      'its file has no address',
      isLasting => breakNext('getDocumentsDownloadLinks_query', ...times(isLasting ? 3 : 1, lost)),
    ],
    ['its file cannot be uploaded', isLasting => failUploading(isLasting ? 3 : 1)],
    ['it cannot be written down', isLasting => failWriting('markIssued', isLasting ? 3 : 1)],
    ['it cannot be saved', isLasting => failSaving(isLasting ? 3 : 1)],
    ['its saving cannot be written down', isLasting => failWriting('markSaved', isLasting ? 3 : 1)],
  ];

  it.each(AFTER_ISSUING)('the client gets one document when %s', async (_, goWrong) => {
    const chargeId = await insertCharge();
    goWrong(false);

    await expect(issue(document(), { chargeId })).resolves.toEqual({ chargeId });

    expect(greenInvoice.documents).toHaveLength(1);
    expect((await savedDocuments()).map(({ charge_id }) => charge_id)).toEqual([chargeId]);
  });

  it.each(AFTER_ISSUING)(
    'the client gets one document when %s all the time, and it is issued again',
    async (_, goWrong) => {
      const chargeId = await insertCharge();
      goWrong(true);
      const first = await issue(document(), { chargeId });
      expect(greenInvoice.documents).toHaveLength(1);
      if (first.error) {
        expect(first.error).toMatch(/was issued, but|may have been issued/);
      }

      await issue(document(), { chargeId });

      expect(greenInvoice.documents).toHaveLength(1);
      // On the charge it was for, and nothing half saved beside it
      expect((await savedDocuments()).map(({ charge_id }) => charge_id)).toEqual([chargeId]);
      expect(
        await query(`SELECT 1 FROM ${qualifyTable('charges')} WHERE owner_id = $1`, [OWNER_ID]),
      ).toHaveLength(1);
    },
  );

  it.each([
    [
      'Green Invoice does not list what was issued there',
      () => breakNext('searchDocuments_query', lost),
      'Green Invoice did not list its documents, so it is not known what was issued there',
    ],
    [
      'Green Invoice lists the oldest documents first',
      () => {
        for (const creationDate of [1, 2]) {
          Object.assign(greenInvoice.issue({ type: '_300', currency: 'USD', client: { id: 'another' } }), { creationDate });
        }
        breakNext('searchDocuments_query', () => ({
          searchDocuments: { items: greenInvoice.documents.splice(0) },
        }));
      },
      'Green Invoice did not list its documents, so it is not known what was issued there',
    ],
    [
      'its client cannot be read',
      () => breakNext('getClient_query', lost),
      'Green Invoice did not give the details of the client',
    ],
    [
      'Green Invoice answers with an error instead of its client',
      () => breakNext('getClient_query', () => ({ getClient: { errorCode: 1 } })),
      `Green Invoice client with ID ${CLIENT_GREEN_INVOICE_ID} not found`,
    ],
    [
      'Green Invoice refuses it',
      () => breakNext('addDocument_mutation', answers(400, 'The date is too early')),
      'Green Invoice refused the document: The date is too early',
    ],
    [
      'Green Invoice is too busy for it',
      () => breakNext('addDocument_mutation', ...times(5, answers(429, 'Slow down'))),
      'Green Invoice refused the document: Slow down',
    ],
    [
      'it cannot be written down that it is sent',
      () =>
        vi
          .spyOn(DocumentIssueAttemptsProvider.prototype, 'markSent')
          .mockRejectedValueOnce(new Error('connection terminated')),
      'Error issuing document',
    ],
  ])('nothing is issued when %s, and it can be right away', async (_, goWrong, message) => {
    goWrong();
    await expect(issue()).resolves.toEqual({ error: expect.stringContaining(message) });
    expect(greenInvoice.documents).toHaveLength(0);

    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('a document that was turned away for a moment is sent again', async () => {
    breakNext('addDocument_mutation', answers(429), answers(429));

    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('a batch stops at the first document there is no answer for', async () => {
    breakNext('addDocument_mutation', ...times(3, lost));
    const names = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

    const { errors, unconfirmedCount } = await sendBatch(
      names.map(name => document({ description: name, client: clientOf({ name }) })),
    );

    expect(greenInvoice.documents).toHaveLength(0);
    expect(unconfirmedCount).toBe(3);
    expect(errors.map(error => error.slice(0, error.indexOf(',')))).toEqual([
      ...['first', 'second', 'third'].map(
        name => `${name}: Green Invoice did not confirm this document`,
      ),
      ...['fourth', 'fifth', 'sixth'].map(name => `${name}: Not sent`),
    ]);
  });
});

describe('a batch of which nothing could be done', () => {
  it('tells what was refused from what may be out, or is', async () => {
    breakNext('addDocument_mutation', answers(400, 'The date is too early'), lost, null);
    breakNext('getDocument_query', ...times(3, lost));

    const { errors, unconfirmedCount } = await sendBatch(
      ['first', 'second', 'third'].map(description => document({ description })),
    );

    expect(errors.map(error => error.slice('Client Ltd: '.length)).toSorted()).toEqual([
      expect.stringContaining('Green Invoice did not confirm this document'),
      'Green Invoice refused the document: The date is too early',
      expect.stringContaining('This document was issued, but it could not be saved here'),
    ]);
    expect(unconfirmedCount).toBe(2);
  });

  it('does not count what is refused before it is sent', async () => {
    await issue();
    await expect(sendBatch([document()])).resolves.toMatchObject({
      errors: [expect.stringContaining('already issued')],
      unconfirmedCount: 0,
    });
  });
});

describe('a document there is no answer for', () => {
  const NOT_KNOWN = { error: expect.stringContaining('may have been issued') };

  it('is not sent again until it is sure that it was not issued', async () => {
    breakNext('addDocument_mutation', lost);
    await expect(issue()).resolves.toEqual(NOT_KNOWN);
    await expect(issue()).resolves.toEqual({ error: 'This document is being issued right now' });

    for (const minutes of [2, 7]) {
      await wait(minutes);
      await expect(issue()).resolves.toEqual(NOT_KNOWN);
      await expect(checkUnconfirmed()).resolves.toMatchObject({
        saved: [],
        notIssuedCount: 0,
        unconfirmed: [expect.stringContaining('Client Ltd: Green Invoice did not confirm')],
      });
      expect(greenInvoice.documents).toHaveLength(0);
    }

    await wait(2);
    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('is saved where it belongs once it turns up', async () => {
    const chargeId = await insertCharge();
    let input!: Parameters<typeof greenInvoice.issue>[0];
    const send = vi.spyOn(greenInvoice.sdk, 'addDocument_mutation').mockImplementationOnce(
      async variables => {
        ({ input } = variables);
        return lost();
      },
    );
    await expect(issue(document(), { chargeId })).resolves.toEqual(NOT_KNOWN);

    // It was only slow
    greenInvoice.issue(input);

    await expect(checkUnconfirmed()).resolves.toEqual({
      saved: [{ id: expect.any(String), charge: { id: chargeId } }],
      notIssuedCount: 0,
      unconfirmed: [],
    });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(issue()).resolves.toEqual({ error: expect.stringContaining('already issued') });
  });

  it('can be issued after a check says that it was not', async () => {
    breakNext('addDocument_mutation', lost);
    await issue();
    await wait(11);

    await expect(checkUnconfirmed()).resolves.toEqual({
      saved: [],
      notIssuedCount: 1,
      unconfirmed: [],
    });
    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
  });

  it('stays in doubt while Green Invoice has one for the client that is not here', async () => {
    breakNext('addDocument_mutation', lost);
    await issue();
    await wait(11);
    greenInvoice.issue({
      client: { id: CLIENT_GREEN_INVOICE_ID },
      type: '_300',
      currency: 'USD',
      description: 'Worded by Green Invoice',
      income: [{ price: 1000, quantity: 1 }],
    });

    await expect(issue()).resolves.toEqual({
      error: expect.stringContaining('a newer document of this client that is not here: 50001'),
    });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('is not mistaken for one of another client', async () => {
    breakNext('addDocument_mutation', lost);
    await issue();
    await issue(document({ client: clientOf({ id: OTHER_CLIENT_ID, name: 'Other Ltd' }) }));

    await expect(checkUnconfirmed()).resolves.toMatchObject({
      saved: [],
      unconfirmed: [expect.stringContaining('Client Ltd')],
    });
  });

  it('is left to whoever is issuing it, unless they stopped before they sent it', async () => {
    // The server was restarted right after the claim
    vi.spyOn(DocumentIssueAttemptsProvider.prototype, 'markSent').mockRejectedValueOnce(
      new Error('stopped'),
    );
    vi.spyOn(DocumentIssueAttemptsProvider.prototype, 'release').mockRejectedValueOnce(
      new Error('stopped'),
    );
    await issue();

    await expect(issue()).resolves.toEqual({
      error: 'This document is being issued right now',
    });
    await wait(3);
    await expect(issue()).resolves.toEqual({ chargeId: expect.any(String) });
    expect(greenInvoice.documents).toHaveLength(1);
  });

  it('is not sent by a request that was held up until another sent it', async () => {
    let goOn!: () => void;
    const heldUp = new Promise<void>(resolve => {
      breakNext('getClient_query', async respond => {
        resolve();
        await new Promise<void>(release => (goOn = release));
        return respond();
      });
    });
    const first = issue();
    await heldUp;
    await wait(3);

    const second = await issue();
    goOn();

    expect(second).toEqual({ chargeId: expect.any(String) });
    await expect(first).resolves.toEqual({ error: 'This document is being issued right now' });
    expect(greenInvoice.documents).toHaveLength(1);
  });
});

describe('the bill of a contract', () => {
  it('is issued once for a month, whatever it was changed to', async () => {
    const contractId = await insertContract();
    await expect(billingStatus()).resolves.toEqual([1, 'TO_ISSUE']);
    await expect(issueBatch([bill(contractId, { description: 'As agreed' })])).resolves.toEqual([]);
    await expect(billingStatus()).resolves.toEqual([0, 'ISSUED']);

    for (const again of [
      bill(contractId),
      bill(contractId, { description: 'As agreed' }),
      bill(contractId, { type: 'INVOICE', date: '2026-12-05' }),
    ]) {
      await expect(issueBatch([again])).resolves.toEqual([
        'Client Ltd: The contract was already billed for this period: 50001',
      ]);
    }
    expect(greenInvoice.documents).toHaveLength(1);

    // The next month is another bill
    await expect(
      issueBatch([
        bill(contractId, {
          description: 'GraphQL Hive Pro Plan - December 2026',
          billing: { contractId, issueMonth: '2026-12-15' },
        }),
      ]),
    ).resolves.toEqual([]);
  });

  it('is issued for each of two contracts of a client that ask for the same', async () => {
    const contracts = [await insertContract(), await insertContract()];

    await expect(issueBatch(contracts.map(id => bill(id)))).resolves.toEqual([]);
    await expect(billingStatus()).resolves.toEqual([0, 'ISSUED', 'ISSUED']);
    await expect(issueBatch(contracts.map(id => bill(id)))).resolves.toHaveLength(2);
    expect(greenInvoice.documents).toHaveLength(2);
  });

  it('is pending while there is no answer, and no edited one is sent instead', async () => {
    const contractId = await insertContract();
    breakNext('addDocument_mutation', lost);
    await issueBatch([bill(contractId)]);

    await expect(billingStatus()).resolves.toEqual([1, 'PENDING']);
    await wait(2);
    await expect(
      issueBatch([bill(contractId, { description: 'Another try', remarks: 'edited' })]),
    ).resolves.toEqual([expect.stringContaining('may have been issued')]);
    expect(greenInvoice.documents).toHaveLength(0);

    await wait(9);
    await checkUnconfirmed();
    await expect(billingStatus()).resolves.toEqual([1, 'TO_ISSUE']);
  });

  it('is refused for a contract of another client', async () => {
    const contractId = await insertContract({ client_id: OTHER_CLIENT_ID });

    await expect(issue(bill(contractId))).resolves.toEqual({
      error: 'The contract this document is for is not one of this client',
    });
    await expect(issue(bill(randomUUID()))).resolves.toHaveProperty('error');
    expect(greenInvoice.documents).toHaveLength(0);
  });
});

describe('the sync with Green Invoice', () => {
  const sync = async () => {
    const { data, errors } = await execute(/* GraphQL */ `
      mutation Sync($ownerId: UUID!) {
        syncGreenInvoiceDocuments(ownerId: $ownerId) {
          id
        }
      }
    `, { ownerId: OWNER_ID });
    expect(errors).toBeUndefined();
    return (data?.syncGreenInvoiceDocuments as unknown[]).length;
  };

  it('saves what was issued here on the charge it is for, and only once', async () => {
    const chargeId = await insertCharge();
    breakNext('getDocument_query', ...times(3, lost));
    await expect(issue(document(), { chargeId })).resolves.toEqual({
      error: expect.stringContaining('was issued, but it could not be saved here'),
    });

    // Not one of those it adds by itself, on a new charge
    await expect(sync()).resolves.toBe(0);

    expect((await savedDocuments()).map(({ charge_id }) => charge_id)).toEqual([chargeId]);
  });

  it('leaves a document alone that is being issued meanwhile', async () => {
    const chargeId = await insertCharge();
    // It is out, and its answer is still on the way when the sync runs
    let synced!: Promise<number>;
    breakNext('addDocument_mutation', async respond => {
      const answer = respond();
      breakNext('searchDocuments_query', lost);
      synced = sync();
      await synced;
      return answer;
    });

    await expect(issue(document(), { chargeId })).resolves.toEqual({ chargeId });

    await expect(synced).resolves.toBe(0);
    expect((await savedDocuments()).map(({ charge_id }) => charge_id)).toEqual([chargeId]);
  });

  it('adds what was issued in Green Invoice itself', async () => {
    greenInvoice.issue({
      client: { id: CLIENT_GREEN_INVOICE_ID },
      type: '_300',
      currency: 'USD',
      income: [{ price: 7, quantity: 1 }],
    });

    await expect(sync()).resolves.toBe(1);
    await expect(sync()).resolves.toBe(0);
  });
});

describe('the documents it settles', () => {
  const LINKED = { linkType: 'LINK', type: 'RECEIPT', income: [] };
  const payment = [{ currency: 'USD', price: 1000, type: 'WIRE_TRANSFER', date: '2026-12-09' }];
  const statuses = async () => (await savedDocuments()).map(({ status }) => status);

  it('are closed in both places, also when the receipt was saved only the second time', async () => {
    const { chargeId } = await issue();
    const linkedDocumentIds = [greenInvoice.documents[0]!.id];
    const receipt = document({ ...LINKED, payment, linkedDocumentIds });
    breakNext('getDocumentsDownloadLinks_query', ...times(3, lost));
    await expect(issue(receipt)).resolves.toHaveProperty('error');
    await expect(statuses()).resolves.toEqual(['OPEN']);

    await expect(issue(receipt)).resolves.toEqual({ chargeId });

    expect(greenInvoice.documents.map(({ status }) => status)).toEqual([1, 0]);
    await expect(statuses()).resolves.toEqual(['CLOSED', 'OPEN']);
  });

  it('are closed also when they are not here', async () => {
    const { id } = greenInvoice.issue({
      client: { id: CLIENT_GREEN_INVOICE_ID },
      type: '_300',
      currency: 'USD',
      income: [{ price: 7, quantity: 1 }],
    });

    await issue(document({ ...LINKED, payment, linkedDocumentIds: [id] }));

    expect(greenInvoice.documents.map(({ status }) => status)).toEqual([1, 0]);
  });

  it('are left to Green Invoice by a credit invoice that cancels them, once', async () => {
    await issue(document({ type: 'INVOICE' }));
    const close = vi.spyOn(greenInvoice.sdk, 'closeDocument_mutation');
    const credit = document({
      type: 'CREDIT_INVOICE',
      linkType: 'CANCEL',
      linkedDocumentIds: [greenInvoice.documents[0]!.id],
    });

    await issue(credit);

    expect(close).not.toHaveBeenCalled();
    await expect(statuses()).resolves.toEqual(['CANCELLED_BY_OTHER_DOC', 'CANCELLED_BY_OTHER_DOC']);
    await expect(issue(credit)).resolves.toEqual({
      error: expect.stringContaining('already issued: 50002'),
    });
    expect(greenInvoice.documents).toHaveLength(2);
  });

  it('stay closed when a partial credit only links to them', async () => {
    await issue(document({ type: 'INVOICE' }));
    await query(
      `UPDATE ${qualifyTable('documents_issued')} SET status = 'CLOSED' WHERE owner_id = $1`,
      [OWNER_ID],
    );
    const close = vi.spyOn(greenInvoice.sdk, 'closeDocument_mutation');

    await issue(
      document({
        type: 'CREDIT_INVOICE',
        linkType: 'LINK',
        linkedDocumentIds: [greenInvoice.documents[0]!.id],
      }),
    );

    expect(close).not.toHaveBeenCalled();
    await expect(statuses()).resolves.toEqual(['CLOSED', 'OPEN']);
  });

  it('are cancelled by a credit invoice only', async () => {
    await expect(
      issue(document({ ...LINKED, payment, linkType: 'CANCEL', linkedDocumentIds: ['any'] })),
    ).resolves.toEqual({ error: expect.stringContaining('Only a credit invoice can cancel') });
    expect(greenInvoice.documents).toHaveLength(0);
  });
});
