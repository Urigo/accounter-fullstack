import { GraphQLError } from 'graphql';
import { CONTEXT, type Injector } from 'graphql-modules';
import type { QueryVatReportArgs } from '../../../__generated__/types.js';
import { getLogger, serializeError } from '../../../observability/log.js';
import { DocumentType } from '../../../shared/enums.js';
import {
  allSettledOrThrow,
  endOfTimelessMonth,
  getTimelessDateDay,
  startOfTimelessMonth,
} from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../business-trips/providers/business-trips.provider.js';
import { getChargeBusinesses } from '../../charges/helpers/common.helper.js';
import { validateCharge } from '../../charges/helpers/validate.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { isRefundCharge } from '../../ledger/helpers/common-charge-ledger.helper.js';
import {
  adjustTaxRecord,
  findVatReportDocumentProblem,
  getVatReportDocumentMissingFields,
  isVatReportRelevantDocument,
  VatReportDocumentProblemError,
  type IncompleteVatReportDocument,
  type RawVatReportRecord,
  type VatReportDocumentProblem,
  type VatReportRecordSources,
} from '../helpers/vat-report.helper.js';
import type { VatReportRecords } from '../types.js';

const { log } = getLogger(import.meta.url);

export type GetVatRecordsOptions = {
  /**
   * Whether to compute the `missingInfo` / `differentMonthDoc` / `businessTrips`
   * charge buckets. Building them runs `validateCharge` plus a business-trip
   * load for every charge in the month — work that only the VAT report screen
   * consumes. The ledger-validation, description-suggestion and PCN874 callers
   * read only `income`/`expenses`, so they pass `false` to skip it entirely.
   */
  includeChargeBuckets?: boolean;
  /**
   * Whether to tax-adjust the documents into `income`/`expenses`. A request for the charge lists
   * alone (the VAT report screen's lazy sections) passes `false`: the documents are still sorted
   * into income and expense, so the lists come out the same, but no record is computed. The
   * documents that cannot be computed are found either way (`incompleteDocuments`).
   */
  includeRecords?: boolean;
};

/**
 * Every fan-out below uses `allSettledOrThrow`, not `Promise.all`: one failing
 * branch must not let the request return while its siblings are still querying
 * the request's DB client, which the cleanup plugin disposes at that point
 * (#4871).
 */
export const getVatRecords = async (
  { filters }: Partial<QueryVatReportArgs>,
  injector: Injector,
  options: GetVatRecordsOptions = {},
): Promise<VatReportRecords> => {
  const { includeChargeBuckets = true, includeRecords = true } = options;
  const {
    authorities: { vatReportExcludedBusinessNames },
  } = await injector.get(AdminContextProvider).getVerifiedAdminContext();

  // Every document whose record fails, not only the first one `allSettledOrThrow` rethrows.
  const failedRecords: Array<{ documentId: string; error: unknown }> = [];

  try {
    const response: VatReportRecords = {
      income: [],
      expenses: [],
      missingInfo: [],
      differentMonthDoc: [],
      businessTrips: [],
      incompleteDocuments: [],
    };

    // A document the report cannot compute is a data problem with that one document, not a report
    // failure: it is set aside here and its charge listed under `missingInfo`, so the rest of the
    // month still renders (#4946, #4979).
    const incompleteChargeIDs = new Set<string>();
    const documentsWithoutMonth = new Set<string>();
    const setAside = (found: IncompleteVatReportDocument) => {
      const document: IncompleteVatReportDocument = documentsWithoutMonth.has(found.documentId)
        ? { ...found, withoutMonth: true }
        : found;
      response.incompleteDocuments.push(document);
      if (document.chargeId) {
        incompleteChargeIDs.add(document.chargeId);
      }
    };
    const failed = (rawRecord: VatReportRecordSources) => (error: unknown) => {
      failedRecords.push({ documentId: rawRecord.doc.id, error });
      throw error;
    };
    /** The document's record, or null when the document had to be set aside. */
    const adjust = (rawRecord: VatReportRecordSources) =>
      adjustTaxRecord(rawRecord, injector).catch((error: unknown) => {
        if (error instanceof VatReportDocumentProblemError) {
          setAside({
            documentId: error.documentId,
            chargeId: error.chargeId,
            missingFields: [],
            problem: error.problem,
          });
          return null;
        }
        return failed(rawRecord)(error);
      });
    /** The same decision as `adjust`, for a document whose record is not asked for. */
    const check = (rawRecord: VatReportRecordSources) =>
      findVatReportDocumentProblem(rawRecord, injector).then(problem => {
        if (problem) {
          setAside({
            documentId: rawRecord.doc.id,
            chargeId: rawRecord.charge.id,
            missingFields: [],
            problem,
          });
        }
      }, failed(rawRecord));

    const docsChargesIDs = new Set<string>();
    const reportIssuerId = filters?.financialEntityId;

    const fromDate = filters?.monthDate ? startOfTimelessMonth(filters.monthDate) : undefined;
    const toDate = filters?.monthDate ? endOfTimelessMonth(filters.monthDate) : undefined;

    // get the issuer's documents by date filters. The owner filter is required, not redundant:
    // RLS lets a request read every business in its scope, so without it a member of several
    // businesses would get the other businesses' documents, whose charges are never loaded below.
    const relevantDocumentsPromise = injector
      .get(DocumentsProvider)
      .getDocumentsByFilters({
        fromVatDate: fromDate,
        toVatDate: toDate,
        // A document with no date at all belongs to no month: it is read into every month, where
        // the completeness check below sets it aside, so that it is in a report at all (#4978).
        includeWithoutVatDate: true,
        ownerIDs: reportIssuerId ? [reportIssuerId] : undefined,
      })
      .then(documents =>
        documents.filter(doc => {
          // filter documents with vat_report_date_override outside of the date range
          if (doc.vat_report_date_override) {
            const isBeforeFromDate = fromDate && doc.vat_report_date_override < fromDate;
            const isAfterToDate = toDate && doc.vat_report_date_override > toDate;
            if (isBeforeFromDate || isAfterToDate) {
              return false;
            }
          }

          // Only financial (invoice) documents linked to a charge are considered by the VAT
          // report. Non-financial documents (e.g. "OTHER") may carry a date but must not be
          // included nor register their charge via `docsChargesIDs` (issue #3375).
          if (!isVatReportRelevantDocument(doc)) {
            return false;
          }
          if (!doc.date && !doc.vat_report_date_override) {
            documentsWithoutMonth.add(doc.id);
          }

          docsChargesIDs.add(doc.charge_id);
          return true;
        }),
      );

    // get all businesses
    const businessesPromise = injector.get(BusinessesProvider).getAllBusinesses();

    const chargesPromise = injector.get(ChargesProvider).getChargesByFilters({
      fromDate,
      toDate,
      ownerIds: reportIssuerId ? [reportIssuerId] : undefined,
      chargeType: filters?.chargesType,
    });

    const [relevantDocuments, businesses, charges] = await allSettledOrThrow([
      relevantDocumentsPromise,
      businessesPromise,
      chargesPromise,
    ]);

    let docsCharges = charges.filter(charge => docsChargesIDs.has(charge.id));
    if (docsCharges.length < docsChargesIDs.size) {
      const moreDocsCharges = await injector.get(ChargesProvider).getChargesByFilters({
        IDs: Array.from(docsChargesIDs).filter(id => !docsCharges.find(charge => charge.id === id)),
        ownerIds: [reportIssuerId],
      });

      charges.push(...moreDocsCharges);
      docsCharges.push(...moreDocsCharges);
    }

    const extendedCharges = await allSettledOrThrow(
      charges.map(async charge => {
        const { allBusinessIds } = await getChargeBusinesses(charge.id, injector);
        return {
          ...charge,
          allBusinessIds,
        };
      }),
    );

    const excludedChargeIDs = new Set<string>();
    docsCharges = extendedCharges.filter(charge => {
      for (const businessId of charge.allBusinessIds) {
        if (vatReportExcludedBusinessNames.includes(businessId)) {
          excludedChargeIDs.add(charge.id);
          return false;
        }
      }
      return true;
    });

    const incomeRecords: Array<VatReportRecordSources> = [];
    const expenseRecords: Array<VatReportRecordSources> = [];
    const includedChargeIDs = new Set<string>();

    relevantDocuments.map(doc => {
      // a charge involving a business excluded from the VAT report takes its documents out too
      if (doc.charge_id && excludedChargeIDs.has(doc.charge_id)) {
        return;
      }

      // filter charge linked to document
      const charge = docsCharges.find(charge => charge.id === doc.charge_id);
      if (!charge) {
        setAside({
          documentId: doc.id,
          chargeId: doc.charge_id,
          missingFields: [],
          problem: 'CHARGE_NOT_FOUND',
        });
        return;
      }

      // filter business linked to document
      const counterpartyId =
        doc.creditor_id === doc.owner_id
          ? doc.debtor_id
          : doc.debtor_id === doc.owner_id
            ? doc.creditor_id
            : null;
      const business = businesses.find(business => business.id === counterpartyId);
      if (!business) {
        setAside({
          documentId: doc.id,
          chargeId: charge.id,
          missingFields: [],
          problem: 'NO_COUNTERPARTY',
        });
        return;
      }

      const isReimbursement = isRefundCharge(charge.user_description);

      const isCreditInvoice = doc.type === DocumentType.CreditInvoice;
      const isPurchase = (isCreditInvoice ? doc.creditor_id : doc.debtor_id) === reportIssuerId;
      const isSale = (isCreditInvoice ? doc.debtor_id : doc.creditor_id) === reportIssuerId;

      // add charge to income/expense records
      if (doc.vat_amount && isPurchase) {
        includedChargeIDs.add(charge.id);
        expenseRecords.push({ charge, doc, business });
      } else if (isSale && !isReimbursement) {
        // A sale the report cannot place is listed as needing attention, where the month used to
        // leave it out without a word (#4978). A purchase is different: one without VAT is by
        // design not in the report, and an empty VAT amount cannot be told apart from that.
        const problem: VatReportDocumentProblem | null =
          doc.vat_amount == null
            ? 'NO_VAT_AMOUNT'
            : doc.total_amount != null && Number(doc.total_amount) <= 0
              ? 'NON_POSITIVE_AMOUNT'
              : null;
        if (problem) {
          setAside({
            documentId: doc.id,
            chargeId: charge.id,
            // A total of zero is named by the problem, not also as a missing amount.
            missingFields: getVatReportDocumentMissingFields(doc).filter(
              field => !(field === 'amount' && problem === 'NON_POSITIVE_AMOUNT'),
            ),
            problem,
          });
          return;
        }
        // A missing amount still makes it a candidate, so the completeness check below lists it
        // instead of the month silently leaving it out (#4946).
        includedChargeIDs.add(charge.id);
        incomeRecords.push({ charge, doc, business });
      }
    });

    // A document without an amount, currency or date cannot be tax-adjusted (#4946).
    const isComplete = ({ doc, charge }: VatReportRecordSources) => {
      const missingFields = getVatReportDocumentMissingFields(doc);
      if (missingFields.length === 0) {
        return true;
      }
      setAside({ documentId: doc.id, chargeId: charge.id, missingFields });
      return false;
    };
    const completeIncomeRecords = incomeRecords.filter(isComplete);
    const completeExpenseRecords = expenseRecords.filter(isComplete);

    // `chargesType` narrows the lists that are returned, never what is checked: the documents set
    // aside are those of the whole month, as `summary` and the PCN874 file cover it.
    const wantsIncome = includeRecords && filters?.chargesType !== 'EXPENSE';
    const wantsExpenses = includeRecords && filters?.chargesType !== 'INCOME';
    await allSettledOrThrow([
      ...completeIncomeRecords.map(async rawRecord => {
        if (!wantsIncome) {
          return check(rawRecord);
        }
        const record = await adjust(rawRecord);
        if (record) {
          response.income.push(record);
        }
      }),
      ...completeExpenseRecords.map(async rawRecord => {
        if (!wantsExpenses) {
          return check(rawRecord);
        }
        const record = await adjust(rawRecord);
        if (record) {
          response.expenses.push(record);
        }
      }),
    ]);

    // validate charges for missing info (only needed by the VAT report screen —
    // the income/expenses-only callers skip this expensive per-charge pass)
    if (includeChargeBuckets) {
      const validatedCharges = await allSettledOrThrow(
        charges.map(async charge => {
          const [validation, businessTrip] = await allSettledOrThrow([
            validateCharge(charge, injector),
            injector.get(BusinessTripsProvider).getBusinessTripsByChargeIdLoader.load(charge.id),
          ]);
          if (!('isValid' in validation)) {
            throw new Error('Error validating charge');
          }
          return {
            charge,
            isValid: validation.isValid,
            businessTripId: businessTrip?.id ?? null,
          };
        }),
      );

      for (const { charge, isValid, businessTripId } of validatedCharges) {
        if (incompleteChargeIDs.has(charge.id)) {
          // One of its documents was left out of income/expenses above, so it needs fixing
          // whatever the charge-level validation says.
          response.missingInfo.push(charge);
        } else if (businessTripId) {
          // If valid and has business trip, add to business trips
          response.businessTrips.push(charge);
        } else if (isValid) {
          if (!includedChargeIDs.has(charge.id)) {
            // If valid but not yet included, add to charges with different month doc
            response.differentMonthDoc.push(charge);
          }
        } else {
          // add to charges with missing info
          response.missingInfo.push(charge);
        }
      }
    }

    const documentDay = (record: RawVatReportRecord) =>
      record.documentDate ? getTimelessDateDay(record.documentDate) : 0;
    // Newest day first; within a day by document id, so the order never depends on which tax
    // adjustment happened to finish first.
    const byDayThenDocument = (a: RawVatReportRecord, b: RawVatReportRecord) =>
      documentDay(b) - documentDay(a) || a.documentId.localeCompare(b.documentId);
    response.income = response.income.sort(byDayThenDocument);
    response.expenses = response.expenses.sort(byDayThenDocument);

    return response;
  } catch (e) {
    // The only line with the stack: the error is rethrown as a plain `GraphQLError` so the user sees
    // its message, which the request log records as an expected error. `warn`, not `error`: most
    // failures here are the user's data to fix. A document that cannot be computed because of its
    // own data (a missing amount, VAT rate or exchange rate, a property charge without depreciation
    // records) no longer gets here: it is set aside above and listed in `incompleteDocuments`
    // (#4946, #4979).
    log('warn', 'vat-report-records-failed', {
      failedRecordCount: failedRecords.length,
      failedRecords: failedRecords.slice(0, MAX_LOGGED_FAILED_RECORDS).map(failure => ({
        documentId: failure.documentId,
        message: failure.error instanceof Error ? failure.error.message : String(failure.error),
      })),
      error: serializeError(e),
      requestId: requestIdFrom(injector),
    });
    throw new GraphQLError((e as Error)?.message ?? 'Error fetching vat report records');
  }
};

/** Failing documents listed on the `vat-report-records-failed` line; the count covers the rest. */
const MAX_LOGGED_FAILED_RECORDS = 20;

/** The request id of the operation `injector` belongs to, when it belongs to one. */
function requestIdFrom(injector: Injector): string | null {
  try {
    return (injector.get(CONTEXT) as GraphQLModules.GlobalContext).requestLog?.requestId ?? null;
  } catch {
    // Not an operation injector (a script or test): there is no request.
    return null;
  }
}
