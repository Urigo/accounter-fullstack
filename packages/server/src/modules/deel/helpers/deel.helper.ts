import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { Currency, DocumentType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  hashStringToInt,
  instantToTimelessDate,
  timelessDateToUtcDate,
  utcDateToTimelessDate,
} from '../../../shared/helpers/index.js';
import type { LedgerProto, StrictLedgerProto } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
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
} from '../../documents/types.js';
import { TaxCategoriesProvider } from '../../financial-entities/providers/tax-categories.provider.js';
import { ProviderCredentialsProvider } from '../../provider-credentials/providers/provider-credentials.provider.js';
import { DeelContractsProvider } from '../providers/deel-contracts.provider.js';
import { DeelInvoicesProvider } from '../providers/deel-invoices.provider.js';
import type {
  IGetEmployeeIDsByContractIdsResult,
  IInsertDeelInvoiceRecordsParams,
  IUpdateDeelInvoiceRecordsParams,
} from '../types.js';

/**
 * The Deel business of a tenant whose Deel integration has none set: the one the Deel documents
 * were recorded against before it could be set, kept so those tenants work unchanged.
 */
export const DEFAULT_DEEL_BUSINESS_ID = '8d34f668-7233-4ce3-9c9c-82550b0839ff';

/**
 * The business that represents Deel in the tenant's books: the one set on the tenant's Deel
 * integration (`provider_credentials.business_id`), or `DEFAULT_DEEL_BUSINESS_ID` while none is.
 * The provider statuses are read once per operation.
 */
export async function getDeelBusinessId(injector: Injector): Promise<string> {
  const statuses = await injector.get(ProviderCredentialsProvider).getProviderStatuses();
  return (
    statuses.find(status => status.provider === 'deel')?.businessId ?? DEFAULT_DEEL_BUSINESS_ID
  );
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
    // figure out through deel records: Deel documents carry the UTC day of the invoice's
    // `issued_at` instant (see `uploadDeelInvoice`)
    const dayStart = timelessDateToUtcDate(document.date);
    const nextDayStart = timelessDateToUtcDate(addDaysToTimelessDate(document.date, 1));
    const records = await injector
      .get(DeelInvoicesProvider)
      .getInvoicesByIssueDates(dayStart, new Date(nextDayStart.getTime() - 1));

    const matchingRecord = records.find(r => {
      if (utcDateToTimelessDate(r.issued_at) !== document.date) {
        return false;
      }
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
    if (matchingRecord?.contract_id) {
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

/** A Deel invoice's document, before the charge it is recorded on is known */
export type DeelInvoiceDocument = Omit<IInsertDocumentsParams['documents'][number], 'chargeId'>;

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
  try {
    // fetch file from Deel
    const file = await injector.get(DeelClientProvider).getSalaryInvoiceFile(match.id);

    const fileHashPromise = file.text().then(content => hashStringToInt(content).toString());

    // upload file to cloudinary
    const fileUrlsPromise = uploadToCloudinary(injector, file);

    const [{ fileUrl, imageUrl }, fileHash] = await Promise.all([fileUrlsPromise, fileHashPromise]);

    return {
      ownerId,
      image: imageUrl ?? null,
      file: fileUrl ?? null,
      documentType:
        match.breakdown_contract_type === 'prepaid_billing'
          ? DocumentType.Other
          : match.status === 'refunded'
            ? DocumentType.CreditInvoice
            : DocumentType.Invoice,
      serialNumber: match.label,
      // the UTC day of the `issued_at` instant, as Postgres used to cast the raw string
      date: utcDateToTimelessDate(new Date(match.issued_at)),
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
      description: match.breakdown_contractor_employee_name,
      // the Deel invoice ID: `getDocumentsByDeelInvoiceIdLoader` finds an invoice's documents by it
      remarks: match.id,
    };
  } catch (error) {
    const message = 'Error uploading Deel invoice';
    console.error(`${message}: ${error}`);
    throw new Error(message, { cause: error });
  }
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
): IInsertDeelInvoiceRecordsParams {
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

/** Invoice billing types that bill no worker */
const NON_WORKER_BILLING_TYPES: readonly string[] = ['FEE', 'RESERVE', 'PREPAID_BILLING'];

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
      row.contract_type !== 'prepaid_billing' &&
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
        if (!dbInvoice.payment_id) {
          unmatchedExistingInvoices.push(invoice);
          return;
        }
        return;
      }),
    );

    return { newInvoices, unmatchedExistingInvoices };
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
};

/**
 * Records the payment of a Deel invoice recorded earlier without one: moves its document to the
 * payment's charge (created in the same transaction when `target` asks for a new one) and stores
 * the payment breakdown on its invoice record, in one transaction.
 */
export async function updateDeelInvoiceRecord(
  injector: Injector,
  match: DeelInvoiceMatch,
  target: DeelInvoiceChargeTarget,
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
    const ownerId =
      'newCharge' in target
        ? (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId
        : null;

    return await injector.get(TenantAwareDBClient).transaction(async client => {
      let chargeId: string;
      if ('chargeId' in target) {
        chargeId = target.chargeId;
      } else {
        const charge = await injector
          .get(ChargesProvider)
          .generateCharge({ ownerId, userDescription: target.newCharge.userDescription }, client);
        if (!charge?.id) {
          throw new Error(`Failed to create a charge for Deel invoice ${match.id}`);
        }
        chargeId = charge.id;
      }

      await documentsProvider.updateDocument({ documentId, chargeId }, client);
      await invoicesProvider.updateDeelInvoiceRecords(
        convertMatchToPartialDeelInvoiceRecord(match),
        client,
      );

      return {
        chargeId,
        formerChargeId: currentChargeId && currentChargeId !== chargeId ? currentChargeId : null,
        isNewCharge: !('chargeId' in target),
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
  /** A charge created in the same transaction as the invoice's records */
  | { newCharge: { userDescription: string } };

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
 * written in one transaction, with the charge when `target` asks for a new one, so a failure leaves
 * none of them behind. The file is downloaded and uploaded before the transaction opens.
 *
 * Safe to repeat: when the invoice already has a document (left by a sync that failed between the
 * two writes, before they shared a transaction), no second document is created. The invoice record
 * links the existing document (the oldest, when there are several), which stays on its charge.
 *
 * A new document is issued by `deelBusinessId`, the tenant's Deel business (see
 * `getDeelBusinessId`).
 */
export async function insertDeelInvoiceRecord(
  injector: Injector,
  match: DeelInvoiceMatch,
  target: DeelInvoiceChargeTarget,
  deelBusinessId: string,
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
    const document = await prepareDeelInvoiceDocument(injector, match, { ownerId, deelBusinessId });

    return await injector.get(TenantAwareDBClient).transaction(async client => {
      let chargeId: string;
      if ('chargeId' in target) {
        chargeId = target.chargeId;
      } else {
        const charge = await injector
          .get(ChargesProvider)
          .generateCharge({ ownerId, userDescription: target.newCharge.userDescription }, client);
        if (!charge?.id) {
          throw new Error(`Failed to create a charge for Deel invoice ${match.id}`);
        }
        chargeId = charge.id;
      }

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

      return {
        documentId: insertedDocument.id,
        chargeId,
        isNewCharge: !('chargeId' in target),
        linkedExistingDocument: false,
      };
    });
  } catch (error) {
    const message = `Error recording Deel invoice ${match.id}`;
    console.error(`${message}: ${error}`);
    if (error instanceof GraphQLError) {
      throw error;
    }
    throw new Error(message, { cause: error });
  }
}
