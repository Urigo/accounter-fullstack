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
import { FilesProvider } from '../../documents/providers/files.provider.js';
import type { IGetDocumentsByFiltersResult } from '../../documents/types.js';
import { ExchangeRateNotAvailableError } from '../../exchange-rates/helpers/exchange.helper.js';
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
 * Why the report cannot compute a document that has its amount, currency and date: something the
 * document depends on is missing or wrong. Each is the user's data to fix, not a server fault.
 */
export type VatReportDocumentProblem =
  /** no VAT rate is stored for the document's date */
  | 'NO_VAT_RATE'
  /** its charge is marked as property and has no depreciation records */
  | 'PROPERTY_WITHOUT_DEPRECIATION'
  /** no exchange rate is stored for its currency on or before its date */
  | 'NO_EXCHANGE_RATE'
  /** the other side of the document is not a business, or neither side is the reporting business */
  | 'NO_COUNTERPARTY'
  /** the charge it is attached to is not among the reporting business's charges */
  | 'CHARGE_NOT_FOUND'
  /** a sale whose VAT amount was never filled in (zero is a value, empty is not) */
  | 'NO_VAT_AMOUNT'
  /** a sale whose total is zero or negative */
  | 'NON_POSITIVE_AMOUNT';

/**
 * A VAT-relevant document the report left out of income and expenses: it lacks a field the tax
 * adjustment needs (`missingFields`), or the adjustment cannot be done for it (`problem`). Its
 * charge is listed under `missingInfo` instead (#4946, #4979).
 */
export type IncompleteVatReportDocument = {
  documentId: string;
  /** Null for a document that is attached to no charge. */
  chargeId: string | null;
  missingFields: VatReportDocumentField[];
  problem?: VatReportDocumentProblem;
  /**
   * The document has neither a date nor a VAT report date override, so it belongs to no month. It
   * is listed in every month until it is given a date, and blocks none: nothing says this month's
   * totals lack it, and refusing would also lock the months already filed.
   */
  withoutMonth?: true;
};

/**
 * The documents that make the month's totals partial, which is what refuses the PCN874 file, the
 * monthly VAT ledger and the VAT charge suggestions. A document that belongs to no month is listed
 * and refuses nothing.
 */
export function incompleteDocumentsOfTheMonth(
  documents: IncompleteVatReportDocument[],
): IncompleteVatReportDocument[] {
  return documents.filter(document => !document.withoutMonth);
}

/**
 * One document cannot be tax-adjusted because of its own data. `getVatRecords` sets the document
 * aside and reports the rest of the month; any other error still fails the report (#4979).
 */
export class VatReportDocumentProblemError extends Error {
  constructor(
    readonly documentId: string,
    readonly chargeId: string | null,
    readonly problem: VatReportDocumentProblem,
  ) {
    super(
      describeIncompleteVatReportDocument({ documentId, chargeId, missingFields: [], problem }),
    );
    this.name = 'VatReportDocumentProblemError';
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

/** What keeps one document out of the report, as a phrase that names the document. */
export function describeIncompleteVatReportDocument({
  documentId,
  chargeId,
  missingFields,
  problem,
}: IncompleteVatReportDocument): string {
  switch (problem) {
    case 'NO_VAT_RATE':
      return `document ID=${documentId} (charge ID=${chargeId}) has no VAT rate for its date`;
    case 'PROPERTY_WITHOUT_DEPRECIATION':
      return `document ID=${documentId} (charge ID=${chargeId}) is on a charge marked as property that has no depreciation records`;
    case 'NO_EXCHANGE_RATE':
      return `document ID=${documentId} (charge ID=${chargeId}) has no exchange rate for its date`;
    case 'NO_COUNTERPARTY':
      return `document ID=${documentId} (charge ID=${chargeId}) has no business as its counterparty`;
    case 'CHARGE_NOT_FOUND':
      return chargeId
        ? `document ID=${documentId} is attached to charge ID=${chargeId}, which was not found`
        : `document ID=${documentId} is not attached to a charge`;
    case 'NO_VAT_AMOUNT':
      return `document ID=${documentId} (charge ID=${chargeId}) is a sale with no VAT amount filled in`;
    case 'NON_POSITIVE_AMOUNT':
      return `document ID=${documentId} (charge ID=${chargeId}) is a sale whose total is not above zero`;
    case undefined:
      return `document ID=${documentId} (charge ID=${chargeId}) is missing ${missingFields.join(', ')}`;
  }
}

/** One line naming each incomplete document, for errors that must not ignore them. */
export function describeIncompleteVatReportDocuments(
  documents: ReadonlyArray<IncompleteVatReportDocument>,
): string {
  return documents.map(describeIncompleteVatReportDocument).join('; ');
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
 * What the tax adjustment of one document reads beyond the document itself: whether its charge has
 * depreciation records, the exchange rate to the local currency, and the VAT rate of its date (null
 * for a document without VAT, which needs none).
 *
 * Rejects with a `VatReportDocumentProblemError` when one of them is missing. This is the whole
 * check of whether a complete document can be computed, so `getVatRecords` runs it on its own when
 * the records themselves are not asked for.
 */
async function loadTaxAdjustmentInputs(
  { charge, doc }: VatReportRecordSources,
  date: TimelessDateString,
  injector: Injector,
  // When only the problems are wanted, depreciation matters for a property charge alone, and
  // skipping the read keeps a request for the charge lists from paying a statement for it.
  problemsOnly = false,
): Promise<{ isProperty: boolean; rate: number; vatValue: number | null }> {
  const { defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();

  // Each lookup is its own async branch, so one that throws before its first await still leaves
  // the others awaited (#4871).
  const [isProperty, rate, vatValue] = await allSettledOrThrow([
    (async () => {
      if (problemsOnly && !charge.is_property) {
        return false;
      }
      const records = await injector
        .get(DepreciationProvider)
        .getDepreciationRecordsByChargeIdLoader.load(charge.id);
      return records.length > 0;
    })(),
    (async () => {
      if (doc.exchange_rate_override) {
        return Number(doc.exchange_rate_override);
      }
      try {
        return await injector
          .get(ExchangeProvider)
          .getExchangeRates(formatCurrency(doc.currency_code), defaultLocalCurrency, date);
      } catch (error) {
        if (error instanceof ExchangeRateNotAvailableError) {
          throw new VatReportDocumentProblemError(doc.id, charge.id, 'NO_EXCHANGE_RATE');
        }
        throw error;
      }
    })(),
    (async () =>
      doc.vat_amount ? injector.get(VatProvider).getVatValueByDateLoader.load(date) : null)(),
  ]);

  if (charge.is_property && !isProperty) {
    throw new VatReportDocumentProblemError(doc.id, charge.id, 'PROPERTY_WITHOUT_DEPRECIATION');
  }
  if (doc.vat_amount && !vatValue) {
    throw new VatReportDocumentProblemError(doc.id, charge.id, 'NO_VAT_RATE');
  }
  return { isProperty, rate, vatValue };
}

/**
 * The problem that keeps a complete document out of the report, or null when it can be computed.
 * Reads what `adjustTaxRecord` reads to decide, and computes nothing.
 */
export async function findVatReportDocumentProblem(
  rawRecord: VatReportRecordSources,
  injector: Injector,
): Promise<VatReportDocumentProblem | null> {
  if (!rawRecord.doc.date) {
    // An incomplete document: `getVatReportDocumentMissingFields` reports it.
    return null;
  }
  try {
    await loadTaxAdjustmentInputs(rawRecord, rawRecord.doc.date, injector, true);
    return null;
  } catch (error) {
    if (error instanceof VatReportDocumentProblemError) {
      return error.problem;
    }
    throw error;
  }
}

/**
 * Turns one VAT-relevant document into its VAT report record: converts it to local currency and
 * works out the VAT, after the deduction for property charges, and the amount before VAT.
 *
 * Expects a document with an amount, currency and date (`getVatRecords` sets the others aside).
 * Rejects with a `VatReportDocumentProblemError` when the document's own data keeps it from being
 * computed, and without logging on any other failure, so the caller logs it once (#4946).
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
  const [{ isProperty, rate, vatValue }, { transactionsMinEventDate }, { documentsMinDate }] =
    await allSettledOrThrow([
      loadTaxAdjustmentInputs(rawRecord, doc.date, injector),
      // Pass the charge row (not its id) so the enriched fast path serves the
      // precomputed transaction/document meta instead of firing loader batches.
      getChargeTransactionsMeta(charge, injector),
      getChargeDocumentsMeta(charge, injector),
    ]);

  const isDecreasedVat = charge.is_property;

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
    documentUrl: injector
      .get(FilesProvider)
      .addressOf({ fileId: doc.file_id, ownerId: doc.owner_id, recorded: doc.image_url }, 1),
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
  } else if (partialRecord.businessId && vatValue) {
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
