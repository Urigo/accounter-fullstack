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
import { ExchangeProvider } from '../../../exchange-rates/providers/exchange.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { VatProvider } from '../../../vat/providers/vat.provider.js';
import vatReportTypeDefs from '../../typeDefs/vat-report.graphql.js';
import { getVatRecords } from '../get-vat-records.resolver.js';

/**
 * One document with a data problem must not take the month's VAT report down, and must not leave
 * the report without saying so (#4978, #4979). Unlike `get-vat-records.resolver.test.ts`, the tax
 * adjustment here is the real one: the faults are in what it does with one bad document.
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
    image_url: null,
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
    getExchangeRates = async () => 1,
  }: { propertyChargeIds?: string[]; getExchangeRates?: () => Promise<number> } = {},
) {
  const charges = documents.map(doc => ({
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
      BusinessesProvider,
      { getAllBusinesses: vi.fn().mockResolvedValue([business(SUPPLIER_ID), business(CUSTOMER_ID)]) },
    ],
    [ChargesProvider, { getChargesByFilters: vi.fn().mockResolvedValue(charges) }],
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

/**
 * Found while verifying #4978 and #4979: other ways one document fails the whole month, or leaves
 * it without notice. Not in the task table; kept apart so each can be taken or dropped on its own.
 */
describe('VAT report, further single-document faults found in stage 1', () => {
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
        .mockRejectedValueOnce(new Error('No exchange rates are stored on or before 2025-03-10')),
    });

    const report = await getVatRecords({ filters }, injector);

    expect(report.incompleteDocuments.map(document => document.documentId)).toHaveLength(1);
    expect(report.expenses).toHaveLength(1);
  });

  it('does not leave out a sales invoice whose VAT amount was never filled in', async () => {
    const injector = createInjector([{ ...incomeInvoice('no-vat'), vat_amount: null }]);

    const report = await getVatRecords({ filters }, injector);

    // Today it is in neither list and nothing names it: sales are understated without notice.
    expect([
      ...documentIds(report.income),
      ...report.incompleteDocuments.map(document => document.documentId),
    ]).toEqual(['no-vat']);
  });
});
