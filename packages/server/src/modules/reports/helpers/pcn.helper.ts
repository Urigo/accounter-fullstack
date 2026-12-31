import type { Injector } from 'graphql-modules';
import { EntryType, pcnGenerator } from '@accounter/pcn874-generator';
import type { Pcn874RecordType } from '../../../__generated__/types.js';
import { getLogger } from '../../../observability/log.js';
import {
  getTimelessDateYearMonth,
  idValidator,
  startOfTimelessMonth,
  yearMonthValidator,
} from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { getVatRecords } from '../resolvers/get-vat-records.resolver.js';
import type { VatReportResultProto } from '../types.js';
import {
  describeIncompleteVatReportDocuments,
  incompleteDocumentsOfTheMonth,
  type RawVatReportRecord,
} from './vat-report.helper.js';

const { log } = getLogger(import.meta.url);

type GeneratorParameters = Parameters<typeof pcnGenerator>;
type Header = GeneratorParameters[0];
type Transaction = GeneratorParameters[1][number];

export type ExtendedPCNTransaction = Omit<Transaction, 'totalVat'> &
  Required<Pick<Transaction, 'totalVat'>> & { isProperty: boolean };

/**
 * The PCN874 header figures that describe the month's records, i.e. everything in the header
 * except who is filing and when. Amounts are whole local-currency units, as filed.
 */
export type Pcn874Totals = Omit<Header, 'licensedDealerId' | 'reportMonth' | 'generationDate'>;

/**
 * Sums PCN874 transactions into the header totals. This is the single definition of those
 * figures: the header written into the PCN874 file and the VAT report `summary` both come from
 * here, so they cannot disagree.
 */
export const getPcn874Totals = (transactions: ExtendedPCNTransaction[]): Pcn874Totals => {
  let taxableSalesAmount = 0;
  let taxableSalesVat = 0;
  let salesRecordCount = 0;
  let zeroValOrExemptSalesCount = 0;
  let otherInputsVat = 0;
  let equipmentInputsVat = 0;
  let inputsCount = 0;

  for (const t of transactions) {
    const invoiceSumFactor = t.invoiceSum >= 0 ? 1 : -1;
    switch (t.entryType) {
      case EntryType.SALE_REGULAR: {
        taxableSalesVat += t.totalVat * invoiceSumFactor;
        taxableSalesAmount += t.invoiceSum;
        salesRecordCount += 1;
        break;
      }
      case EntryType.SALE_UNIDENTIFIED_CUSTOMER: {
        if (t.totalVat === 0) {
          zeroValOrExemptSalesCount += t.invoiceSum;
        } else {
          taxableSalesVat += t.totalVat * invoiceSumFactor;
          taxableSalesAmount += t.invoiceSum;
        }
        salesRecordCount += 1;
        break;
      }
      case EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT: {
        salesRecordCount += 1;
        zeroValOrExemptSalesCount += t.invoiceSum;
        break;
      }
      case EntryType.INPUT_REGULAR: {
        if (t.isProperty) {
          equipmentInputsVat += t.totalVat * invoiceSumFactor;
        } else {
          otherInputsVat += t.totalVat * invoiceSumFactor;
        }
        inputsCount += 1;
        break;
      }
      case EntryType.INPUT_PETTY_CASH: {
        if (t.isProperty) {
          equipmentInputsVat += t.totalVat * invoiceSumFactor;
        } else {
          otherInputsVat += t.totalVat * invoiceSumFactor;
        }
        inputsCount += 1;
        break;
      }
      default: {
        log('warn', 'pcn-entry-type-not-implemented', { entryType: t.entryType });
      }
    }
  }

  const totalVat = taxableSalesVat - otherInputsVat - equipmentInputsVat;

  return {
    taxableSalesAmount,
    taxableSalesVat,
    salesRecordCount,
    zeroValOrExemptSalesCount,
    otherInputsVat,
    equipmentInputsVat,
    inputsCount,
    totalVat,
  };
};

export const getHeaderDataFromRecords = (
  transactions: ExtendedPCNTransaction[],
  licensedDealerId: string,
  reportMonth = '',
  generationDate?: string,
) => {
  let derivedReportMonth: string = reportMonth;
  for (const t of transactions) {
    if (t.invoiceDate.substring(0, 6) > derivedReportMonth) {
      derivedReportMonth = t.invoiceDate.substring(0, 6);
    }
  }

  const header: Header = {
    licensedDealerId,
    reportMonth: reportMonth || derivedReportMonth,
    generationDate,
    ...getPcn874Totals(transactions),
  };

  return header;
};

export const getEntryTypeByRecord = (entry: {
  pcn874RecordType?: Pcn874RecordType;
  isExpense: boolean;
  vatNumber?: string | null;
  localVat?: number | null;
  foreignVatAfterDeduction?: number;
}): EntryType => {
  if (entry.pcn874RecordType) {
    switch (entry.pcn874RecordType) {
      case EntryType.SALE_REGULAR:
        return EntryType.SALE_REGULAR;
      case EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT:
        return EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT;
      case EntryType.INPUT_REGULAR:
        return EntryType.INPUT_REGULAR;
      case EntryType.INPUT_PETTY_CASH:
        return EntryType.INPUT_PETTY_CASH;
      case EntryType.SALE_SELF_INVOICE:
        return EntryType.SALE_SELF_INVOICE;
      case EntryType.SALE_EXPORT:
        return EntryType.SALE_EXPORT;
      case EntryType.SALE_PALESTINIAN_CUSTOMER:
        return EntryType.SALE_PALESTINIAN_CUSTOMER;
      case EntryType.SALE_ZERO_OR_EXEMPT:
        return EntryType.SALE_ZERO_OR_EXEMPT;
      case EntryType.SALE_UNIDENTIFIED_CUSTOMER:
        return EntryType.SALE_UNIDENTIFIED_CUSTOMER;
      case EntryType.INPUT_IMPORT:
        return EntryType.INPUT_IMPORT;
      case EntryType.INPUT_PALESTINIAN_SUPPLIER:
        return EntryType.INPUT_PALESTINIAN_SUPPLIER;
      case EntryType.INPUT_SINGLE_DOC_BY_LAW:
        return EntryType.INPUT_SINGLE_DOC_BY_LAW;
      case EntryType.INPUT_SELF_INVOICE:
        return EntryType.INPUT_SELF_INVOICE;
      default:
        throw new Error(`Unhandled PCN874 Record Type: ${entry.pcn874RecordType}`);
    }
  }

  if (entry.isExpense) {
    return EntryType.INPUT_REGULAR;
  }
  if ((entry.vatNumber ?? 0) === 0) {
    if (Number(entry.foreignVatAfterDeduction ?? 0) === 0 && (entry.localVat ?? 0) === 0) {
      return EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT;
    }
    return EntryType.SALE_UNIDENTIFIED_CUSTOMER;
  }
  if (Number(entry.foreignVatAfterDeduction ?? 0) === 0 && (entry.localVat ?? 0) === 0) {
    return EntryType.SALE_ZERO_OR_EXEMPT;
  }
  return EntryType.SALE_REGULAR;
};

const NO_VAT_ID_ENTRIES: string[] = [
  EntryType.SALE_UNIDENTIFIED_CUSTOMER,
  EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT,
  EntryType.INPUT_PETTY_CASH,
] as const;

// TODO: migrate helper functions to PCN874 generator
export function getVatIdForTransaction(t: RawVatReportRecord): string {
  if (t.pcn874RecordType && NO_VAT_ID_ENTRIES.includes(t.pcn874RecordType)) {
    return '0';
  }

  if (!t.vatNumber && t.pcn874RecordType === EntryType.INPUT_REGULAR) {
    return '999999999';
  }

  return t.vatNumber ?? '0';
}

export function getReferenceForTransaction(t: RawVatReportRecord): string {
  if (t.pcn874RecordType === EntryType.INPUT_IMPORT) {
    return '0';
  }
  if (t.pcn874RecordType === EntryType.INPUT_PETTY_CASH) {
    return '1';
  }
  if (t.documentSerial) {
    return t.documentSerial;
  }
  if (
    t.pcn874RecordType === EntryType.SALE_UNIDENTIFIED_CUSTOMER ||
    t.pcn874RecordType === EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT
  ) {
    return '1';
  }
  return '0';
}

export function getTotalVAT(t: RawVatReportRecord): number {
  if (
    t.pcn874RecordType === EntryType.SALE_ZERO_OR_EXEMPT ||
    t.pcn874RecordType === EntryType.SALE_UNIDENTIFIED_ZERO_OR_EXEMPT ||
    t.pcn874RecordType === EntryType.SALE_EXPORT
  ) {
    return 0;
  }
  return Math.round(Math.abs(Number(t.roundedVATToAdd ?? 0)));
}

/**
 * The order of a month's PCN874 records: by invoice date, then by what the line itself shows (entry
 * type, VAT id, reference, amounts) and last by the document's id. Every key is part of the
 * record, so the same documents always give the same file. A date alone left documents of one day
 * in the order their tax adjustments happened to finish, which differs from one server to another,
 * and a saved file then read as changed.
 */
const comparePcnRecords = (
  a: { transaction: ExtendedPCNTransaction; documentId: string | null | undefined },
  b: { transaction: ExtendedPCNTransaction; documentId: string | null | undefined },
): number => {
  const x = a.transaction;
  const y = b.transaction;
  return (
    x.invoiceDate.localeCompare(y.invoiceDate) ||
    x.entryType.localeCompare(y.entryType) ||
    (x.vatId ?? '').localeCompare(y.vatId ?? '') ||
    (x.refNumber ?? '').localeCompare(y.refNumber ?? '') ||
    x.invoiceSum - y.invoiceSum ||
    x.totalVat - y.totalVat ||
    (a.documentId ?? '').localeCompare(b.documentId ?? '')
  );
};

export const transactionsFromVatReportRecords = (
  vatRecords: RawVatReportRecord[],
): ExtendedPCNTransaction[] => {
  const transactions: Array<{
    transaction: ExtendedPCNTransaction;
    documentId: string | null | undefined;
  }> = [];
  for (const t of vatRecords) {
    if (!t.documentDate) {
      log('info', 'pcn-document-without-date-skipped', { documentId: t.documentId });
      continue;
    }
    const entryType = getEntryTypeByRecord(t);

    const transaction: ExtendedPCNTransaction = {
      entryType,
      vatId: getVatIdForTransaction(t),
      invoiceDate: t.documentDate.replaceAll('-', ''),
      refGroup: '0000',
      refNumber: getReferenceForTransaction(t),
      totalVat: getTotalVAT(t),
      invoiceSum: Math.round(Number(t.localAmountBeforeVAT)),
      isProperty: t.isProperty,
      allocationNumber: t.allocationNumber ?? undefined,
    };
    transactions.push({ transaction, documentId: t.documentId });
  }
  return transactions.sort(comparePcnRecords).map(({ transaction }) => transaction);
};

/**
 * Whether two PCN874 files report the same thing: the same header and the same record lines, in
 * any order. A file saved before the record order was fixed can list one day's documents in
 * another order; that alone is not a change.
 */
export const isSamePcn874Content = (a: string, b: string): boolean => {
  if (a === b) {
    return true;
  }
  const lines = (content: string) => content.replace(/\r\n/g, '\n').split('\n');
  const [headerA, ...recordsA] = lines(a);
  const [headerB, ...recordsB] = lines(b);
  if (headerA !== headerB || recordsA.length !== recordsB.length) {
    return false;
  }
  const sortedB = [...recordsB].sort();
  return [...recordsA].sort().every((line, index) => line === sortedB[index]);
};

/**
 * The records a PCN874 file is built from: the business's whole month, with no charge-type
 * filter and without the VAT report screen's charge buckets.
 *
 * A file that silently left out a document would under-report the month, so by default this
 * rejects when any VAT-relevant document lacks an amount, currency or date. Pass
 * `skipIncompleteDocuments` to get the records that could be computed instead, the way the VAT
 * report screen shows them (it lists those documents' charges under `missingInfo`).
 */
export async function getPcn874VatRecords(
  injector: Injector,
  businessId: string,
  monthDate: TimelessDateString,
  { skipIncompleteDocuments = false }: { skipIncompleteDocuments?: boolean } = {},
): Promise<RawVatReportRecord[]> {
  const { income, expenses, incompleteDocuments } = await getVatRecords(
    { filters: { monthDate, financialEntityId: businessId } },
    injector,
    { includeChargeBuckets: false },
  );
  // A document that belongs to no month (no date at all) is listed on the report and refuses nothing.
  const blocking = incompleteDocumentsOfTheMonth(incompleteDocuments);
  if (!skipIncompleteDocuments && blocking.length) {
    throw new Error(
      `Cannot build the PCN874 records for ${monthDate}: ${describeIncompleteVatReportDocuments(blocking)}`,
    );
  }
  return [...income, ...expenses];
}

/**
 * Records behind the VAT report `summary`. The summary is the filed figure, so it always covers
 * the same unfiltered month as the PCN874 file. A report requested without a charge-type filter
 * already holds exactly those records and they are reused; a filtered one holds only part of the
 * month, so the month is fetched again the way `getPcn874String` fetches it.
 */
export async function getVatReportSummaryRecords(
  report: VatReportResultProto,
  injector: Injector,
): Promise<RawVatReportRecord[]> {
  const { filters } = report;
  if (!filters?.chargesType || filters.chargesType === 'ALL') {
    return [...report.income, ...report.expenses];
  }
  // Same records the unfiltered report would hold: documents it could not compute are skipped
  // there too, and their charges are listed under `missingInfo`.
  return getPcn874VatRecords(
    injector,
    filters.financialEntityId,
    startOfTimelessMonth(filters.monthDate),
    { skipIncompleteDocuments: true },
  );
}

export async function getPcn874String(
  injector: Injector,
  businessId: string,
  rawMonthDate: TimelessDateString,
) {
  const monthDate = startOfTimelessMonth(rawMonthDate);
  const financialEntity = await injector
    .get(BusinessesProvider)
    .getBusinessByIdLoader.load(businessId);
  if (!financialEntity?.vat_number) {
    throw new Error(`Business entity ${businessId} has no VAT number`);
  }
  const vatRecords = await getPcn874VatRecords(injector, businessId, monthDate);
  const reportMonth = getTimelessDateYearMonth(monthDate).replace('-', '');
  const reportContent = generatePcnFromVatRecords(
    vatRecords,
    financialEntity.vat_number,
    reportMonth,
  );

  return { reportContent, monthDate, reportMonth, financialEntity };
}

const generatePcnFromVatRecords = (
  vatRecords: RawVatReportRecord[],
  vatNumber: string,
  reportMonth: string,
) => {
  if (!yearMonthValidator(reportMonth)) {
    throw new Error(
      `Expected reportMonth to be legit date formed as YYYYMM, received "${reportMonth}"`,
    );
  }

  if (!idValidator(vatNumber, 9)) {
    throw new Error(`Expected vatNumber to be 9 digits, received "${vatNumber}"`);
  }

  const transactions = transactionsFromVatReportRecords(vatRecords);

  const header = getHeaderDataFromRecords(transactions, vatNumber, reportMonth);

  const reportContent = pcnGenerator(header, transactions, { strict: false });

  return reportContent;
};
