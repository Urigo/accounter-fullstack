import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { Currency, DocumentType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  hashStringToInt,
  instantToTimelessDate,
  timelessDateToTenantInstant,
  timelessDateToUtcDate,
  utcDateToTimelessDate,
  type OptionalOwnerId,
} from '../../../shared/helpers/index.js';
import type {
  LedgerProto,
  StrictLedgerProto,
  TimelessDateString,
} from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { CloudinaryProvider, type CloudinaryResourceType } from '../../app-providers/cloudinary.js';
import { DeelClientProvider } from '../../app-providers/deel/deel-client.provider.js';
import type {
  Invoice,
  PaymentBreakdownRecord,
  PaymentReceipts,
} from '../../app-providers/deel/schemas.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { uploadToCloudinary } from '../../documents/helpers/upload.helper.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import type {
  IGetDocumentsByChargeIdResult,
  IInsertDocumentsParams,
  IUpdateDocumentParams,
} from '../../documents/types.js';
import { FinancialEntitiesProvider } from '../../financial-entities/providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import { DeelContractsProvider } from '../providers/deel-contracts.provider.js';
import { DeelInvoicesProvider } from '../providers/deel-invoices.provider.js';
import type {
  IGetEmployeeIDsByContractIdsResult,
  IGetInvoicesByIdsResult,
  IGetInvoicesByIssueDatesResult,
  IInsertDeelInvoiceRecordsParams,
  IUpdateDeelInvoiceRecordsParams,
} from '../types.js';
import { billsWorker, NON_WORKER_BILLING_TYPES } from './billing-types.js';
import {
  insertDeelMiscExpenses,
  isCreditsPurchase,
  PREPAID_BILLING_CONTRACT_TYPE,
  type DeelBookkeepingSettings,
  type DeelMiscExpense,
} from './deel-bookkeeping.helper.js';

/**
 * The Deel business of a tenant whose Deel integration has none set: the one the Deel documents
 * were recorded against before it could be set, kept so those tenants work unchanged.
 */
export const DEFAULT_DEEL_BUSINESS_ID = '8d34f668-7233-4ce3-9c9c-82550b0839ff';

/**
 * The accounts the Deel sync books to, from the tenant's Deel integration: its business (see
 * `getDeelBusinessId`), and the tax categories credits are booked to, each null while not set.
 * The provider statuses are read once per operation.
 */
export async function getDeelBookkeepingSettings(
  injector: Injector,
): Promise<DeelBookkeepingSettings> {
  const statuses = await injector.get(ProviderCredentialsProvider).getProviderStatuses();
  const deel = statuses.find(status => status.provider === 'deel');
  return {
    deelBusinessId: deel?.businessId ?? DEFAULT_DEEL_BUSINESS_ID,
    prepaidCreditsTaxCategoryId: deel?.prepaidCreditsTaxCategoryId ?? null,
    feesTaxCategoryId: deel?.feesTaxCategoryId ?? null,
  };
}

/**
 * The business that represents Deel in the tenant's books: the one set on the tenant's Deel
 * integration (`provider_credentials.business_id`), or `DEFAULT_DEEL_BUSINESS_ID` while none is.
 * The provider statuses are read once per operation.
 */
export async function getDeelBusinessId(injector: Injector): Promise<string> {
  return (await getDeelBookkeepingSettings(injector)).deelBusinessId;
}

export function isDeelDocument(
  document: IGetDocumentsByChargeIdResult,
  deelBusinessId: string,
): boolean {
  const isDeelSide =
    document.creditor_id === deelBusinessId || document.debtor_id === deelBusinessId;
  const isFinancialDocument =
    document.type === 'INVOICE' ||
    document.type === 'INVOICE_RECEIPT' ||
    document.type === 'CREDIT_INVOICE';

  return isDeelSide && isFinancialDocument;
}

/**
 * The Deel invoice records a Deel document dated `date` may come from. A document is dated on the
 * tenant's calendar day of its invoice's `issued_at` instant. Documents recorded before that was
 * so carry the UTC day of an `issued_at` that was stored 7 hours late, so a record whose stored
 * `issued_at` falls on `date` in UTC is one of them too.
 */
export async function getDeelInvoicesIssuedOn(
  injector: Injector,
  date: TimelessDateString,
): Promise<IGetInvoicesByIssueDatesResult[]> {
  const nextDate = addDaysToTimelessDate(date, 1);
  const tenantDayStart = timelessDateToTenantInstant(date);
  const tenantDayEnd = timelessDateToTenantInstant(nextDate);
  const utcDayStart = timelessDateToUtcDate(date);
  const utcDayEnd = timelessDateToUtcDate(nextDate);
  const from = new Date(Math.min(tenantDayStart.getTime(), utcDayStart.getTime()));
  const to = new Date(Math.max(tenantDayEnd.getTime(), utcDayEnd.getTime()) - 1);

  const records = await injector.get(DeelInvoicesProvider).getInvoicesByIssueDates(from, to);
  return records.filter(
    record =>
      instantToTimelessDate(record.issued_at) === date ||
      utcDateToTimelessDate(record.issued_at) === date,
  );
}

export async function getDeelEmployeeId(
  injector: Injector,
  document: IGetDocumentsByChargeIdResult,
  ledgerEntry: StrictLedgerProto,
  ledgerEntries: LedgerProto[],
  updateLedgerBalance: (entry: LedgerProto) => void,
  deelBusinessId: string,
): Promise<void> {
  if (!isDeelDocument(document, deelBusinessId)) {
    return;
  }

  const isDeelCreditor = ledgerEntry.creditAccountID1 === deelBusinessId;
  // naive fetch employee id from deel
  let employeeId = await injector
    .get(DeelContractsProvider)
    .getEmployeeIdByDocumentIdLoader.load(document.id);

  if (!employeeId && document.date && document.type) {
    // figure out through deel records issued on the document's day
    const records = await getDeelInvoicesIssuedOn(injector, document.date);

    const matchingRecord = records.find(r => {
      if (r.label !== document.serial_number) {
        return false;
      }
      if (r.currency !== document.currency_code) {
        return false;
      }
      if (Number(r.total) !== document.total_amount) {
        if (records.length === 1) {
          return false;
        }
        const spreadRecords = records.filter(r => r.label === document.serial_number);
        if (spreadRecords.length === 1) {
          return false;
        }
        const totalAmount = spreadRecords.reduce((acc, r) => acc + Number(r.amount), 0);
        if (totalAmount !== document.total_amount) {
          return false;
        }
      }
      return true;
    });
    // a Deel fee billed on a worker's contract is not that worker's cost
    if (matchingRecord?.contract_id && billsWorker(matchingRecord.billing_type)) {
      employeeId = await injector
        .get(DeelContractsProvider)
        .getEmployeeIDByContractIdLoader.load(matchingRecord.contract_id);
    }
  }

  if (employeeId) {
    // get employee tax category
    const taxCategoryId = await injector
      .get(TaxCategoriesProvider)
      .taxCategoryByBusinessIDsLoader.load(employeeId)
      .then(taxCategory => taxCategory?.id);
    let newEntry: LedgerProto;
    if (isDeelCreditor) {
      newEntry = {
        ...ledgerEntry,
        debitAccountID1: employeeId,
      };
      ledgerEntry.creditAccountID1 = employeeId;
      ledgerEntry.debitAccountID1 = taxCategoryId ?? ledgerEntry.debitAccountID1;
    } else {
      newEntry = {
        ...ledgerEntry,
        creditAccountID1: employeeId,
      };
      ledgerEntry.creditAccountID1 = taxCategoryId ?? ledgerEntry.creditAccountID1;
      ledgerEntry.debitAccountID1 = employeeId;
    }
    updateLedgerBalance(newEntry);
    ledgerEntries.push(newEntry);
  }

  return;
}

type Prefixer<Type> = {
  [Property in keyof Type as `breakdown_${string & Property}`]: Type[Property];
};
export type PrefixedBreakdown = Prefixer<PaymentBreakdownRecord & { receipt_id: string }>;
export type DeelInvoiceMatch = Invoice & PrefixedBreakdown;

export const createDeelInvoiceMatchFromUnmatchedInvoice = (invoice: Invoice): DeelInvoiceMatch => ({
  ...invoice,
  breakdown_receipt_id: '',
  breakdown_adjustment: '0.00',
  breakdown_approve_date: '',
  breakdown_approvers: '',
  breakdown_bonus: '0.00',
  breakdown_commissions: '0.00',
  breakdown_contract_country: '',
  breakdown_contract_id: null,
  breakdown_contract_start_date: '',
  breakdown_contract_type: '',
  breakdown_contractor_email: '',
  breakdown_contractor_employee_name: '',
  breakdown_contractor_pic_url: null,
  breakdown_contractor_unique_identifier: '',
  breakdown_currency: '',
  breakdown_date: '',
  breakdown_deductions: '0.00',
  breakdown_expenses: '0.00',
  breakdown_frequency: '',
  breakdown_general_ledger_account: '',
  breakdown_group_id: '',
  breakdown_invoice_id: '',
  breakdown_others: '0.00',
  breakdown_overtime: '0.00',
  breakdown_payment_currency: invoice.currency,
  breakdown_payment_date: '',
  breakdown_pro_rata: '0.00',
  breakdown_processing_fee: '0.00',
  breakdown_work: '0.00',
  breakdown_total: '',
  breakdown_total_payment_currency: invoice.amount,
});

/**
 * The type of a Deel invoice's document: a refunded invoice is credited back. A prepaid credits
 * purchase is a tax invoice too, booked as a fee paid in advance (see `getCreditPurchaseBookings`).
 */
export function getDeelDocumentType(status: string): DocumentType {
  if (status === 'refunded') {
    return DocumentType.CreditInvoice;
  }
  return DocumentType.Invoice;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** The services Deel bills its own fees under, by breakdown contract type */
const FEE_SERVICES: Readonly<Record<string, string>> = {
  payment_processing_fee: 'Payment processing fee',
  eor_management_fee: 'EOR management fee',
  ic_contract_fees: 'Contractor fees',
};

/** Whether a Deel invoice is one of Deel's own fees, by its billing type or its payment row */
function isDeelFeeInvoice(
  match: Pick<
    DeelInvoiceMatch,
    'billing_type' | 'breakdown_contract_type' | 'breakdown_contractor_employee_name'
  >,
): boolean {
  return (
    match.billing_type === 'FEE' ||
    isFeeContractType(match.breakdown_contract_type) ||
    /\bfees?\b/i.test(match.breakdown_contractor_employee_name)
  );
}

/**
 * What a Deel invoice bills for. A fee's payment row names the fee ("Deel platform fee",
 * "IC contract fees - (<contract id>)"), which is used without the contract id; a fee without such
 * a name goes by its contract type.
 */
function describeDeelService(match: DeelInvoiceMatch): string {
  if (isCreditsPurchase(match)) {
    return 'Prepaid credits';
  }
  if (match.billing_type === 'RESERVE') {
    return 'Deposit';
  }
  if (isDeelFeeInvoice(match)) {
    const feeName = match.breakdown_contractor_employee_name
      .replace(/\s*-\s*\(.*\)\s*$/, '')
      .trim();
    if (/\bfees?\b/i.test(feeName)) {
      return feeName;
    }
    return FEE_SERVICES[match.breakdown_contract_type] ?? 'Deel fees';
  }
  if (match.breakdown_contract_type === 'eor') {
    return 'Payroll';
  }
  return 'Work';
}

/** The worker a payment row names, without the word "Deel" (EOR rows read "Deel <name>") */
function breakdownWorkerName(match: DeelInvoiceMatch): string | null {
  if (isCreditsPurchase(match) || isDeelFeeInvoice(match)) {
    return null;
  }
  const name = match.breakdown_contractor_employee_name
    .replace(/\bdeel\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name || null;
}

/**
 * The description of a Deel invoice's document: `<worker> - <service> for <Month YYYY>`, for
 * example `Alice Example - Work for October 2025` or `Alice Example - EOR management fee for
 * October 2025`.
 *
 * - The worker is the one the invoice's payment row names. A fee's row names the fee instead, and
 *   an invoice without a payment has no row, so for those it is `workerName`, the worker of the
 *   invoice's contract. A prepaid credits purchase, and an invoice with no worker either way (a
 *   fee billed on no contract), is `<service> for <Month YYYY>`.
 * - The service is what the invoice bills: a worker's `Work` (`Payroll` for an employer-of-record
 *   employee), a fee by its name, a `Deposit` or `Prepaid credits`. Deel's invoice API carries no
 *   description of its own.
 * - The month is the one the invoice was issued in, on the tenant's calendar.
 */
export function getDeelDocumentDescription(
  match: DeelInvoiceMatch,
  workerName: string | null = null,
): string {
  // a credits purchase is no worker's, whatever contract it carries
  const name = isCreditsPurchase(match)
    ? null
    : (breakdownWorkerName(match) ?? (workerName?.trim() || null));
  const issuedOn = instantToTimelessDate(new Date(match.issued_at));
  const [year, month] = issuedOn.split('-').map(Number);
  const description = `${describeDeelService(match)} for ${MONTH_NAMES[month - 1]} ${year}`;
  return name ? `${name} - ${description}` : description;
}

/**
 * The name of the worker of a Deel invoice's contract: the name of the worker's business, or the
 * contractor name Deel gave for a contract still linked to the tenant's Deel business (see
 * `validateContracts`). Null for an invoice without a contract, or one whose worker is unknown; a
 * failed lookup is logged and is null too, as the name only describes the document.
 */
export async function getDeelContractWorkerName(
  injector: Injector,
  contractId: string | null,
  deelBusinessId: string,
): Promise<string | null> {
  if (!contractId) {
    return null;
  }
  try {
    const worker = await injector
      .get(DeelContractsProvider)
      .getEmployeeByContractIdLoader.load(contractId);
    if (!worker) {
      return null;
    }
    if (worker.business_id && worker.business_id !== deelBusinessId) {
      const business = await injector
        .get(FinancialEntitiesProvider)
        .getFinancialEntityByIdLoader.load(worker.business_id);
      if (business?.name) {
        return business.name;
      }
    }
    return worker.contractor_name || null;
  } catch (error) {
    console.warn(`Could not find the worker of Deel contract ${contractId}: ${error}`);
    return null;
  }
}

/** A Deel invoice's document, before the charge it is recorded on is known */
export type DeelInvoiceDocument = Omit<IInsertDocumentsParams['documents'][number], 'chargeId'>;

type DeelUploadedFile = {
  publicId: string;
  resourceType: CloudinaryResourceType;
};

async function prepareDeelInvoiceDocumentWithUpload(
  injector: Injector,
  match: DeelInvoiceMatch,
  { ownerId, deelBusinessId }: { ownerId: string; deelBusinessId: string },
): Promise<{ document: DeelInvoiceDocument; upload: DeelUploadedFile }> {
  try {
    // fetch file from Deel
    const file = await injector.get(DeelClientProvider).getSalaryInvoiceFile(match.id);

    const fileHashPromise = file.text().then(content => hashStringToInt(content).toString());

    // upload file to cloudinary
    const fileUrlsPromise = uploadToCloudinary(injector, file, ownerId);

    const workerNamePromise =
      isCreditsPurchase(match) || breakdownWorkerName(match)
        ? Promise.resolve(null)
        : getDeelContractWorkerName(injector, match.contract_id, deelBusinessId);

    const [{ fileUrl, imageUrl, publicId, resourceType }, fileHash, workerName] = await Promise.all(
      [fileUrlsPromise, fileHashPromise, workerNamePromise],
    );

    return {
      upload: { publicId, resourceType },
      document: {
        ownerId,
        image: imageUrl ?? null,
        file: fileUrl ?? null,
        documentType: getDeelDocumentType(match.status),
        serialNumber: match.label,
        // the tenant's calendar day of the `issued_at` instant
        date: instantToTimelessDate(new Date(match.issued_at)),
        amount: Number(match.breakdown_total_payment_currency),
        currencyCode: match.breakdown_payment_currency as Currency,
        // Deel documents the VAT total as nullable; a missing total is recorded as no VAT
        vat: Number(match.vat_total ?? 0),
        vatReportDateOverride: null,
        noVatAmount: null,
        debtorId: ownerId,
        creditorId: deelBusinessId,
        allocationNumber: null,
        exchangeRateOverride: null,
        fileHash,
        description: getDeelDocumentDescription(match, workerName),
        // the Deel invoice ID: `getDocumentsByDeelInvoiceIdLoader` finds an invoice's documents by it
        remarks: match.id,
      },
    };
  } catch (error) {
    const message = 'Error uploading Deel invoice';
    console.error(`${message}: ${error}`);
    throw new Error(message, { cause: error });
  }
}

/**
 * Downloads a Deel invoice's file, uploads it, and builds the document the invoice is recorded as:
 * issued by the tenant's Deel business to its owner. Runs before the transaction that inserts the
 * document, so that no download or upload holds its connection open.
 */
export async function prepareDeelInvoiceDocument(
  injector: Injector,
  match: DeelInvoiceMatch,
  { ownerId, deelBusinessId }: { ownerId: string; deelBusinessId: string },
): Promise<DeelInvoiceDocument> {
  return (await prepareDeelInvoiceDocumentWithUpload(injector, match, { ownerId, deelBusinessId }))
    .document;
}

function nullifyEmptyStrings(raw: string | null) {
  return raw === '' ? null : raw;
}

/**
 * Breakdown contract types of Deel's own fees. Their rows may carry a worker's `contract_id`, but
 * they are not that worker's cost and their contractor fields are blank or placeholders.
 */
const FEE_CONTRACT_TYPES: readonly string[] = [
  'payment_processing_fee',
  'eor_management_fee',
  'ic_contract_fees',
  'unknown',
];

function isFeeContractType(contractType: string): boolean {
  return FEE_CONTRACT_TYPES.includes(contractType);
}

function nullifyFeeInvoices(contractType: string, contractId: string | null): string | null {
  if (isFeeContractType(contractType)) {
    return null;
  }
  return contractId;
}

export function convertMatchToDeelInvoiceRecord(
  match: DeelInvoiceMatch,
  documentId: string,
): OptionalOwnerId<IInsertDeelInvoiceRecordsParams> {
  return {
    adjustment: match.breakdown_adjustment,
    amount: match.amount,
    approveDate: nullifyEmptyStrings(match.breakdown_approve_date),
    approvers: match.breakdown_approvers,
    billingType: match.billing_type,
    bonus: match.breakdown_bonus,
    commissions: match.breakdown_commissions,
    contractCountry: nullifyEmptyStrings(match.breakdown_contract_country),
    contractId: nullifyFeeInvoices(match.breakdown_contract_type, match.contract_id),
    contractStartDate: nullifyEmptyStrings(match.breakdown_contract_start_date),
    contractType: nullifyEmptyStrings(match.breakdown_contract_type),
    contractorEmail: nullifyEmptyStrings(match.breakdown_contractor_email),
    contractorEmployeeName: match.breakdown_contractor_employee_name,
    contractorUniqueIdentifier: nullifyEmptyStrings(match.breakdown_contractor_unique_identifier),
    createdAt: match.created_at,
    currency: match.currency as Currency,
    deductions: match.breakdown_deductions,
    // Deel documents the fee as optional and nullable, but the column is required: no fee is 0
    deelFee: match.deel_fee ?? '0.00',
    documentId,
    documentType: match.document_type,
    dueDate: match.due_date,
    expenses: match.breakdown_expenses,
    frequency: nullifyEmptyStrings(match.breakdown_frequency),
    generalLedgerAccount: nullifyEmptyStrings(match.breakdown_general_ledger_account),
    groupId: nullifyEmptyStrings(match.breakdown_group_id),
    id: match.id,
    isOverdue: match.is_overdue,
    issuedAt: match.issued_at,
    label: match.label,
    others: match.breakdown_others,
    overtime: match.breakdown_overtime,
    paidAt: match.paid_at,
    paymentCurrency: match.breakdown_payment_currency as Currency,
    paymentId: match.breakdown_receipt_id,
    processingFee: match.breakdown_processing_fee,
    proRata: match.breakdown_pro_rata,
    status: match.status,
    total: match.total,
    totalPaymentCurrency: match.breakdown_total_payment_currency,
    vatId: nullifyEmptyStrings(match.vat_id),
    vatPercentage: nullifyEmptyStrings(match.vat_percentage),
    vatTotal: match.vat_total,
    work: match.breakdown_work,
    recipientLegalEntityId: match.recipient_legal_entity_id ?? null,
  };
}

export function convertMatchToPartialDeelInvoiceRecord(
  match: DeelInvoiceMatch,
): IUpdateDeelInvoiceRecordsParams {
  const updateParams: IUpdateDeelInvoiceRecordsParams = {
    id: match.id,
    adjustment: match.breakdown_adjustment,
    approveDate: nullifyEmptyStrings(match.breakdown_approve_date),
    approvers: match.breakdown_approvers,
    bonus: match.breakdown_bonus,
    commissions: match.breakdown_commissions,
    contractCountry: nullifyEmptyStrings(match.breakdown_contract_country),
    contractId: nullifyFeeInvoices(match.breakdown_contract_type, match.contract_id),
    contractStartDate: nullifyEmptyStrings(match.breakdown_contract_start_date),
    contractType: nullifyEmptyStrings(match.breakdown_contract_type),
    contractorEmail: nullifyEmptyStrings(match.breakdown_contractor_email),
    contractorEmployeeName: match.breakdown_contractor_employee_name,
    contractorUniqueIdentifier: nullifyEmptyStrings(match.breakdown_contractor_unique_identifier),
    deductions: match.breakdown_deductions,
    expenses: match.breakdown_expenses,
    frequency: nullifyEmptyStrings(match.breakdown_frequency),
    generalLedgerAccount: nullifyEmptyStrings(match.breakdown_general_ledger_account),
    groupId: nullifyEmptyStrings(match.breakdown_group_id),
    others: match.breakdown_others,
    overtime: match.breakdown_overtime,
    paymentCurrency: match.breakdown_payment_currency as Currency,
    paymentId: match.breakdown_receipt_id,
    processingFee: match.breakdown_processing_fee,
    proRata: match.breakdown_pro_rata,
    totalPaymentCurrency: match.breakdown_total_payment_currency,
    work: match.breakdown_work,
  };
  return updateParams;
}

const MONTH_ABBREVIATIONS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Whether a breakdown row is one of Deel's own fees (a platform, processing, management or
 * contract fee) rather than a worker's pay: by its contract type, its invoice's billing type, or,
 * for fee rows that carry neither, by its name.
 */
function isDeelFeeRow(row: DecoratedPaymentBreakdown, invoice: Invoice | undefined): boolean {
  return (
    isFeeContractType(row.contract_type) ||
    invoice?.billing_type === 'FEE' ||
    /\bfees?\b/i.test(row.contractor_employee_name)
  );
}

/** A worker's first name as a breakdown row shows it, without the word "Deel" */
function workerFirstName(employeeName: string): string | null {
  const [firstName] = employeeName
    .replace(/\bdeel\b/gi, ' ')
    .trim()
    .split(/\s+/);
  return firstName || null;
}

/**
 * The month most of the dates fall in, as "Mon YYYY" (the later month on a tie), on the tenant's
 * calendar.
 */
function describeMonth(isoDates: ReadonlyArray<string | null | undefined>): string | null {
  const counts = new Map<string, number>();
  for (const isoDate of isoDates) {
    const instant = isoDate ? new Date(isoDate) : null;
    if (!instant || Number.isNaN(instant.getTime())) {
      continue;
    }
    // `yyyy-mm`
    const month = instantToTimelessDate(instant).slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  let commonest: { month: string; count: number } | null = null;
  for (const [month, count] of counts) {
    if (
      !commonest ||
      count > commonest.count ||
      (count === commonest.count && month > commonest.month)
    ) {
      commonest = { month, count };
    }
  }
  if (!commonest) {
    return null;
  }
  const [year, monthNumber] = commonest.month.split('-').map(Number);
  return `${MONTH_ABBREVIATIONS[monthNumber - 1]} ${year}`;
}

/**
 * The description of a new Deel payment receipt's charge:
 * `Deel <Mon YYYY> <CUR> payroll — <first names> · <receipt label>`, for example
 * `Deel Nov 2025 USD payroll — Alice, Bob · REC-0001`.
 *
 * - The names are the first names of every worker the receipt's breakdown lists, contractors and
 *   employer-of-record employees alike, each once, in alphabetical order. Deel's fee rows and the
 *   word "Deel" are left out.
 * - A receipt with nothing but fee rows is `Deel <Mon YYYY> <CUR> fees · <receipt label>`.
 * - The month is the one most of the receipt's invoices were issued in (a row of an invoice not
 *   fetched counts by its breakdown date), falling back to the receipt's payment date. The currency
 *   is the receipt's payment currency.
 * - A part Deel does not provide is left out.
 */
export function getDeelChargeDescription(
  receipt: PaymentReceipts,
  paymentBreakdowns: readonly DecoratedPaymentBreakdown[],
  invoices: readonly Invoice[],
): string {
  const invoicesById = new Map(invoices.map(invoice => [invoice.id, invoice]));
  const rows = paymentBreakdowns
    .filter(row => row.receipt_id === receipt.id)
    .map(row => ({ row, invoice: invoicesById.get(row.invoice_id) }));
  const workerRows = rows.filter(
    ({ row, invoice }) =>
      !isDeelFeeRow(row, invoice) &&
      row.contract_type !== PREPAID_BILLING_CONTRACT_TYPE &&
      !NON_WORKER_BILLING_TYPES.includes(invoice?.billing_type ?? ''),
  );
  const isFeesOnly =
    rows.length > 0 && rows.every(({ row, invoice }) => isDeelFeeRow(row, invoice));

  const names = [
    ...new Set(
      workerRows
        .map(({ row }) => workerFirstName(row.contractor_employee_name))
        .filter((name): name is string => !!name),
    ),
  ].sort((a, b) => a.localeCompare(b, 'en'));

  const datedRows = workerRows.length > 0 ? workerRows : rows;
  const month =
    describeMonth(datedRows.map(({ row, invoice }) => invoice?.issued_at ?? row.date)) ??
    describeMonth([receipt.paid_at ?? receipt.created_at]);
  const currency = receipt.payment_currency || rows[0]?.row.payment_currency || null;
  const label = receipt.label || receipt.deel_reference || null;

  const heading = ['Deel', month, currency, isFeesOnly ? 'fees' : 'payroll']
    .filter(Boolean)
    .join(' ');
  const workers = names.length > 0 ? ` — ${names.join(', ')}` : '';
  return `${heading}${workers}${label ? ` · ${label}` : ''}`;
}

/** A recorded Deel invoice whose status or amounts Deel has changed since it was recorded */
export type ChangedDeelInvoice = {
  /** The invoice as Deel returns it now */
  invoice: Invoice;
  /** Its stored invoice record */
  record: IGetInvoicesByIdsResult;
};

/** Compares two Deel amounts by value ("1000" is "1000.00"), a missing amount being 0 */
function isSameAmount(stored: string | null, received: string | null | undefined): boolean {
  return Number(stored ?? 0) === Number(received ?? 0);
}

/**
 * The update that brings a stored Deel invoice record's status, amounts and billing type in line with the
 * invoice Deel returns now, or null when they already are. Only the fields that changed are set.
 */
export function getDeelInvoiceRecordChanges(
  record: IGetInvoicesByIdsResult,
  invoice: Invoice,
): IUpdateDeelInvoiceRecordsParams | null {
  const changes: IUpdateDeelInvoiceRecordsParams = {};
  if (record.status !== invoice.status) {
    changes.status = invoice.status;
  }
  if (!isSameAmount(record.amount, invoice.amount)) {
    changes.amount = invoice.amount;
    if (!record.payment_id) {
      // a record without a payment carries the invoice amount as its payment total (see
      // `createDeelInvoiceMatchFromUnmatchedInvoice`)
      changes.totalPaymentCurrency = invoice.amount;
    }
  }
  if (!isSameAmount(record.total, invoice.total)) {
    changes.total = invoice.total;
  }
  // the update keeps a column whose value is null, so a total or fee that is gone is set to 0
  if (!isSameAmount(record.vat_total, invoice.vat_total)) {
    changes.vatTotal = invoice.vat_total ?? '0.00';
  }
  if (!isSameAmount(record.deel_fee, invoice.deel_fee)) {
    changes.deelFee = invoice.deel_fee ?? '0.00';
  }
  // Deel sends no payment date for an unpaid invoice; the stored one is kept, as the column is
  // required
  if (invoice.paid_at && new Date(invoice.paid_at).getTime() !== record.paid_at.getTime()) {
    changes.paidAt = invoice.paid_at;
  }
  if (record.is_overdue !== invoice.is_overdue) {
    changes.isOverdue = invoice.is_overdue;
  }
  // a record stored before the billing type was, or one Deel has reclassified since
  if (invoice.billing_type && record.billing_type !== invoice.billing_type) {
    changes.billingType = invoice.billing_type;
  }

  return Object.keys(changes).length > 0 ? { id: record.id, ...changes } : null;
}

/**
 * The update that carries a Deel invoice's change to its document, or null when the document is
 * not affected. A document field is set only when the value the invoice record gave it changes,
 * so a field edited by hand is left alone while Deel's value for it stays the same.
 *
 * - The type follows the status: a refunded invoice becomes a credit invoice.
 * - The VAT is the invoice's VAT total.
 * - The amount is the invoice amount only on a document without a payment. A paid invoice's
 *   document carries its payment breakdown's total, which the invoice does not change.
 */
export function getDeelDocumentChanges(
  record: IGetInvoicesByIdsResult,
  invoice: Invoice,
): Omit<IUpdateDocumentParams, 'documentId'> | null {
  const changes: Omit<IUpdateDocumentParams, 'documentId'> = {};
  const recordedType = getDeelDocumentType(record.status);
  const type = getDeelDocumentType(invoice.status);
  if (type !== recordedType) {
    changes.type = type;
  }
  if (!record.payment_id && !isSameAmount(record.amount, invoice.amount)) {
    changes.totalAmount = Number(invoice.amount);
  }
  if (!isSameAmount(record.vat_total, invoice.vat_total)) {
    changes.vatAmount = Number(invoice.vat_total ?? 0);
  }

  return Object.keys(changes).length > 0 ? changes : null;
}

export type RefreshedDeelInvoice = {
  /** The charge of the invoice's document, when the document changed */
  chargeId: string | null;
  /** True when the invoice's document was updated too */
  documentChanged: boolean;
};

/**
 * Brings a recorded Deel invoice up to date with Deel: its record's status and amounts and, when
 * they affect it, its document's type and amounts (see `getDeelDocumentChanges`), in one
 * transaction.
 */
export async function refreshDeelInvoiceRecord(
  injector: Injector,
  { invoice, record }: ChangedDeelInvoice,
): Promise<RefreshedDeelInvoice> {
  try {
    const recordChanges = getDeelInvoiceRecordChanges(record, invoice);
    if (!recordChanges) {
      return { chargeId: null, documentChanged: false };
    }
    const documentChanges = getDeelDocumentChanges(record, invoice);
    const documentsProvider = injector.get(DocumentsProvider);
    // loading the document here keeps the update's own cache-invalidating read out of the
    // transaction; a document deleted since is not recreated
    const document =
      documentChanges && record.document_id
        ? await documentsProvider.getDocumentsByIdLoader.load(record.document_id)
        : undefined;

    await injector.get(TenantAwareDBClient).transaction(async client => {
      await injector.get(DeelInvoicesProvider).updateDeelInvoiceRecords(recordChanges, client);
      if (document && documentChanges) {
        await documentsProvider.updateDocument(
          { documentId: document.id, ...documentChanges },
          client,
        );
      }
    });

    return document
      ? { chargeId: document.charge_id, documentChanged: true }
      : { chargeId: null, documentChanged: false };
  } catch (error) {
    const message = `Error refreshing Deel invoice ${invoice.id}`;
    console.error(`${message}: ${error}`);
    throw new Error(message, { cause: error });
  }
}

/**
 * The Deel invoices to process: the ones not recorded yet, the recorded ones still without a
 * payment, and the recorded ones whose status or amounts Deel has changed since. Throws when an
 * invoice belongs to a contract missing from the DB.
 */
export async function fetchAndFilterInvoices(injector: Injector) {
  try {
    const invoices = await injector.get(DeelClientProvider).getSalaryInvoices(); // TODO: enable setting up period
    const contracts = await injector
      .get(DeelContractsProvider)
      .getEmployeeByContractIdLoader.loadMany(
        Array.from(new Set(invoices.map(i => i.contract_id).filter(id => !!id) as string[])),
      );
    const existingContractIds = new Set(
      (
        contracts.filter(c => !!c && !(c instanceof Error)) as IGetEmployeeIDsByContractIdsResult[]
      ).map(c => c.contract_id),
    );

    const newInvoices: Invoice[] = [];
    const unmatchedExistingInvoices: Invoice[] = [];
    const changedInvoices: ChangedDeelInvoice[] = [];

    // validate contract sequentially to prevent Deel API rate limit issues
    for (const invoice of invoices) {
      if (invoice.contract_id && !existingContractIds.has(invoice.contract_id)) {
        const deelContract = await injector
          .get(DeelClientProvider)
          .getContractDetails(invoice.contract_id);
        console.debug(`New contract found: ${invoice.contract_id}
          ${JSON.stringify(deelContract, null, 2)}`);
        throw new Error(`Deel contract ID [${invoice.contract_id}] not found in DB. Match business to the following contract details:
          id: ${deelContract.data.id}
          contractor_id: ${deelContract.data.worker?.id}
          contractor_name: ${deelContract.data.worker?.full_name}
          contract_start_date: ${deelContract.data.start_date}`);
      }
    }

    //
    await Promise.all(
      invoices.map(async invoice => {
        const dbInvoice = await injector
          .get(DeelInvoicesProvider)
          .getInvoicesByIdLoader.load(invoice.id)
          .catch(e => {
            const message = 'Error fetching invoice by ID';
            console.error(`${message}: ${e}`);
            throw new Error(message);
          });
        if (!dbInvoice) {
          newInvoices.push(invoice);
          return;
        }
        if (getDeelInvoiceRecordChanges(dbInvoice, invoice)) {
          changedInvoices.push({ invoice, record: dbInvoice });
        }
        if (!dbInvoice.payment_id) {
          unmatchedExistingInvoices.push(invoice);
        }
        return;
      }),
    );

    return { newInvoices, unmatchedExistingInvoices, changedInvoices };
  } catch (error) {
    const message = 'Error fetching Deel invoices';
    console.error(`${message}: ${error}`);
    throw new Error(message, { cause: error });
  }
}

/**
 * The paid Deel payment receipts. A receipt that is still processing is not a completed payment:
 * it is skipped, and its invoices stay unmatched until a later sync finds it paid.
 */
export async function fetchReceipts(injector: Injector) {
  try {
    const receipts = await injector.get(DeelClientProvider).getPaymentReceipts(); // TODO: use PERIOD_IN_MONTHS
    return receipts.filter(receipt => receipt.status === 'paid');
  } catch (error) {
    const message = 'Error fetching Deel receipts';
    console.error(`${message}: ${error}`);
    throw new Error(message, { cause: error });
  }
}

export type DecoratedPaymentBreakdown = PaymentBreakdownRecord & { receipt_id: string };

export async function fetchPaymentBreakdowns(
  injector: Injector,
  receipts: PaymentReceipts[],
): Promise<DecoratedPaymentBreakdown[]> {
  const receiptsBreakDown: DecoratedPaymentBreakdown[] = [];

  for (const receipt of receipts) {
    if (receipt.id) {
      const breakDown = await injector.get(DeelClientProvider).getPaymentBreakdown(receipt.id);
      receiptsBreakDown.push(...breakDown.data.map(row => ({ ...row, receipt_id: receipt.id })));
    }
  }

  return receiptsBreakDown;
}

/** The contract details `validateContracts` stores for a contract missing from the DB. */
type ContractInfo = {
  contract_start_date: string;
  contractor_employee_name: string;
  contractor_unique_identifier: string;
};

const CONTRACT_INFO_FIELDS = [
  'contract_start_date',
  'contractor_employee_name',
  'contractor_unique_identifier',
] as const satisfies readonly (keyof ContractInfo)[];

function contractInfoFromMatch(match: DeelInvoiceMatch): ContractInfo {
  return {
    contract_start_date: match.breakdown_contract_start_date,
    contractor_employee_name: match.breakdown_contractor_employee_name,
    contractor_unique_identifier: match.breakdown_contractor_unique_identifier,
  };
}

/**
 * Describes two conflicting versions of the same contract, one line per field, marking the fields
 * that differ, so the person reading the error can see what Deel reported differently.
 */
function describeInconsistentContract(
  contractId: string,
  current: { info: ContractInfo; invoiceId: string },
  received: { info: ContractInfo; invoiceId: string },
): string {
  const lines = CONTRACT_INFO_FIELDS.map(field => {
    const currentValue = JSON.stringify(current.info[field]);
    const receivedValue = JSON.stringify(received.info[field]);
    return current.info[field] === received.info[field]
      ? `  ${field}: ${currentValue}`
      : `  ${field}: ${currentValue} → ${receivedValue} (differs)`;
  });
  return [
    `Inconsistent contract info for contract_id [${contractId}]`,
    `Current (from invoice [${current.invoiceId}]) → received (from invoice [${received.invoiceId}]):`,
    ...lines,
  ].join('\n');
}

/**
 * Collects the details of each worker contract the matches refer to, failing when two rows of one
 * contract disagree on a detail that would be stored. Fee rows and rows without a contractor
 * identifier carry no worker details and are skipped wherever they appear.
 */
export function getContractsFromPaymentBreakdowns(matches: DeelInvoiceMatch[]) {
  const contractsMap = new Map<string, ContractInfo>();
  // the invoice each contract's info was first taken from, to point at it on a conflict
  const sourceInvoiceIds = new Map<string, string>();
  for (const match of matches) {
    if (
      !match.contract_id ||
      isFeeContractType(match.breakdown_contract_type) ||
      match.breakdown_contractor_unique_identifier === ''
    ) {
      continue;
    }
    const received = contractInfoFromMatch(match);
    const existing = contractsMap.get(match.contract_id);
    if (!existing) {
      contractsMap.set(match.contract_id, received);
      sourceInvoiceIds.set(match.contract_id, match.id);
      continue;
    }
    if (CONTRACT_INFO_FIELDS.some(field => existing[field] !== received[field])) {
      throw new Error(
        describeInconsistentContract(
          match.contract_id,
          { info: existing, invoiceId: sourceInvoiceIds.get(match.contract_id)! },
          { info: received, invoiceId: match.id },
        ),
      );
    }
  }
  return contractsMap;
}

/**
 * Records each contract missing from the DB. Its worker has no business of their own yet, so the
 * contract is linked to the tenant's Deel business until one is set for it.
 */
export async function validateContracts(
  contractsInfo: Map<string, ContractInfo>,
  injector: Injector,
  deelBusinessId: string,
) {
  await Promise.all(
    Array.from(contractsInfo.keys()).map(async contractId => {
      try {
        const deelEmployee = await injector
          .get(DeelContractsProvider)
          .getEmployeeByContractIdLoader.load(contractId);
        if (!deelEmployee) {
          throw new Error(`Deel contract ID [${contractId}] not found in DB`);
        }
      } catch {
        try {
          const contractInfo = contractsInfo.get(contractId)!;
          await injector.get(DeelContractsProvider).insertDeelContract({
            contractId,
            contractorId: contractInfo.contractor_unique_identifier,
            contractorName: contractInfo.contractor_employee_name,
            contractStartDate: contractInfo.contract_start_date,
            businessId: deelBusinessId,
          });
        } catch (error) {
          const message = `Error adding Deel contract [${contractId}] during validation`;
          console.error(message, error);
          throw new Error(message, { cause: error });
        }
      }
    }),
  );
}

export async function getChargeMatchesForPayments(
  injector: Injector,
  receipts: PaymentReceipts[],
  paymentBreakdowns: DecoratedPaymentBreakdown[],
) {
  const receiptChargeMap = await injector.get(DeelInvoicesProvider).getReceiptToCharge();
  const invoiceChargeMap = new Map<string, string>();
  const newReceipts: PaymentReceipts[] = [];

  receipts.map(receipt => {
    if (!receiptChargeMap.has(receipt.id)) {
      newReceipts.push(receipt);
    }
  });

  // a receipt's invoices are the ones its breakdown lists (receipts stopped listing them in Deel
  // API version 2026-07-06)
  paymentBreakdowns.map(breakdown => {
    const chargeId = receiptChargeMap.get(breakdown.receipt_id);
    if (chargeId) {
      invoiceChargeMap.set(breakdown.invoice_id, chargeId);
    }
  });

  return { receiptChargeMap, invoiceChargeMap, newReceipts };
}

export async function matchInvoicesWithPayments(
  invoices: Invoice[],
  paymentBreakdowns: DecoratedPaymentBreakdown[],
) {
  const matches: DeelInvoiceMatch[] = [];
  const unmatched: Invoice[] = [];

  invoices.map(invoice => {
    const optionalMatches = paymentBreakdowns.filter(receipt => invoice.id === receipt.invoice_id);
    if (optionalMatches.length < 1) {
      console.warn(`No payment breakdown match found for invoice ${invoice.id}`);
      unmatched.push(invoice);
      return;
    }
    if (optionalMatches.length === 1) {
      const adjustedBreakdown: Record<string, unknown> = {};
      Object.entries(optionalMatches[0]).map(([key, value]) => {
        adjustedBreakdown[`breakdown_${key}`] = value;
      });
      const match: DeelInvoiceMatch = { ...(adjustedBreakdown as PrefixedBreakdown), ...invoice };
      // Deel sends some zero-amount breakdown rows without a payment currency, which the
      // `currency` DB enum rejects. Fall back to the invoice's own currency and amount, as for
      // unmatched invoices (`createDeelInvoiceMatchFromUnmatchedInvoice`). A non-zero invoice
      // without a payment currency is unexpected: fail rather than guess what was paid.
      if (!match.breakdown_payment_currency) {
        if (Number(invoice.amount) !== 0) {
          throw new Error(
            `Deel payment breakdown for invoice ${invoice.id} has no payment currency, but the invoice amount is ${invoice.amount} ${invoice.currency}`,
          );
        }
        match.breakdown_payment_currency = invoice.currency;
        match.breakdown_total_payment_currency = invoice.amount;
      }
      matches.push(match);
      return;
    }
    if (
      invoice.status === 'processed' ||
      invoice.total === '0.00' ||
      invoice.status === 'refunded'
    ) {
      unmatched.push(invoice);
      return;
    }
    throw new Error(`Multiple matches found for invoice ${invoice.id}`);
  });

  return { matches, unmatched };
}

export type UpdatedDeelInvoice = {
  /** The charge the invoice's document is on now */
  chargeId: string;
  /** The charge the document was moved off, which may be left empty; null when it did not move */
  formerChargeId: string | null;
  /** True when this call created the charge */
  isNewCharge: boolean;
  /**
   * For a credits purchase, whether its entries were booked (`booked`), and the type of its
   * document; null for any other invoice
   */
  creditsPurchase: { booked: boolean; documentType: string | null } | null;
};

/**
 * Records the payment of a Deel invoice recorded earlier without one: moves its document to the
 * payment's charge (created in the same transaction when `target` asks for a new one, with the
 * entries it asks for) and stores the payment breakdown on its invoice record, in one transaction.
 *
 * A prepaid credits purchase is booked when it is paid: while its document is still the `INVOICE`
 * document an earlier sync recorded, `creditsPurchase` (its entries, see
 * `getCreditPurchaseBookings`) is booked on the charge, in the same transaction. A document of any
 * other type was changed by hand and is left as it is, with nothing booked.
 */
export async function updateDeelInvoiceRecord(
  injector: Injector,
  match: DeelInvoiceMatch,
  target: DeelInvoiceChargeTarget,
  creditsPurchase: readonly DeelMiscExpense[] = [],
): Promise<UpdatedDeelInvoice> {
  try {
    const invoicesProvider = injector.get(DeelInvoicesProvider);
    const documentsProvider = injector.get(DocumentsProvider);
    const deelInvoice = await invoicesProvider.getInvoicesByIdLoader.load(match.id);
    if (!deelInvoice) {
      throw new Error(`Deel invoice ${match.id} not found in DB`);
    }
    if (!deelInvoice.document_id) {
      throw new Error(`Deel invoice ${match.id} has no associated document_id`);
    }
    const documentId = deelInvoice.document_id;
    // the charge the document leaves; loading the document here also keeps the update's own
    // cache-invalidating read out of the transaction
    const document = await documentsProvider.getDocumentsByIdLoader.load(documentId);
    const currentChargeId = document?.charge_id ?? null;
    const documentType = document?.type ?? null;
    const creditsPurchaseMatch = isCreditsPurchase(match);
    const bookCreditsPurchase =
      creditsPurchaseMatch && documentType === DocumentType.Invoice && creditsPurchase.length > 0;
    const ownerId =
      'newCharge' in target || bookCreditsPurchase
        ? (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId
        : null;

    return await injector.get(TenantAwareDBClient).transaction(async client => {
      const chargeId = await resolveDeelChargeTarget(injector, client, target, {
        ownerId,
        invoiceId: match.id,
      });

      await documentsProvider.updateDocument({ documentId, chargeId }, client);
      await invoicesProvider.updateDeelInvoiceRecords(
        convertMatchToPartialDeelInvoiceRecord(match),
        client,
      );
      if (bookCreditsPurchase) {
        await insertDeelMiscExpenses(injector, client, {
          chargeId,
          ownerId,
          expenses: creditsPurchase,
        });
      }

      return {
        chargeId,
        formerChargeId: currentChargeId && currentChargeId !== chargeId ? currentChargeId : null,
        isNewCharge: !('chargeId' in target),
        creditsPurchase: creditsPurchaseMatch
          ? { booked: bookCreditsPurchase, documentType }
          : null,
      };
    });
  } catch (error) {
    const message = 'Error updating Deel invoice record';
    console.error(`${message}: ${error}`);
    if (error instanceof GraphQLError) {
      throw error;
    }
    throw new Error(message, { cause: error });
  }
}

/** The charge a Deel invoice's document goes on */
export type DeelInvoiceChargeTarget =
  | { chargeId: string }
  /**
   * A charge created in the same transaction as the invoice's records, with `expenses` booked on
   * it (the credits its receipt used, see `getReceiptCreditBookings`)
   */
  | { newCharge: { userDescription: string; expenses?: readonly DeelMiscExpense[] } };

/**
 * The charge `target` names, inside the transaction of `client`: the given one, or one created
 * there, owned by `ownerId`, with the entries the target asks for.
 */
async function resolveDeelChargeTarget(
  injector: Injector,
  client: PoolClient,
  target: DeelInvoiceChargeTarget,
  { ownerId, invoiceId }: { ownerId: string | null; invoiceId: string },
): Promise<string> {
  if ('chargeId' in target) {
    return target.chargeId;
  }
  if (!ownerId) {
    throw new Error(`Deel invoice ${invoiceId} has no owner to create its charge for`);
  }
  const charge = await injector
    .get(ChargesProvider)
    .generateCharge({ ownerId, userDescription: target.newCharge.userDescription }, client);
  if (!charge?.id) {
    throw new Error(`Failed to create a charge for Deel invoice ${invoiceId}`);
  }
  await insertDeelMiscExpenses(injector, client, {
    chargeId: charge.id,
    ownerId,
    expenses: target.newCharge.expenses ?? [],
  });
  return charge.id;
}

export type InsertedDeelInvoice = {
  documentId: string;
  /** The charge the invoice's document is on. Null only for an existing document without one */
  chargeId: string | null;
  /** True when this call created the charge */
  isNewCharge: boolean;
  /** True when the invoice already had a document, which its record now links instead */
  linkedExistingDocument: boolean;
};

/**
 * Records a Deel invoice that has no invoice record yet. Its document and its invoice record are
 * written in one transaction, with the charge when `target` asks for a new one and the invoice's
 * own `expenses` (a credits purchase, see `getCreditPurchaseBookings`) on the charge it goes on,
 * so a failure leaves none of them behind. The file is downloaded and uploaded before the
 * transaction opens.
 *
 * Safe to repeat: when the invoice already has a document (left by a sync that failed between the
 * two writes, before they shared a transaction), no second document is created. The invoice record
 * links the existing document (the oldest, when there are several), which stays on its charge, and
 * nothing is booked: a charge an earlier sync recorded is never back-filled.
 *
 * A new document is issued by `deelBusinessId`, the tenant's Deel business (see
 * `getDeelBusinessId`).
 */
export async function insertDeelInvoiceRecord(
  injector: Injector,
  match: DeelInvoiceMatch,
  target: DeelInvoiceChargeTarget,
  deelBusinessId: string,
  expenses: readonly DeelMiscExpense[] = [],
): Promise<InsertedDeelInvoice> {
  try {
    const invoicesProvider = injector.get(DeelInvoicesProvider);
    const existingDocuments = await invoicesProvider.getDocumentsByDeelInvoiceIdLoader.load(
      match.id,
    );
    if (existingDocuments.length > 0) {
      const [document, ...duplicates] = existingDocuments;
      if (duplicates.length > 0) {
        console.warn(
          `Deel invoice ${match.id} has ${existingDocuments.length} documents: linking the oldest, ${document.id}, and leaving ${duplicates.map(duplicate => duplicate.id).join(', ')}`,
        );
      }
      await invoicesProvider.insertDeelInvoiceRecords(
        convertMatchToDeelInvoiceRecord(match, document.id),
      );
      return {
        documentId: document.id,
        chargeId: document.charge_id,
        isNewCharge: false,
        linkedExistingDocument: true,
      };
    }

    const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
    const { document, upload } = await prepareDeelInvoiceDocumentWithUpload(injector, match, {
      ownerId,
      deelBusinessId,
    });

    try {
      return await injector.get(TenantAwareDBClient).transaction(async client => {
        const chargeId = await resolveDeelChargeTarget(injector, client, target, {
          ownerId,
          invoiceId: match.id,
        });

        const [insertedDocument] = await injector
          .get(DocumentsProvider)
          .insertDocuments({ documents: [{ ...document, chargeId }] }, client);
        if (!insertedDocument?.id) {
          throw new Error('Document not uploaded to DB');
        }

        await invoicesProvider.insertDeelInvoiceRecords(
          convertMatchToDeelInvoiceRecord(match, insertedDocument.id),
          client,
        );

        await insertDeelMiscExpenses(injector, client, { chargeId, ownerId, expenses });

        return {
          documentId: insertedDocument.id,
          chargeId,
          isNewCharge: !('chargeId' in target),
          linkedExistingDocument: false,
        };
      });
    } catch (error) {
      // The transaction rolled back, so the uploaded file has no document pointing at it.
      await injector
        .get(CloudinaryProvider)
        .deleteUpload(upload.publicId, upload.resourceType)
        .catch(cleanupError => {
          console.error(
            `Failed deleting orphaned Deel upload [${upload.publicId}] for invoice ${match.id}: ${cleanupError}`,
          );
        });
      throw error;
    }
  } catch (error) {
    const message = `Error recording Deel invoice ${match.id}`;
    console.error(`${message}: ${error}`);
    if (error instanceof GraphQLError) {
      throw error;
    }
    throw new Error(message, { cause: error });
  }
}
