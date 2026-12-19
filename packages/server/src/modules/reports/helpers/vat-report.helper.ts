import type { Injector } from 'graphql-modules';
import type { AccountantStatus, Pcn874RecordType } from '../../../__generated__/types.js';
import { getLogger } from '../../../observability/log.js';
import { DECREASED_VAT_RATIO } from '../../../shared/constants.js';
import { DocumentType, type Currency } from '../../../shared/enums.js';
import { allSettledOrThrow, formatCurrency } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  getChargeDocumentsMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { DepreciationProvider } from '../../depreciation/providers/depreciation.provider.js';
import { isInvoice } from '../../documents/helpers/common.helper.js';
import type { IGetDocumentsByFiltersResult } from '../../documents/types.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import type { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { VatProvider } from '../../vat/providers/vat.provider.js';

const { log } = getLogger(import.meta.url);

export type VatReportRecordSources = {
  charge: IGetChargesByIdsResult;
  doc: IGetDocumentsByFiltersResult;
  business: IGetBusinessesByIdsResult;
};

export type RawVatReportRecord = {
  localAmountBeforeVAT?: number;
  foreignAmountBeforeVAT?: number;
  businessId: string | null;
  chargeAccountantStatus: AccountantStatus;
  chargeDate: TimelessDateString;
  chargeId: string;
  currencyCode: Currency;
  documentAmount: string;
  documentId: string;
  documentDate: TimelessDateString | null;
  documentSerial: string | null;
  documentUrl: string | null;
  eventLocalAmount?: number;
  isExpense: boolean;
  isProperty: boolean;
  roundedVATToAdd?: number;
  foreignVat: number | null;
  localVat: number | null;
  foreignVatAfterDeduction?: number;
  localVatAfterDeduction?: number;
  vatNumber?: string | null;
  allocationNumber?: string | null;
  pcn874RecordType?: Pcn874RecordType;
};

/**
 * Determines whether a document should be considered by the VAT report.
 *
 * Only financial (invoice) documents linked to a charge and carrying both counterparties are
 * relevant. Non-financial documents — most notably `OTHER`, but also `RECEIPT`, `PROFORMA` and
 * `UNPROCESSED` — may still carry a date, counterparty or amount, yet they must never be included
 * in the report nor pull their charge into it via that date (issue #3375).
 *
 * Acts as a type guard so callers can safely treat `charge_id`, `creditor_id` and `debtor_id`
 * as non-null strings — all three are asserted present here.
 */
export function isVatReportRelevantDocument(
  doc: IGetDocumentsByFiltersResult,
): doc is IGetDocumentsByFiltersResult & {
  charge_id: string;
  creditor_id: string;
  debtor_id: string;
} {
  if (!doc.charge_id || !doc.creditor_id || !doc.debtor_id) {
    return false;
  }
  return isInvoice(doc.type);
}

/** A document field the VAT report cannot be computed without. */
export type VatReportDocumentField = 'amount' | 'currency' | 'date';

/**
 * A VAT-relevant document the report left out because of a data-quality problem. Its charge is
 * listed under `missingInfo` instead (#4946).
 */
export type IncompleteVatReportDocument = {
  documentId: string;
  chargeId: string;
  /** Set when the document itself lacks a required field. */
  missingFields?: VatReportDocumentField[];
  /** Set when the tax adjustment cannot complete because of the document's data/configuration. */
  reason?: string;
};

/**
 * A data-quality problem with one document that must not fail the whole month's VAT report. The
 * report sets the document aside and lists its charge under `missingInfo`; callers whose output must
 * cover the whole month refuse or flag it through `incompleteDocuments` (#4979).
 */
export class IncompleteVatReportDocumentError extends Error {
  constructor(
    readonly documentId: string,
    readonly chargeId: string,
    readonly reason: string,
  ) {
    super(
      `Document ID=${documentId} (charge ID=${chargeId}) cannot be included in the VAT report: ${reason}`,
    );
    this.name = 'IncompleteVatReportDocumentError';
  }
}

/**
 * The fields `adjustTaxRecord` needs that `doc` is missing. These are document data-quality
 * problems: the report lists the document's charge as missing info rather than failing (#4946).
 */
export function getVatReportDocumentMissingFields(
  doc: Pick<IGetDocumentsByFiltersResult, 'total_amount' | 'currency_code' | 'date'>,
): VatReportDocumentField[] {
  const missing: VatReportDocumentField[] = [];
  if (!doc.total_amount) {
    missing.push('amount');
  }
  if (!doc.currency_code) {
    missing.push('currency');
  }
  if (!doc.date) {
    missing.push('date');
  }
  return missing;
}

/** One line naming each incomplete document, for errors that must not ignore them. */
export function describeIncompleteVatReportDocuments(
  documents: ReadonlyArray<IncompleteVatReportDocument>,
): string {
  return documents
    .map(({ documentId, chargeId, missingFields, reason }) => {
      const detail = missingFields?.length
        ? `is missing ${missingFields.join(', ')}`
        : `cannot be included: ${reason ?? 'unknown reason'}`;
      return `document ID=${documentId} (charge ID=${chargeId}) ${detail}`;
    })
    .join('; ');
}

export const MONTHLY_VAT_AMOUNT_TOLERANCE = 0.01;

export function calculateMonthlyVatTotalAmount(
  incomeRecords: Array<RawVatReportRecord>,
  expenseRecords: Array<RawVatReportRecord>,
): number {
  const incomeVat = incomeRecords.reduce((sum, record) => sum + (record.roundedVATToAdd ?? 0), 0);
  const expensesVat = expenseRecords.reduce(
    (sum, record) => sum + (record.roundedVATToAdd ?? 0),
    0,
  );

  return incomeVat - expensesVat;
}

export function isWithinMonthlyVatAmountTolerance(
  expectedVatAmount: number,
  transactionsAmount: number,
  tolerance: number = MONTHLY_VAT_AMOUNT_TOLERANCE,
): boolean {
  return Math.abs(expectedVatAmount + transactionsAmount) <= tolerance;
}

/**
 * Turns one VAT-relevant document into its VAT report record: converts it to local currency and
 * works out the VAT, after the deduction for property charges, and the amount before VAT.
 *
 * Expects a document with an amount, currency and date (`getVatRecords` sets the others aside).
 * Rejects without logging on any other failure, so the caller logs it once (#4946).
 */
export async function adjustTaxRecord(
  rawRecord: VatReportRecordSources,
  injector: Injector,
): Promise<RawVatReportRecord> {
  const { defaultLocalCurrency, locality } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  const { charge, doc, business } = rawRecord;
  const currency = formatCurrency(doc.currency_code);

  // `getVatRecords` sets documents missing these fields aside (see
  // `getVatReportDocumentMissingFields`) before calling this, so these guards only narrow types.
  if (!doc.total_amount || !doc.currency_code || !doc.date) {
    const missing = getVatReportDocumentMissingFields(doc).join(', ');
    throw new Error(`Invoice ID=${doc.id} is missing ${missing}`);
  }

  // Not `Promise.all`: a rejected branch must not let the request end while the others still
  // query its DB client (#4871).
  const [isProperty, { transactionsMinEventDate }, { documentsMinDate }] = await allSettledOrThrow([
    injector
      .get(DepreciationProvider)
      .getDepreciationRecordsByChargeIdLoader.load(charge.id)
      .then(records => records.length > 0),
    // Pass the charge row (not its id) so the enriched fast path serves the
    // precomputed transaction/document meta instead of firing loader batches.
    getChargeTransactionsMeta(charge, injector),
    getChargeDocumentsMeta(charge, injector),
  ]);

  const isDecreasedVat = charge.is_property;

  if (isDecreasedVat && !isProperty) {
    throw new IncompleteVatReportDocumentError(
      doc.id,
      charge.id,
      'charge is marked as property, but has no depreciation records',
    );
  }

  // get exchange rate
  const rate = doc.exchange_rate_override
    ? Number(doc.exchange_rate_override)
    : await injector
        .get(ExchangeProvider)
        .getExchangeRates(currency, defaultLocalCurrency, doc.date);

  const creditInvoiceFactor = doc.type === DocumentType.CreditInvoice ? -1 : 1;
  const vatAmount = doc.vat_amount ? doc.vat_amount * creditInvoiceFactor : 0;
  const totalAmount = doc.total_amount * creditInvoiceFactor;
  const noVatAmount = doc.no_vat_amount ? Number(doc.no_vat_amount) * creditInvoiceFactor : 0;

  const isLocal = business.country === locality;

  const partialRecord: RawVatReportRecord = {
    businessId: business.id,
    chargeAccountantStatus: charge.accountant_status,
    chargeDate: transactionsMinEventDate ?? documentsMinDate!, // must have min_date, as will throw if local doc is missing date
    chargeId: charge.id,
    currencyCode: currency,
    documentDate: doc.date,
    documentId: doc.id,
    documentSerial: doc.serial_number,
    documentUrl: doc.image_url,
    documentAmount: String(creditInvoiceFactor * totalAmount),
    foreignVat: doc.currency_code === defaultLocalCurrency ? null : vatAmount,
    localVat: doc.currency_code === defaultLocalCurrency ? vatAmount : null,
    isProperty,
    vatNumber: isLocal ? business.vat_number : undefined,
    isExpense:
      doc.type === DocumentType.CreditInvoice
        ? doc.debtor_id !== doc.owner_id
        : doc.debtor_id === doc.owner_id,
    allocationNumber: doc.allocation_number,
    pcn874RecordType: business.pcn874_record_type_override ?? undefined,
  };

  // set default amountBeforeVAT
  if (!vatAmount) {
    partialRecord.localAmountBeforeVAT = (totalAmount - noVatAmount) * rate;
  } else if (partialRecord.businessId) {
    const vatValue = await injector.get(VatProvider).getVatValueByDateLoader.load(doc.date);
    if (!vatValue) {
      throw new IncompleteVatReportDocumentError(
        doc.id,
        charge.id,
        'VAT rate is missing for its date',
      );
    }
    const convertedVat = vatValue / (1 + vatValue);
    const tiplessTotalAmount = totalAmount - noVatAmount;
    const vatDiff = Math.abs(tiplessTotalAmount * convertedVat - vatAmount);
    if (vatDiff > 0.005) {
      // The user's own data, not a server fault: info, not error.
      log('info', 'vat-report-unexpected-vat-rate', {
        documentId: doc.id,
        expectedRate: vatValue,
        actualRate: vatAmount / (tiplessTotalAmount - vatAmount),
      });
    }

    // decorate record with additional fields
    const vatAfterDeduction = vatAmount * (isDecreasedVat ? DECREASED_VAT_RATIO : 1);
    const amountBeforeVAT = totalAmount - vatAfterDeduction;

    partialRecord.foreignVatAfterDeduction = vatAfterDeduction;
    partialRecord.localVatAfterDeduction = vatAfterDeduction * rate;
    partialRecord.foreignAmountBeforeVAT = amountBeforeVAT;
    partialRecord.localAmountBeforeVAT = amountBeforeVAT * rate;
    partialRecord.roundedVATToAdd = Math.round(vatAfterDeduction * rate);
    partialRecord.eventLocalAmount = totalAmount * rate;
  }

  return partialRecord;
}
