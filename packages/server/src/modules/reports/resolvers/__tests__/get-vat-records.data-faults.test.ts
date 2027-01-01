import type { Injector } from 'graphql-modules';
import { Kind, type DocumentNode } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { DocumentType } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DepreciationProvider } from '../../../depreciation/providers/depreciation.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { FilesProvider } from '../../../documents/providers/files.provider.js';
import { ExchangeRateNotAvailableError } from '../../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { VatProvider } from '../../../vat/providers/vat.provider.js';
import vatReportTypeDefs from '../../typeDefs/vat-report.graphql.js';
import { getPcn874VatRecords } from '../../helpers/pcn.helper.js';
import { getVatRecords } from '../get-vat-records.resolver.js';

/**
 * One document with a data problem must not take the month's VAT report down, and must not leave
 * the report without saying so (#4978, #4979). Unlike `get-vat-records.resolver.test.ts`, the tax
 * adjustment here is the real one: these cases are about what it does with one bad document.
 */

vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeBusinesses: vi.fn(async () => ({ allBusinessIds: [] })),
  getChargeTransactionsMeta: vi.fn(async () => ({ transactionsMinEventDate: '2025-03-05' })),
  getChargeDocumentsMeta: vi.fn(async () => ({ documentsMinDate: '2025-03-05' })),
}));

vi.mock('../../../charges/helpers/validate.helper.js', () => ({
  validateCharge: vi.fn(async () => ({ isValid: true })),
}));

const OWNER_ID = 'owner-1';
const SUPPLIER_ID = 'supplier-1';
const CUSTOMER_ID = 'customer-1';
const MARCH_2025 = '2025-03-01' as TimelessDateString;
/** A date the VAT rate table has no row on or before. */
const DATE_WITHOUT_VAT_RATE = '2025-03-02' as TimelessDateString;

type TestDocument = ReturnType<typeof expenseInvoice>;

function expenseInvoice(id: string, date: TimelessDateString = '2025-03-10' as TimelessDateString) {
  return {
    id,
    charge_id: `charge-${id}`,
    owner_id: OWNER_ID,
    creditor_id: SUPPLIER_ID as string,
    debtor_id: OWNER_ID as string,
    type: DocumentType.Invoice,
    vat_amount: 18 as number | null,
    total_amount: 118 as number | null,
    no_vat_amount: null,
    currency_code: 'ILS' as string | null,
    date: date as TimelessDateString | null,
    vat_report_date_override: null as TimelessDateString | null,
    exchange_rate_override: null,
    serial_number: id,
    file_id: `file-${id}`,
    image_url: `picture-${id}`,
    allocation_number: null,
  };
}

function incomeInvoice(id: string): TestDocument {
  return { ...expenseInvoice(id), creditor_id: OWNER_ID, debtor_id: CUSTOMER_ID };
}

function createInjector(
  documents: TestDocument[],
  {
    propertyChargeIds = [],
    missingChargeIds = [],
    getExchangeRates = async () => 1,
  }: {
    propertyChargeIds?: string[];
    missingChargeIds?: string[];
    getExchangeRates?: () => Promise<number>;
  } = {},
) {
  const charges = documents
    .filter(doc => !missingChargeIds.includes(doc.charge_id))
    .map(doc => ({
    id: doc.charge_id,
    user_description: null,
    is_property: propertyChargeIds.includes(doc.charge_id),
    accountant_status: 'UNAPPROVED',
  }));
  const business = (id: string) => ({
    id,
    country: 'ISR',
    vat_number: '510000011',
    pcn874_record_type_override: null,
  });

  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: vi.fn().mockResolvedValue({
          defaultLocalCurrency: 'ILS',
          locality: 'ISR',
          authorities: { vatReportExcludedBusinessNames: [] },
        }),
      },
    ],
    [DocumentsProvider, { getDocumentsByFilters: vi.fn().mockResolvedValue(documents) }],
    [
      FilesProvider,
      {
        addressOf: (
          { fileId, ownerId, recorded }: Parameters<FilesProvider['addressOf']>[0],
          page: number,
        ) => `page ${page} of ${fileId} of ${ownerId}, or ${recorded}`,
      },
    ],
    [
      BusinessesProvider,
      { getAllBusinesses: vi.fn().mockResolvedValue([business(SUPPLIER_ID), business(CUSTOMER_ID)]) },
    ],
    [
      ChargesProvider,
      {
        // The second call asks for the charges of documents the first did not return.
        getChargesByFilters: vi.fn().mockResolvedValueOnce(charges).mockResolvedValue([]),
      },
    ],
    [
      BusinessTripsProvider,
      { getBusinessTripsByChargeIdLoader: { load: vi.fn().mockResolvedValue(null) } },
    ],
    [
      DepreciationProvider,
      // No charge has depreciation records.
      { getDepreciationRecordsByChargeIdLoader: { load: vi.fn().mockResolvedValue([]) } },
    ],
    [ExchangeProvider, { getExchangeRates: vi.fn(getExchangeRates) }],
    [
      VatProvider,
      {
        getVatValueByDateLoader: {
          load: vi.fn(async (date: string) => (date === DATE_WITHOUT_VAT_RATE ? null : 0.18)),
        },
      },
    ],
  ]);

  return {
    get: vi.fn((token: unknown) => {
      if (!providers.has(token)) {
        throw new Error(`Unexpected injector token: ${String(token)}`);
      }
      return providers.get(token);
    }),
  } as unknown as Injector;
}

const filters = { monthDate: MARCH_2025, financialEntityId: OWNER_ID };
const documentIds = (records: Array<{ documentId: string }>) =>
  records.map(record => record.documentId).sort();

describe('VAT report record', () => {
  it("shows the first page of the document's file", async () => {
    const report = await getVatRecords({ filters }, createInjector([expenseInvoice('good')]));
    expect(report.expenses).toMatchObject([
      { documentUrl: `page 1 of file-good of ${OWNER_ID}, or picture-good` },
    ]);
  });
});

describe('VAT report with one document that cannot be computed (#4979)', () => {
  it('still reports the month when one document is dated where no VAT rate exists', async () => {
    const injector = createInjector([
      expenseInvoice('good'),
      expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
    ]);

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.expenses)).toEqual(['good']);
    expect(report.incompleteDocuments.map(document => document.documentId)).toEqual(['no-rate']);
    expect(report.missingInfo.map(charge => charge.id)).toEqual(['charge-no-rate']);
  });

  it('still reports the month when a property charge has no depreciation records', async () => {
    const injector = createInjector([expenseInvoice('good'), expenseInvoice('property')], {
      propertyChargeIds: ['charge-property'],
    });

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.expenses)).toEqual(['good']);
    expect(report.incompleteDocuments.map(document => document.documentId)).toEqual(['property']);
    expect(report.missingInfo.map(charge => charge.id)).toEqual(['charge-property']);
  });

  it('lists such a document for the callers that must refuse the month, without the charge lists', async () => {
    const injector = createInjector([
      expenseInvoice('good'),
      expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
    ]);

    // PCN874, the monthly VAT ledger and the VAT suggestions read `incompleteDocuments` to refuse.
    const report = await getVatRecords({ filters }, injector, { includeChargeBuckets: false });

    expect(report.incompleteDocuments.map(document => document.documentId)).toEqual(['no-rate']);
  });

  it('lists the charge of such a document when only the charge lists are asked for', async () => {
    const injector = createInjector([
      expenseInvoice('good'),
      expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
    ]);

    // The screen asks for `missingInfo` on its own, with no records (`includeRecords: false`).
    const report = await getVatRecords({ filters }, injector, { includeRecords: false });

    expect(report.missingInfo.map(charge => charge.id)).toEqual(['charge-no-rate']);
  });
});

describe('VAT report says which documents its totals leave out (#4978)', () => {
  const fieldsOf = (document: DocumentNode, typeName: string): string[] =>
    document.definitions.flatMap(definition =>
      (definition.kind === Kind.OBJECT_TYPE_DEFINITION ||
        definition.kind === Kind.OBJECT_TYPE_EXTENSION) &&
      definition.name.value === typeName
        ? (definition.fields ?? []).map(field => field.name.value)
        : [],
    );

  it('exposes the documents left out of income and expenses on VatReportResult', () => {
    // `getVatRecords` already collects them; today nothing in the schema lets the screen, or an
    // agent reading `summary`, learn that the totals are partial.
    expect(fieldsOf(vatReportTypeDefs, 'VatReportResult')).toContain('incompleteDocuments');
  });
});

describe('VAT report covers the whole month when it checks its documents', () => {
  it('finds an incomplete purchase document when only income is asked for', async () => {
    const injector = createInjector([
      incomeInvoice('sale'),
      expenseInvoice('good'),
      { ...expenseInvoice('no-currency'), currency_code: null },
      expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
    ]);

    const report = await getVatRecords(
      { filters: { ...filters, chargesType: 'INCOME' } },
      injector,
    );

    // The lists follow the filter; `summary` and the PCN874 file cover the month, and so does this.
    expect(documentIds(report.income)).toEqual(['sale']);
    expect(report.expenses).toEqual([]);
    expect(
      report.incompleteDocuments.map(document => document.documentId).sort(),
    ).toEqual(['no-currency', 'no-rate']);
    expect(report.missingInfo.map(charge => charge.id).sort()).toEqual([
      'charge-no-currency',
      'charge-no-rate',
    ]);
  });

  it('says why each document was set aside', async () => {
    const injector = createInjector(
      [
        { ...expenseInvoice('no-amount'), total_amount: null },
        expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
        expenseInvoice('property'),
      ],
      { propertyChargeIds: ['charge-property'] },
    );

    const report = await getVatRecords({ filters }, injector);

    expect(
      report.incompleteDocuments.toSorted((a, b) => a.documentId.localeCompare(b.documentId)),
    ).toEqual([
      { documentId: 'no-amount', chargeId: 'charge-no-amount', missingFields: ['amount'] },
      {
        documentId: 'no-rate',
        chargeId: 'charge-no-rate',
        missingFields: [],
        problem: 'NO_VAT_RATE',
      },
      {
        documentId: 'property',
        chargeId: 'charge-property',
        missingFields: [],
        problem: 'PROPERTY_WITHOUT_DEPRECIATION',
      },
    ]);
  });

  it('refuses the PCN874 records of such a month and names the document and the reason', async () => {
    const injector = createInjector([
      expenseInvoice('good'),
      expenseInvoice('no-rate', DATE_WITHOUT_VAT_RATE),
    ]);

    await expect(getPcn874VatRecords(injector, OWNER_ID, MARCH_2025)).rejects.toThrow(
      'Cannot build the PCN874 records for 2025-03-01: document ID=no-rate (charge ID=charge-no-rate) has no VAT rate for its date',
    );
  });

  it('still fails on an error that is not about one document', async () => {
    const injector = createInjector([expenseInvoice('good')], {
      getExchangeRates: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    await expect(getVatRecords({ filters }, injector)).rejects.toThrow('connection lost');
  });
});

describe('VAT report, other single-document faults', () => {
  it('still reports the month when a document is attached to a charge that is not found', async () => {
    const stray = { ...expenseInvoice('stray'), charge_id: 'charge-of-another-owner' };
    const injector = createInjector([expenseInvoice('good'), stray], {
      missingChargeIds: ['charge-of-another-owner'],
    });

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.expenses)).toEqual(['good']);
    expect(report.incompleteDocuments).toEqual([
      {
        documentId: 'stray',
        chargeId: 'charge-of-another-owner',
        missingFields: [],
        problem: 'CHARGE_NOT_FOUND',
      },
    ]);
  });

  it('still reports the month when a document names neither side as the owner', async () => {
    const thirdParty = { ...expenseInvoice('third-party'), debtor_id: CUSTOMER_ID };
    const injector = createInjector([expenseInvoice('good'), thirdParty]);

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.expenses)).toEqual(['good']);
    expect(report.incompleteDocuments.map(document => document.documentId)).toEqual([
      'third-party',
    ]);
  });

  it('still reports the month when one document has no exchange rate for its date', async () => {
    const foreign = { ...expenseInvoice('no-fx'), currency_code: 'USD' };
    const injector = createInjector([expenseInvoice('good'), foreign], {
      getExchangeRates: vi
        .fn()
        .mockResolvedValueOnce(1)
        .mockRejectedValueOnce(
          new ExchangeRateNotAvailableError('No exchange rates are stored on or before 2025-03-10'),
        ),
    });

    const report = await getVatRecords({ filters }, injector);

    expect(report.incompleteDocuments.map(document => document.documentId)).toHaveLength(1);
    expect(report.expenses).toHaveLength(1);
  });
});

describe('VAT report, sales it used to leave out without notice (#4978)', () => {
  it('lists a sales invoice whose VAT amount was never filled in', async () => {
    const noVat = { ...incomeInvoice('no-vat'), vat_amount: null };
    const injector = createInjector([incomeInvoice('good'), noVat]);

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.income)).toEqual(['good']);
    expect(report.incompleteDocuments).toEqual([
      { documentId: 'no-vat', chargeId: 'charge-no-vat', missingFields: [], problem: 'NO_VAT_AMOUNT' },
    ]);
    expect(report.missingInfo.map(charge => charge.id)).toContain('charge-no-vat');
  });

  it('keeps a zero-VAT sale in the report: zero is a value', async () => {
    const zeroRated = { ...incomeInvoice('zero-rated'), vat_amount: 0 };
    const report = await getVatRecords({ filters }, createInjector([zeroRated]));

    expect(documentIds(report.income)).toEqual(['zero-rated']);
    expect(report.incompleteDocuments).toEqual([]);
  });

  it('lists a sales invoice whose total is zero or negative', async () => {
    const negative = { ...incomeInvoice('negative'), total_amount: -117 };
    const zero = { ...incomeInvoice('zero'), total_amount: 0, vat_amount: 0 };
    const injector = createInjector([incomeInvoice('good'), negative, zero]);

    const report = await getVatRecords({ filters }, injector);

    expect(documentIds(report.income)).toEqual(['good']);
    expect(
      report.incompleteDocuments.map(document => [document.documentId, document.problem]).sort(),
    ).toEqual([
      ['negative', 'NON_POSITIVE_AMOUNT'],
      ['zero', 'NON_POSITIVE_AMOUNT'],
    ]);
  });

  it('still leaves a purchase without VAT out of the report, by design', async () => {
    const noVatPurchase = { ...expenseInvoice('no-vat-purchase'), vat_amount: null };
    const report = await getVatRecords({ filters }, createInjector([noVatPurchase]));

    expect(report.expenses).toEqual([]);
    expect(report.incompleteDocuments).toEqual([]);
  });

  it('lists a document with no date at all without refusing the PCN874 records', async () => {
    const undated = { ...incomeInvoice('undated'), date: null };
    const injector = createInjector([incomeInvoice('good'), undated]);

    const report = await getVatRecords({ filters }, injector);
    expect(report.incompleteDocuments).toEqual([
      {
        documentId: 'undated',
        chargeId: 'charge-undated',
        missingFields: ['date'],
        withoutMonth: true,
      },
    ]);

    const records = await getPcn874VatRecords(
      createInjector([incomeInvoice('good'), undated]),
      OWNER_ID,
      filters.monthDate,
    );
    expect(records.map(record => record.documentId)).toEqual(['good']);
  });

  it('still refuses them for a document that is in the month by its override and has no date', async () => {
    const overridden = {
      ...incomeInvoice('overridden'),
      date: null,
      vat_report_date_override: filters.monthDate,
    };
    const injector = createInjector([overridden]);

    await expect(getPcn874VatRecords(injector, OWNER_ID, filters.monthDate)).rejects.toThrow(
      'is missing date',
    );
  });

  it('asks the documents query for documents with no date at all', async () => {
    const injector = createInjector([incomeInvoice('good')]);
    await getVatRecords({ filters }, injector);

    expect(
      vi.mocked(injector.get(DocumentsProvider).getDocumentsByFilters),
    ).toHaveBeenCalledWith(expect.objectContaining({ includeWithoutVatDate: true }));
  });
});
