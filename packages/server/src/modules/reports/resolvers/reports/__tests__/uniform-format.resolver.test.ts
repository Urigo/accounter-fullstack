import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseA000 } from '@accounter/shaam-uniform-format-generator';
import { Currency } from '../../../../../shared/enums.js';
import { ENVIRONMENT } from '../../../../../shared/tokens.js';
import type { Environment } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../../financial-entities/providers/classification-history.provider.js';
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

type Software = Environment['software'];

/** An invented software that is registered: the export has nothing to say about it */
const REGISTERED: Software = {
  registrationNumber: '87654321',
  name: 'Example books',
  version: '2.5',
  vendorVatNumber: '000000034',
  vendorName: 'Example vendor',
};

type Books = {
  owner:
    | {
        id: string;
        name: string;
        vat_number: string | null;
        company_tax_id?: string | null;
        tax_nikuim_pinkas_number?: string | null;
      }
    | undefined;
  /** The address of the owner in the books */
  address: {
    address?: string | null;
    address_hebrew?: string | null;
    city?: string | null;
    zip_code?: string | null;
  };
  software: Software;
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
    address: {},
    software: REGISTERED,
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
    [ENVIRONMENT, { software: books.software }],
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: Currency.Ils,
          defaultTaxCategoryId: 'default',
          general: { taxCategories: { retainedEarningsTaxCategoryId: books.retainedEarnings } },
        }),
      },
    ],
    [
      LedgerProvider,
      {
        getLedgerRecordsByEntities: async (filters: {
          fromDate?: string;
          toDate?: string;
          entityIds?: string[];
        }) =>
          books.records.filter(
            ({ invoice_date, credit_entity1, debit_entity1 }) =>
              (!filters.fromDate || invoice_date >= filters.fromDate) &&
              (!filters.toDate || invoice_date <= filters.toDate) &&
              (!filters.entityIds ||
                filters.entityIds.includes(credit_entity1) ||
                filters.entityIds.includes(debit_entity1)),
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
          load: async (id: string) => (id === 'owner' ? { id, ...books.address } : undefined),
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
    const books = goodBooks();
    books.owner!.name = 'חברה לדוגמה בע"מ';
    books.accounts.supplier.name = 'ספק לדוגמה';
    books.accounts.vat = { name: 'מע"מ', sort_code: 400 };
    books.sortCodes[400] = 'מוסדות';
    const foreign = {
      currency: 'USD',
      credit_foreign_amount1: '30' as never,
      debit_foreign_amount1: '30' as never,
    };
    const split = {
      description: 'חשבונית לדוגמה',
      debit_entity2: 'vat' as never,
      debit_local_amount2: '17' as never,
    };
    books.records.push(
      { ...record('2024-07-01', 'supplier', 'expense', 100), ...foreign },
      { ...record('2025-07-01', 'supplier', 'expense', 110), ...foreign },
      { ...record('2025-08-01', 'supplier', 'expense', 117, 100), ...split },
    );
    const files = await exportOf(books);
    // the random id of the files and the time they were made
    const id = files.ini.slice(33, 48);
    const ini = `${files.ini.slice(0, 382)}${'#'.repeat(12)}${files.ini.slice(394)}`;
    const text = `${ini}${files.bkmvdata}`.replaceAll(id, '#'.repeat(15));
    expect(text.split('\r\n').map(line => line.replaceAll('  ', '_'))).toMatchSnapshot();
    expect(files.warnings).toEqual([]);
  });
});

describe('uniformFormat: the id of the files', () => {
  it('is the same in both files of an export, and new in every export', async () => {
    const ids = [];
    for (const { ini, bkmvdata } of [await exportOf(goodBooks()), await exportOf(goodBooks())]) {
      const id = ini.slice(33, 48);
      expect(id).toMatch(/^\d{15}$/);
      const lines = bkmvdata.split('\r\n').filter(Boolean);
      expect(lines[0].slice(22, 37)).toBe(id);
      expect(lines.at(-1)!.slice(22, 37)).toBe(id);
      ids.push(id);
    }
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe('uniformFormat: the tax number of the business', () => {
  it.each([
    ['00-000001-8', '000000018'],
    ['000 000 018', '000000018'],
    // shorter ones are padded, as they always were
    ['18', '000000018'],
  ])('writes %s as %s', async (stored, written) => {
    const books = goodBooks();
    books.owner!.vat_number = stored;
    const { bkmvdata, ini } = await exportOf(books);
    expect(bkmvdata.slice(13, 22)).toBe(written);
    expect(ini.slice(24, 33)).toBe(written);
  });
});

/** The header of the files: the first line of INI.TXT */
const headerOf = ({ ini }: Files) => parseA000(ini.split('\r\n')[0]);

describe('uniformFormat: the software in the header', () => {
  const NOT_REGISTERED =
    'The software is not registered with the Israeli Tax Authority as bookkeeping software, so these files are not official files to hand in. Its registration number is written in them as zeros';

  it('names the software the server is set to, and does not warn when it is registered', async () => {
    const files = await exportOf(goodBooks());
    expect(headerOf(files)).toMatchObject({
      softwareRegNumber: '87654321',
      softwareName: 'Example books',
      softwareVersion: '2.5',
      vendorVatId: '34',
      vendorName: 'Example vendor',
    });
    expect(files.warnings).toEqual([]);
  });

  it('writes zeros and warns, but gives the files, with no registration number', async () => {
    const books = goodBooks();
    books.software = {
      registrationNumber: undefined,
      name: 'Accounter',
      version: 'unknown',
      vendorVatNumber: undefined,
      vendorName: 'Accounter',
    };
    const files = await exportOf(books);
    expect(files.ini.slice(56, 64)).toBe('0'.repeat(8));
    expect(files.ini.slice(104, 113)).toBe('0'.repeat(9));
    expect(headerOf(files)).toMatchObject({
      softwareName: 'Accounter',
      softwareVersion: 'unknown',
      vendorName: 'Accounter',
    });
    expect(files.warnings).toEqual([NOT_REGISTERED]);
  });

  it('warns also when only the vendor is known, before the other warnings', async () => {
    const books = goodBooks();
    books.software = { ...REGISTERED, registrationNumber: undefined };
    const files = await exportOf({ ...books, records: [] });
    expect(headerOf(files).vendorVatId).toBe('34');
    expect(files.warnings).toEqual([
      NOT_REGISTERED,
      expect.stringContaining('The business has no ledger records in the period'),
    ]);
  });
});

describe('uniformFormat: the business in the header', () => {
  async function headerWith(owner: Partial<NonNullable<Books['owner']>>, address = {}) {
    const books = goodBooks();
    Object.assign(books.owner!, owner);
    books.address = address;
    return headerOf(await exportOf(books));
  }

  it('writes the address, the company number and the withholding file', async () => {
    const header = await headerWith(
      { vat_number: '51-000000-8', company_tax_id: '900000001' },
      {
        address: 'Example 12',
        address_hebrew: 'רחוב הדוגמה 12',
        city: 'עיר לדוגמה',
        zip_code: '1234567',
      },
    );
    expect(header).toMatchObject({
      vatId: '510000008',
      companyRegId: '510000008',
      withholdingFileNum: '900000001',
      // one text in the books: it is not split into a street and a house number
      businessStreet: 'רחוב הדוגמה 12',
      businessHouseNum: '',
      businessCity: 'עיר לדוגמה',
      businessZip: '1234567',
    });
  });

  it('leaves out what the books do not hold, and does not refuse the export for it', async () => {
    expect(await headerWith({})).toMatchObject({
      companyRegId: '',
      withholdingFileNum: '',
      businessStreet: '',
      businessHouseNum: '',
      businessCity: '',
      businessZip: '',
    });
  });

  it.each([
    ['a person or a licensed dealer', '000000018'],
    ['a partnership', '540000005'],
    ['a non-profit', '580000003'],
    ['a cooperative society', '570000005'],
  ])('writes no number at the Registrar of Companies for %s', async (_, vat_number) => {
    expect((await headerWith({ vat_number })).companyRegId).toBe('');
  });

  it("does not take the business's own number for its withholding file", async () => {
    const header = await headerWith({ vat_number: '51-000000-8', company_tax_id: '510000008' });
    expect(header.withholdingFileNum).toBe('');
  });

  it('keeps a name with a line break in one line', async () => {
    const books = goodBooks();
    books.owner!.name = 'Example\r\nLtd';
    const files = await exportOf(books);
    expect(headerOf(files).businessName).toBe('Example Ltd');
  });

  it('cuts a text to its field, keeps it on one line, and never cuts a zip code', async () => {
    const header = await headerWith(
      {},
      { address: `First line\r\n${'x'.repeat(60)}`, city: 'y'.repeat(40), zip_code: '123456789' },
    );
    expect(header).toMatchObject({
      businessStreet: `First line ${'x'.repeat(39)}`,
      businessCity: 'y'.repeat(30),
      businessZip: '',
    });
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

  it('the default tax category, by the charges posted to it and not by its sort code', async () => {
    const books = goodBooks();
    books.accounts.default = { name: 'Default category', sort_code: null };
    const [first, second] = [
      record('2024-06-01', 'supplier', 'default', 40),
      record('2025-06-01', 'supplier', 'default', 60),
    ];
    // two records of one charge count once
    const sameCharge = {
      ...record('2025-06-02', 'supplier', 'default', 5),
      charge_id: second.charge_id,
    };
    books.records.push(first, second, sameCharge);
    // 2030 has no record of it, and opens with its balance
    for (const [year, charges] of [
      [2024, 1],
      [2025, 2],
      [2030, 2],
    ]) {
      const refusal = await refusalOf(books, year);
      expect(refusal.code).toBe('UNIFORM_FORMAT_MISSING_DETAILS');
      expect(refusal.problems).toEqual([
        `Account "Default category" (default) is the default tax category, which holds the ledger records of charges with no tax category. Choose a tax category for each of these charges and regenerate its ledger. Charges that use it up to the end of the period: ${charges}. All its charges are listed in /tax-categories/default?tab=charges`,
      ]);
    }
  });

  it('nothing, when the default tax category has a sort code', async () => {
    const books = goodBooks();
    books.accounts.default = { name: 'Default category', sort_code: 940 };
    books.records.push(record('2025-06-01', 'supplier', 'default', 60));
    await expect(exportOf(books)).resolves.toMatchObject({ warnings: [] });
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
      expect.stringMatching(
        /^Account supplier is in the ledger and is not one of the accounts of the business.* Charges that use it: 2, the first is \/charges\/charge-2$/,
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

  it.each(['ABC', '00-000001', '0000000182', '00000001.8'])(
    'a tax number of the business that is not nine digits (%s)',
    async vatNumber => {
      const books = goodBooks();
      books.owner!.vat_number = vatNumber;
      expect((await refusalOf(books)).problems).toEqual([
        `The tax number of the business is "${vatNumber}", and a tax number is 9 digits. Correct it on the page of the business`,
      ]);
    },
  );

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

  it('warns about a number the files cut to nine digits', async () => {
    const files = await exportOf(withNumber('0000000261', 'GBR'));
    expect(taxNumberIn(files, 'supplier')).toBe('000000026');
    expect(files.warnings).toEqual([
      'The tax number of account "Example supplier" (supplier) is "0000000261", and the files hold only its first 9 digits',
    ]);
  });

  // no mark but a dash or a space is dropped: the first would become another number
  it.each(['00000002.6', '00-000,0*026', 'ABC123', '00-0000002-66', '00-26', '-'])('refuses %s for an Israeli business', async number => {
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
