import type { McpSession } from './session.js';
import { listCell, readResult, type Row } from './table.js';

/**
 * The tasks agents were actually given, each done the way an agent does it with the four tools.
 * Every scenario returns the answer to its task, read back out of the tools' compact text
 * (`table.ts`), so a format change that loses a value fails the run.
 *
 * Until the per-capability tools were removed, each task was also done with them and the two
 * answers compared before the costs were; that comparison is recorded in `README.md`.
 *
 * Nothing here names a business, a person or an amount: every id, date and name a scenario needs
 * is found in the data at run time (see `discover`).
 */

export interface Params {
  /** The business the session works in. */
  businessId: string;
  /** A recent month with activity, as inclusive dates. */
  month: { from: string; to: string; label: string };
  /** The twelve months that end with that month. */
  year: { from: string; to: string };
  /** The counterparty with the most documents in that year. */
  supplierId: string;
  /** A word of its name, as someone would type it. */
  supplierWord: string;
  /** One of its charges that has documents and transactions. */
  chargeId: string;
  /** Its documents, for the bulk change: id and current type. */
  documents: Array<{ id: string; type: string }>;
}

export interface Scenario {
  id: string;
  title: string;
  /** What the user asked for, in one line. */
  task: string;
  /** What an agent that has not done this before would search for. Null: no search needed. */
  intent: string | null;
  /** Changes data. Run last, and only when writes are allowed. */
  writes?: boolean;
  run(session: McpSession, params: Params): Promise<unknown>;
}

const REASONS = [
  'COUNTERPARTY',
  'DESCRIPTION',
  'DOCUMENTS',
  'TAGS',
  'TRANSACTIONS',
  'VAT',
  'TAX_CATEGORY',
  'BANK_DEPOSIT',
] as const;
const STATUSES = ['APPROVED', 'PENDING', 'UNAPPROVED'] as const;

const QUERY = 'accounter_query';
const MUTATE = 'accounter_mutate';

// ---------------------------------------------------------------------------
// The schema-native tools
// ---------------------------------------------------------------------------

/**
 * Every row of a list, across the two ways a result continues: `offset`, when the text budget cut
 * the list, and the connection's cursor, when the server has more.
 */
async function nativeRows(
  session: McpSession,
  args: Record<string, unknown>,
  rowsPath: string,
  connectionPath?: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  let after: string | undefined;
  for (;;) {
    let offset = 0;
    let hasNextPage = false;
    let cursor: string | undefined;
    for (;;) {
      const variables = { ...(args['variables'] as object | undefined), ...(after && { after }) };
      const answer = await session.call(QUERY, { ...args, variables, ...(offset && { offset }) });
      const read = readResult(answer.text);
      const page = read.tables.get(rowsPath) ?? [];
      rows.push(...page);
      if (offset === 0 && connectionPath) {
        hasNextPage = read.values.get(`${connectionPath}.pageInfo.hasNextPage`) === 'true';
        cursor = read.values.get(`${connectionPath}.pageInfo.endCursor`);
      }
      offset += page.length;
      const total = read.totals.get(rowsPath);
      if (total === undefined || offset >= total || page.length === 0) {
        break;
      }
    }
    if (!hasNextPage || !cursor) {
      return rows;
    }
    after = cursor;
  }
}

const sorted = (values: Iterable<string>): string[] => [...values].sort();
const money = (value: unknown): number => Math.round(Number(value ?? 0) * 100) / 100;
const numberAt = (values: Map<string, string>, path: string): number => Number(values.get(path));

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

export const scenarios: Scenario[] = [
  {
    id: 'which-business',
    title: 'Find out which business to work in',
    task: 'Which businesses can I act for?',
    intent: null,
    // No call: the handshake's instructions name the caller's businesses, and every call takes
    // a business by name.
    async run(session) {
      const { instructions } = await session.initialize();
      return Number(/works in (\d+) businesses/.exec(instructions)?.[1] ?? 1);
    },
  },

  {
    id: 'month-incomplete',
    title: "A month's incomplete charges, with what each one is missing",
    task: 'Before closing the month: every charge that still misses something, and what.',
    intent: 'charges of one month that are missing information, with what each one is missing',
    async run(session, { businessId, month }) {
      const rows = await nativeRows(
        session,
        {
          business: businessId,
          operation: 'chargesMissingInfo',
          variables: { fromDate: month.from, toDate: month.to, first: 200 },
        },
        'charges.edges',
        'charges',
      );
      return sorted(
        rows.map(
          row =>
            `${row['node.id']}:${sorted(listCell(row['node.validationData.missingInfo'])).join('+')}`,
        ),
      );
    },
  },

  {
    id: 'incomplete-by-reason',
    title: 'All incomplete charges, counted by reason',
    task: 'How many charges are incomplete, and how many for each reason?',
    intent: 'count the charges with missing info, per reason',
    async run(session, { businessId }) {
      const count = (alias: string, reasons: readonly string[]) =>
        `${alias}: charges(filters: { missingInfo: [${reasons.join(', ')}] }, first: 0) { totalCount }`;
      const answer = await session.call(QUERY, {
        business: businessId,
        query: `query IncompleteByReason {\n${[
          ...REASONS.map(reason => count(reason, [reason])),
          count('ANY', REASONS),
        ].join('\n')}\n}`,
      });
      const { values } = readResult(answer.text);
      return Object.fromEntries(
        [...REASONS, 'ANY'].map(key => [key, numberAt(values, `${key}.totalCount`)]),
      );
    },
  },

  {
    id: 'one-charge',
    title: 'One charge with everything attached to it',
    task: 'Show me this charge: its transactions, documents, ledger records and misc expenses.',
    intent: 'one charge with its transactions, documents and ledger records',
    async run(session, { businessId, chargeId }) {
      const answer = await session.call(QUERY, {
        business: businessId,
        operation: 'chargeDetails',
        variables: { chargeIds: [chargeId] },
      });
      const { tables } = readResult(answer.text);
      return {
        transactions: tables.get('nodes.transactions')?.length ?? 0,
        documents: tables.get('nodes.additionalDocuments')?.length ?? 0,
        ledgerRecords: tables.get('nodes.ledger.records')?.length ?? 0,
        miscExpenses: tables.get('nodes.miscExpenses')?.length ?? 0,
      };
    },
  },

  {
    id: 'resolve-name',
    title: 'Resolve a counterparty by name',
    task: 'Find the business the user named, to get the id that filters and writes need.',
    intent: 'find a business by its name',
    async run(session, { businessId, supplierWord }) {
      const answer = await session.call(QUERY, {
        business: businessId,
        operation: 'searchBusinesses',
        variables: { filters: { name: supplierWord }, limit: 50 },
      });
      const { tables } = readResult(answer.text);
      // The server also matches a business by its Hebrew name; the answer is the rows whose
      // display name holds the word, which is what the per-capability tool keeps.
      const word = supplierWord.toLowerCase();
      return sorted(
        (tables.get('allBusinesses.nodes') ?? [])
          .filter(row => (row['name'] ?? '').toLowerCase().includes(word))
          .map(row => String(row['id'])),
      );
    },
  },

  {
    id: 'vat-month',
    title: 'VAT report of a month',
    task: 'What is the VAT of the month, and which charges still block the report?',
    intent: 'VAT report for a month',
    async run(session, { businessId, month }) {
      const answer = await session.call(QUERY, {
        business: businessId,
        operation: 'vatReportSummary',
        variables: { businessId, monthDate: month.from },
      });
      const { values, tables } = readResult(answer.text);
      return {
        totalVat: money(values.get('vatReport.summary.totalVat.raw')),
        blocking: tables.get('vatReport.missingInfo')?.length ?? 0,
      };
    },
  },

  {
    id: 'ledger-balance',
    title: 'Ledger balance of a counterparty',
    task: 'What does the ledger say we owe this supplier for the year: credit, debit, balance?',
    intent: 'ledger balance of a supplier',
    async run(session, { businessId, supplierId, year }) {
      const answer = await session.call(QUERY, {
        business: businessId,
        operation: 'ledgerBalances',
        variables: {
          filters: { businessIDs: [supplierId], fromDate: year.from, toDate: year.to },
        },
      });
      const { tables } = readResult(answer.text);
      const row = tables.get(
        'businessTransactionsSumFromLedgerRecords.businessTransactionsSum',
      )?.[0];
      return {
        credit: money(row?.['credit.raw']),
        debit: money(row?.['debit.raw']),
        total: money(row?.['total.raw']),
      };
    },
  },

  {
    id: 'audit-counterparty',
    title: 'Everything booked for one counterparty',
    task: 'Review a supplier: every charge and every document of the year.',
    intent: 'all charges and all documents of one counterparty',
    async run(session, { businessId, supplierId, year }) {
      const charges = await nativeRows(
        session,
        {
          business: businessId,
          operation: 'searchCharges',
          variables: {
            filters: { byBusinesses: [supplierId], fromAnyDate: year.from, toAnyDate: year.to },
            first: 500,
          },
        },
        'charges.edges',
        'charges',
      );
      const documents = await nativeRows(
        session,
        {
          business: businessId,
          operation: 'searchDocuments',
          variables: {
            filters: { businessIDs: [supplierId], fromDate: year.from, toDate: year.to },
          },
        },
        'documentsByFilters',
      );
      return {
        charges: sorted(charges.map(row => String(row['node.id']))),
        documents: sorted(documents.map(row => String(row['id']))),
      };
    },
  },

  {
    id: 'status-counts',
    title: 'Charges of a counterparty by accountant status',
    task: 'For this supplier: how many charges are approved, pending and unapproved?',
    intent: 'how many charges of a supplier are approved, pending or unapproved by the accountant',
    async run(session, { businessId, supplierId }) {
      const answer = await session.call(QUERY, {
        business: businessId,
        query: `query StatusCounts($supplier: UUID!) {\n${STATUSES.map(
          status =>
            `${status}: charges(filters: { byBusinesses: [$supplier], accountantStatus: [${status}] }, first: 0) { totalCount }`,
        ).join('\n')}\n}`,
        variables: { supplier: supplierId },
      });
      const { values } = readResult(answer.text);
      return Object.fromEntries(
        STATUSES.map(status => [status, numberAt(values, `${status}.totalCount`)]),
      );
    },
  },

  {
    id: 'bulk-documents',
    title: 'Change many documents at once',
    task: 'Set the type of these documents (here: to the type each already has).',
    intent: 'change the type of many documents',
    writes: true,
    async run(session, { businessId, documents }) {
      const answer = await session.call(MUTATE, {
        business: businessId,
        operation: 'updateDocument',
        each: documents.map(document => ({
          documentId: document.id,
          fields: { documentType: document.type },
        })),
        atomic: true,
      });
      const rows = readResult(answer.text).tables.get('each') ?? [];
      return rows.filter(
        row => row['updateDocument.__typename'] === 'UpdateDocumentSuccessfulResult',
      ).length;
    },
  },
];

// ---------------------------------------------------------------------------
// Finding what to ask about
// ---------------------------------------------------------------------------

const jsonOf = <T>(text: string): T => JSON.parse(text.slice(text.indexOf('{'))) as T;

const monthOf = (date: string) => {
  const [year, month] = date.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const label = `${year}-${String(month).padStart(2, '0')}`;
  return { from: `${label}-01`, to: `${label}-${String(last).padStart(2, '0')}`, label };
};

/**
 * Chooses the business, the month, the counterparty, the charge and the documents the scenarios
 * are about, from the data the server holds. These calls are the benchmark's own and are not
 * counted. `BENCH_BUSINESS` (a name or an id) and `BENCH_MONTH` (`YYYY-MM`) override the choice.
 *
 * Without `BENCH_BUSINESS` it is the business with the most charges that also has a counterparty
 * with enough documents for the bulk change, or the one that comes closest.
 */
export async function discover(
  session: McpSession,
  env: Record<string, string | undefined>,
  bulkSize: number,
): Promise<Params> {
  const memberships = jsonOf<{
    userContext: { memberships: Array<{ businessId: string; businessName: string }> };
  }>(
    (await session.peek(QUERY, { business: 'all', operation: 'myBusinesses', format: 'json' }))
      .text,
  ).userContext.memberships;
  if (!memberships.length) {
    throw new Error('The connected user has no business to benchmark.');
  }

  const named = memberships.find(
    membership =>
      membership.businessId === env['BENCH_BUSINESS'] ||
      membership.businessName === env['BENCH_BUSINESS'],
  );
  if (env['BENCH_BUSINESS'] && !named) {
    throw new Error('BENCH_BUSINESS names no business of the connected user.');
  }
  if (named) {
    return paramsFor(session, named.businessId, env['BENCH_MONTH'], bulkSize);
  }

  const counted: Array<{ businessId: string; charges: number }> = [];
  for (const { businessId } of memberships) {
    const { values } = readResult(
      (
        await session.peek(QUERY, {
          business: businessId,
          query: 'query { charges(first: 0) { totalCount } }',
        })
      ).text,
    );
    counted.push({ businessId, charges: numberAt(values, 'charges.totalCount') });
  }
  let best: Params | undefined;
  let failure: unknown;
  for (const { businessId } of counted.sort((a, b) => b.charges - a.charges)) {
    try {
      const params = await paramsFor(session, businessId, env['BENCH_MONTH'], bulkSize);
      if (!best || params.documents.length > best.documents.length) {
        best = params;
      }
      if (params.documents.length >= bulkSize) {
        break;
      }
    } catch (error) {
      failure ??= error;
    }
  }
  if (!best) {
    throw failure ?? new Error('No business has data to benchmark.');
  }
  return best;
}

async function paramsFor(
  session: McpSession,
  businessId: string,
  monthLabel: string | undefined,
  bulkSize: number,
): Promise<Params> {
  let label = monthLabel;
  if (!label) {
    // The month before the newest charge: the last one that is likely to be whole.
    const newest = jsonOf<{
      charges: { edges: Array<{ node: { minEventDate?: string; minDocumentsDate?: string } }> };
    }>(
      (
        await session.peek(QUERY, {
          business: businessId,
          query:
            'query { charges(filters: { sortBy: { field: DATE, asc: false } }, first: 50) { edges { node { minEventDate minDocumentsDate } } } }',
          format: 'json',
        })
      ).text,
      // Charges without any date sort first.
    ).charges.edges.find(edge => edge.node.minEventDate ?? edge.node.minDocumentsDate)?.node;
    const date = (newest?.minEventDate ?? newest?.minDocumentsDate ?? '').slice(0, 10);
    if (!date) {
      throw new Error('The business has no charges to benchmark.');
    }
    const first = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
    first.setUTCMonth(first.getUTCMonth() - 1);
    label = first.toISOString().slice(0, 7);
  }
  const month = monthOf(`${label}-01`);
  const yearStart = new Date(`${month.from}T00:00:00Z`);
  yearStart.setUTCMonth(yearStart.getUTCMonth() - 11);
  const year = { from: yearStart.toISOString().slice(0, 10), to: month.to };

  // The counterparty with the most documents in the year, and those documents.
  const perCreditor = readResult(
    (
      await session.peek(QUERY, {
        business: businessId,
        operation: 'searchDocuments',
        variables: { filters: { fromDate: year.from, toDate: year.to } },
        reduce: {
          from: 'documentsByFilters',
          where: [
            { field: 'creditor.id', op: 'notEmpty' },
            { field: 'creditor.id', op: '!=', value: businessId },
          ],
          groupBy: ['creditor.id', 'creditor.name'],
          sort: ['-count'],
          limit: 1,
        },
      })
    ).text,
  ).tables.get('documentsByFilters')?.[0];
  const supplierId = perCreditor?.['creditor.id'];
  if (!supplierId) {
    throw new Error(`No supplier has documents between ${year.from} and ${year.to}.`);
  }
  const supplierWord =
    (perCreditor['creditor.name'] ?? '').split(/[^\p{L}\p{N}]+/u).find(word => word.length >= 4) ??
    String(perCreditor['creditor.name']).slice(0, 4);

  const documents = jsonOf<{ documentsByFilters: Array<{ id: string; documentType: string }> }>(
    (
      await session.peek(QUERY, {
        business: businessId,
        query:
          'query ($filters: DocumentsFilters!) { documentsByFilters(filters: $filters) { id documentType } }',
        variables: {
          filters: { businessIDs: [supplierId], fromDate: year.from, toDate: year.to },
        },
        format: 'json',
      })
    ).text,
  ).documentsByFilters.slice(0, bulkSize);

  const candidates = jsonOf<{
    charges: {
      edges: Array<{
        node: { id: string; metadata: { transactionsCount: number; documentsCount: number } };
      }>;
    };
  }>(
    (
      await session.peek(QUERY, {
        business: businessId,
        query:
          'query ($filters: ChargeFilter) { charges(filters: $filters, first: 100) { edges { node { id metadata { transactionsCount documentsCount } } } } }',
        variables: {
          filters: { byBusinesses: [supplierId], fromAnyDate: year.from, toAnyDate: year.to },
        },
        format: 'json',
      })
    ).text,
  ).charges.edges.map(edge => edge.node);
  const chargeId = (
    candidates.find(
      charge => charge.metadata.transactionsCount > 0 && charge.metadata.documentsCount > 0,
    ) ?? candidates[0]
  )?.id;
  if (!chargeId) {
    throw new Error('The chosen supplier has no charge in the year.');
  }

  return {
    businessId,
    month,
    year,
    supplierId,
    supplierWord,
    chargeId,
    documents: documents.map(document => ({ id: document.id, type: document.documentType })),
  };
}
