import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../shared/enums.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { AdminBusinessesProvider } from '../../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../../ledger/providers/ledger.provider.js';
import { SortCodesProvider } from '../../../../sort-codes/providers/sort-codes.provider.js';
import { reportsResolvers } from '../../reports.resolver.js';

/*
 * The uniformFormat query from the books to its answer: the files, or an error that says what to
 * fix. Yoga masks an error that is not a GraphQLError as "Unexpected error.", so every refusal has
 * to be one. All data is invented.
 */

type Books = {
  owner: { id: string; name: string; vat_number: string | null } | undefined;
  retainedEarnings: string | null;
  accounts: Record<string, { name: string; sort_code: number | null }>;
  sortCodes: Record<number, string>;
  businesses: Record<string, { vat_number: string | null; country: string }>;
  records: ReturnType<typeof record>[];
};

let recordCount = 0;
function record(date: string, credit: string, debit: string, amount: number, debitAmount = amount) {
  recordCount += 1;
  return {
    id: `00000000-0000-4000-8000-${String(recordCount).padStart(12, '0')}`,
    charge_id: `charge-${recordCount}`,
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    debit_entity1: debit,
    debit_entity2: null,
    debit_local_amount1: String(debitAmount),
    debit_local_amount2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    currency: 'ILS',
    invoice_date: date,
    value_date: date,
    created_at: new Date('2025-06-01T10:00:00Z'),
    description: 'Invented record',
    reference1: null,
  };
}

/** Books of two years that the export accepts; each test breaks one thing in them */
function goodBooks(): Books {
  recordCount = 0;
  return {
    owner: { id: 'owner', name: 'Example Ltd', vat_number: '000000018' },
    retainedEarnings: 'retained',
    accounts: {
      bank: { name: 'Example bank', sort_code: 100 },
      supplier: { name: 'Example supplier', sort_code: 200 },
      retained: { name: 'Retained earnings', sort_code: 760 },
      revenue: { name: 'Sales', sort_code: 800 },
      expense: { name: 'Office', sort_code: 940 },
    },
    sortCodes: { 100: 'Cash', 200: 'Suppliers', 760: 'Equity', 800: 'Income', 940: 'Expenses' },
    businesses: {
      bank: { vat_number: null, country: 'ISR' },
      supplier: { vat_number: '000000026', country: 'ISR' },
    },
    records: [
      record('2024-03-01', 'revenue', 'bank', 1000),
      record('2024-05-01', 'supplier', 'expense', 300),
      record('2025-03-01', 'revenue', 'bank', 500.5),
      record('2025-05-01', 'supplier', 'expense', 200),
    ],
  };
}

function contextOf(books: Books) {
  const accounts = Object.entries(books.accounts).map(([id, account]) => ({ id, ...account }));
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: Currency.Ils,
          general: { taxCategories: { retainedEarningsTaxCategoryId: books.retainedEarnings } },
        }),
      },
    ],
    [
      LedgerProvider,
      {
        getLedgerRecordsByEntities: async (dates: { fromDate?: string; toDate?: string }) =>
          books.records.filter(
            ({ invoice_date }) =>
              (!dates.fromDate || invoice_date >= dates.fromDate) &&
              (!dates.toDate || invoice_date <= dates.toDate),
          ),
        getLedgerRecordsByChargesIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => books.records.filter(({ charge_id }) => charge_id === id)),
        },
      },
    ],
    [
      FinancialEntitiesProvider,
      {
        getAllFinancialEntities: async () => accounts,
        getFinancialEntityByIdLoader: { loadMany: async () => [] },
      },
    ],
    [AdminBusinessesProvider, { getAdminBusinessByIdLoader: { load: async () => books.owner } }],
    [
      SortCodesProvider,
      {
        getSortCodesByOwnerIdLoader: {
          load: async () =>
            Object.entries(books.sortCodes).map(([key, name]) => ({ key: Number(key), name })),
        },
      },
    ],
    [
      BusinessesProvider,
      {
        getBusinessByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => (books.businesses[id] ? { id, ...books.businesses[id] } : undefined)),
        },
      },
    ],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) }, providers };
}

type Files = { ini: string; bkmvdata: string; warnings: string[] };

async function exportOf(books: Books, year = 2025, context = contextOf(books)): Promise<Files> {
  const resolver = reportsResolvers.Query!.uniformFormat as unknown as (
    ...args: unknown[]
  ) => Promise<Files>;
  return resolver({}, { fromDate: `${year}-01-01`, toDate: `${year}-12-31` }, context, {});
}

async function refusalOf(books: Books, year?: number, context = contextOf(books)) {
  const error = await exportOf(books, year, context).then(
    () => {
      throw new Error('expected the export to be refused');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(GraphQLError);
  const { message, extensions } = error as GraphQLError;
  return { message, code: extensions.code, problems: extensions.problems as string[] | undefined };
}

/** The tax number (field 1419) of an account, from its B110 line */
const taxNumberIn = ({ bkmvdata }: Files, account: string) =>
  bkmvdata
    .split('\r\n')
    .find(line => line.startsWith('B110') && line.slice(22, 37).trim() === account)
    ?.slice(326, 335);

describe('uniformFormat: books it accepts', () => {
  it('writes the files it always wrote', async () => {
    const files = await exportOf(goodBooks());
    // the random id of the files and the time they were made
    const id = files.ini.slice(33, 48);
    const ini = `${files.ini.slice(0, 382)}${'#'.repeat(12)}${files.ini.slice(394)}`;
    const text = `${ini}${files.bkmvdata}`.replaceAll(id, '#'.repeat(15));
    expect(text.split('\r\n').map(line => line.replaceAll('  ', '_'))).toMatchSnapshot();
    expect(files.warnings).toEqual([]);
  });
});

describe('uniformFormat: what is missing refuses the export by name', () => {
  it('an account with no sort code, in every year it is in the books', async () => {
    const books = goodBooks();
    books.accounts.supplier.sort_code = null;
    // 2024 and 2025 have its records; in 2030 it has only an opening balance
    for (const year of [2024, 2025, 2030]) {
      const refusal = await refusalOf(books, year);
      expect(refusal.code).toBe('UNIFORM_FORMAT_MISSING_DETAILS');
      expect(refusal.problems).toEqual([
        'Account "Example supplier" (supplier) has no sort code. Choose one for it',
      ]);
      expect(refusal.message).toContain('"Example supplier" (supplier) has no sort code');
    }
  });

  it('a sort code with no name, once', async () => {
    const books = goodBooks();
    books.sortCodes[100] = '';
    books.accounts.supplier.sort_code = 100;
    expect((await refusalOf(books)).problems).toEqual([
      'Sort code 100 of account "Example bank" (bank) has no name in the sort codes of the business. Give it one',
    ]);
  });

  it('an account that is not one of the business', async () => {
    const books = goodBooks();
    delete books.accounts.supplier;
    expect((await refusalOf(books)).problems).toEqual([
      expect.stringContaining(
        'Account supplier is in the ledger and is not one of the accounts of the business',
      ),
    ]);
  });

  it('the retained earnings account, from the second year of the books on', async () => {
    const books = goodBooks();
    books.retainedEarnings = null;
    await expect(exportOf(books, 2024)).resolves.toMatchObject({ warnings: [] });
    for (const year of [2025, 2030]) {
      const { problems } = await refusalOf(books, year);
      expect(problems).toEqual([
        expect.stringContaining('no retained earnings account is set to carry it'),
      ]);
    }
  });

  it.each([null, ''])('the tax number of the business (%j)', async vatNumber => {
    const books = goodBooks();
    books.owner!.vat_number = vatNumber;
    expect((await refusalOf(books)).problems).toEqual([
      'The business has no tax number. Set it on the page of the business',
    ]);
  });

  it('the name of the business', async () => {
    const books = goodBooks();
    books.owner!.name = '';
    expect((await refusalOf(books)).problems).toEqual([
      'The business has no name. Set it on the page of the business',
    ]);
  });

  it('a field the format validation does not accept, with the record it is in', async () => {
    const books = goodBooks();
    // a numeric column of Postgres can hold NaN
    const broken = { currency: 'USD', credit_foreign_amount1: 'NaN' as never };
    books.records.push({ ...record('2025-06-01', 'supplier', 'expense', 10), ...broken });
    const { code, problems } = await refusalOf(books);
    expect(code).toBe('UNIFORM_FORMAT_MISSING_DETAILS');
    expect(problems?.[0]).toMatch(
      /^The format does not accept the field journalEntries\.\d+\.foreignCurrencyAmount of c1-00000000-0000-4000-8000-000000000005: /,
    );
  });

  it('everything at once, with what the ledger has to fix', async () => {
    const books = goodBooks();
    books.owner!.vat_number = null;
    books.retainedEarnings = null;
    books.accounts.supplier.sort_code = null;
    books.records.push(record('2025-06-01', 'supplier', 'expense', 10, 9));
    const { code, problems, message } = await refusalOf(books);
    expect(code).toBe('UNIFORM_FORMAT_MISSING_DETAILS');
    expect(problems).toHaveLength(4);
    expect(problems?.at(-1)).toContain('does not balance: debit 9.00, credit 10.00');
    expect(message.split('\n')[0]).toContain('Problems to fix first: 4');
  });

  it('keeps the code of a ledger that does not balance when nothing else is wrong', async () => {
    const books = goodBooks();
    books.records.push(record('2025-06-01', 'supplier', 'expense', 10, 9));
    expect((await refusalOf(books)).code).toBe('UNIFORM_FORMAT_NOT_BALANCED');
  });
});

describe('uniformFormat: the tax number of a customer or supplier', () => {
  const withNumber = (vat_number: string, country: string) => {
    const books = goodBooks();
    books.businesses.supplier = { vat_number, country };
    return books;
  };

  it('drops the dashes of an Israeli number', async () => {
    const files = await exportOf(withNumber('00-000002-6', 'ISR'));
    expect(taxNumberIn(files, 'supplier')).toBe('000000026');
    expect(files.warnings).toEqual([]);
  });

  it.each(['ABC123', '00-0000002-66'])('refuses %s for an Israeli business', async number => {
    const { problems } = await refusalOf(withNumber(number, 'ISR'));
    expect(problems).toEqual([
      expect.stringContaining(
        `The tax number of account "Example supplier" (supplier) is "${number}"`,
      ),
    ]);
  });

  // the second one is nine digits without its dash, and still not an Israeli number
  it.each(['GB000000000', '00-0000000'])(
    'leaves the foreign number %s out, with a warning',
    async number => {
      const files = await exportOf(withNumber(number, 'GBR'));
      expect(taxNumberIn(files, 'supplier')).toBe(' '.repeat(9));
      expect(files.warnings).toEqual([
        expect.stringContaining(
          `The tax number of account "Example supplier" (supplier) is left empty in the files: "${number}"`,
        ),
      ]);
    },
  );
});

describe('uniformFormat: a period with no ledger records', () => {
  const NO_RECORDS = 'The business has no ledger records in the period';
  const types = ({ bkmvdata }: Files) =>
    bkmvdata
      .split('\r\n')
      .filter(Boolean)
      .map(line => line.slice(0, 4));

  it('gives the opening balances and says so', async () => {
    const files = await exportOf(goodBooks(), 2030);
    expect(types(files)).toEqual(['A100', 'B110', 'B110', 'B110', 'Z900']);
    expect(files.warnings).toEqual([expect.stringContaining(NO_RECORDS)]);
  });

  it('says so with no books at all', async () => {
    const files = await exportOf({ ...goodBooks(), records: [] });
    expect(types(files)).toEqual(['A100', 'Z900']);
    expect(files.warnings).toEqual([expect.stringContaining(NO_RECORDS)]);
  });
});

describe('uniformFormat: a fault of the server', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says which step failed, and leaves the detail to the log', async () => {
    const written = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const books = goodBooks();
    const context = contextOf(books);
    context.providers.set(SortCodesProvider, {
      getSortCodesByOwnerIdLoader: {
        load: async () => {
          throw new Error('relation "secret_table" does not exist');
        },
      },
    });
    const { message, code } = await refusalOf(books, 2025, context);
    expect(code).toBe('UNIFORM_FORMAT_FAILED');
    expect(message).toContain('because reading the accounts failed');
    expect(message).not.toContain('secret_table');
    expect(written.mock.calls.map(([line]) => String(line)).join('')).toContain('secret_table');
  });

  it('passes on an error that is written for the user', async () => {
    const books = goodBooks();
    const context = contextOf(books);
    context.providers.set(AdminContextProvider, {
      getVerifiedAdminContext: async () => {
        throw new GraphQLError('Admin context not found for the authenticated user.');
      },
    });
    expect((await refusalOf(books, 2025, context)).message).toBe(
      'Admin context not found for the authenticated user.',
    );
  });
});
