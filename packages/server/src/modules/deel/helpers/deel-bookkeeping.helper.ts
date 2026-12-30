import type { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { getLogger } from '../../../observability/log.js';
import { Currency } from '../../../shared/enums.js';
import { formatStringifyAmount, instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { Invoice, PaymentReceipts } from '../../app-providers/deel/schemas.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import type { IGetExpensesByChargeIdsResult } from '../../misc-expenses/types.js';
import type { DeelInvoiceMatch } from './deel.helper.js';

const { log } = getLogger(import.meta.url);

/*
 * Bookkeeping of Deel credits by the Deel document sync, as misc expenses on the charges it
 * records. The Deel business is a supplier account that nets to zero per currency: its invoices
 * credit it for their totals and the bank debits it for what was paid.
 *
 * Prepaid credits are fees paid in advance. The credits asset mirrors Deel's credits balance, and
 * the fees account carries the fees Deel charged against them:
 *
 * - A prepaid credits purchase is a tax invoice, recorded as an `INVOICE` document that books its
 *   total as a fee. Its entry, on the day it is paid, moves that total from the fees account to the
 *   credits asset: paid in advance, not spent yet.
 * - Credits a receipt used come out of the credits asset. When the receipt's invoices carry the
 *   fees before the credits, those invoices already booked the fees, and the credits pay the Deel
 *   business for them. When the invoices are already net of the credits, the credits used are the
 *   fees, and move back to the fees account.
 * - A fee invoice Deel paid in full from prepaid credits when it issued it comes with a total of 0.
 *   Deel puts it on a receipt paid from credits alone, which reports the credits it took: those
 *   are the fees, booked like the credits of any receipt whose invoices are net of them. A fee
 *   invoice of 0 whose receipt's credits the sync does not book is reported, to be booked by hand.
 *
 * Deel-granted credits are held in the same credits asset, as Deel shows them: the grant is booked
 * by hand, and their use like that of prepaid credits. Each entry is booked only when its accounts
 * are set on the tenant's Deel integration.
 */

/** The breakdown contract type of a prepaid credits purchase */
export const PREPAID_BILLING_CONTRACT_TYPE = 'prepaid_billing';

/** Whether a Deel invoice is a prepaid credits purchase, by its billing type or its payment row */
export function isCreditsPurchase(
  match: Pick<DeelInvoiceMatch, 'billing_type' | 'breakdown_contract_type'>,
): boolean {
  return (
    match.billing_type === 'PREPAID_BILLING' ||
    match.breakdown_contract_type === PREPAID_BILLING_CONTRACT_TYPE
  );
}

/** The accounts the Deel sync books to, set on the tenant's Deel integration */
export type DeelBookkeepingSettings = {
  /** The business that represents Deel in the books (see `getDeelBusinessId`) */
  deelBusinessId: string;
  /** The asset tax category prepaid credits are held in; no credits are booked without it */
  prepaidCreditsTaxCategoryId: string | null;
  /** The tax category of Deel's fees; no credits purchase or fees paid from credits without it */
  feesTaxCategoryId: string | null;
};

/** A misc expense the sync books: `debtorId` is debited and `creditorId` credited */
export type DeelMiscExpense = {
  debtorId: string;
  creditorId: string;
  amount: number;
  currency: Currency;
  description: string;
  invoiceDate: TimelessDateString;
  valueDate: Date;
};

export type DeelBookings = {
  expenses: DeelMiscExpense[];
  /** Entries the settings ask for that cannot be booked from what Deel reports, and why */
  issues: string[];
};

const SUPPORTED_CURRENCIES = new Set<string>(Object.values(Currency));

function toCurrency(raw: string | null | undefined): Currency | null {
  return raw && SUPPORTED_CURRENCIES.has(raw) ? (raw as Currency) : null;
}

/** The first of the ISO dates that is one, as an instant */
function firstInstant(...isoDates: Array<string | null | undefined>): Date | null {
  for (const isoDate of isoDates) {
    const instant = isoDate ? new Date(isoDate) : null;
    if (instant && !Number.isNaN(instant.getTime())) {
      return instant;
    }
  }
  return null;
}

function noBookings(): DeelBookings {
  return { expenses: [], issues: [] };
}

/** The description of a credits purchase entry, which also names it in the issues reported */
export function getCreditPurchaseDescription(match: Pick<DeelInvoiceMatch, 'label'>): string {
  return `${match.label}: prepaid Deel credits purchase`;
}

/**
 * The entry of a prepaid credits purchase (see `isCreditsPurchase`), whose `INVOICE` document books
 * its total as a fee: the credits asset is debited and the fees account credited for the invoice
 * total, in its currency, dated on the tenant's day of the payment (the issue, when Deel reports no
 * payment). The fee is paid in advance until Deel charges fees against the credits.
 *
 * Only a paid invoice is booked, and only when it is paid in its own currency, so that the credits
 * asset holds what Deel added to the balance. Anything else is reported, not guessed.
 */
export function getCreditPurchaseBookings(
  match: DeelInvoiceMatch,
  { prepaidCreditsTaxCategoryId, feesTaxCategoryId }: DeelBookkeepingSettings,
): DeelBookings {
  if (!isCreditsPurchase(match) || !prepaidCreditsTaxCategoryId || !feesTaxCategoryId) {
    return noBookings();
  }

  const description = getCreditPurchaseDescription(match);
  const skip = (reason: string): DeelBookings => ({
    expenses: [],
    issues: [`${description} not booked: ${reason}`],
  });

  if (match.status !== 'paid') {
    return skip(`the invoice is ${match.status}, not paid`);
  }
  const currency = toCurrency(match.currency);
  if (!currency) {
    return skip(`its currency, ${match.currency}, is not supported`);
  }
  if (match.breakdown_payment_currency && match.breakdown_payment_currency !== match.currency) {
    return skip(
      `it is invoiced in ${match.currency} but paid in ${match.breakdown_payment_currency}`,
    );
  }
  const amount = Number(match.total);
  if (!Number.isFinite(amount) || amount < 0) {
    return skip(`its total, ${match.total}, is not an amount to book`);
  }
  if (amount === 0) {
    return noBookings();
  }
  const paidAt = firstInstant(match.paid_at, match.breakdown_payment_date, match.issued_at);
  if (!paidAt) {
    return skip('Deel reports no payment or issue date for it');
  }

  return {
    expenses: [
      {
        debtorId: prepaidCreditsTaxCategoryId,
        creditorId: feesTaxCategoryId,
        amount,
        currency,
        description,
        invoiceDate: instantToTimelessDate(paidAt),
        valueDate: paidAt,
      },
    ],
    issues: [],
  };
}

type CreditSource = {
  /** How the receipt reports the credits used */
  used: PaymentReceipts['prepaid_billing_credits_used'];
  /** As the entry's description names them */
  name: string;
  /** Whether the credits must be held in the payment currency to be booked */
  heldInPaymentCurrency: boolean;
};

/** Whether two amounts are the same to the cent */
function isSameCents(a: number, b: number): boolean {
  return Math.round(a * 100) === Math.round(b * 100);
}

/** The prepaid and Deel-granted credits a receipt used, in its payment currency */
function getCreditsUsed(
  receipt: Pick<PaymentReceipts, 'prepaid_billing_credits_used' | 'deel_granted_credits_used'>,
): number {
  return (
    Number(receipt.prepaid_billing_credits_used?.amount ?? 0) +
    Number(receipt.deel_granted_credits_used?.amount ?? 0)
  );
}

/**
 * The account a receipt's credits used are debited to, told by what its invoices total: the
 * receipt's total before credits means the invoices carry the fees the credits paid, so the
 * credits pay the Deel business; its total after credits means the invoices are already net, so
 * the credits used are fees. Anything else is a reason not to book.
 *
 * The total after credits is `total_due`, or the total less the credits used: a receipt paid
 * from credits alone (payment method `dbc_credits`) reports a `total_due` equal to its total,
 * while its invoices are fee invoices of 0 that Deel paid from the credits when it issued them.
 */
function getCreditsUsedDebtor(
  receipt: PaymentReceipts,
  invoicesTotal: number,
  { deelBusinessId, feesTaxCategoryId }: DeelBookkeepingSettings,
): { debtorId: string } | { reason: string } {
  const total = Number(receipt.total);
  const totalDue = Number(receipt.total_due);
  if (receipt.total == null || receipt.total_due == null || !Number.isFinite(total + totalDue)) {
    return { reason: 'Deel reports no total before and after credits for the receipt' };
  }
  if (isSameCents(invoicesTotal, total)) {
    return { debtorId: deelBusinessId };
  }
  const creditsUsed = getCreditsUsed(receipt);
  if (
    isSameCents(invoicesTotal, totalDue) ||
    (Number.isFinite(creditsUsed) && isSameCents(invoicesTotal, total - creditsUsed))
  ) {
    return feesTaxCategoryId
      ? { debtorId: feesTaxCategoryId }
      : { reason: 'its invoices are net of the credits, and no fees tax category is set' };
  }
  return {
    reason: `its invoices total ${formatStringifyAmount(invoicesTotal)}, neither its total before credits (${receipt.total}) nor after (${receipt.total_due})`,
  };
}

/**
 * The entries of the credits a Deel payment receipt used, booked on the receipt's charge. Prepaid
 * and Deel-granted credits both come out of the credits asset, which is credited for the credits
 * used, in the payment currency, dated on the tenant's day of the payment. The account debited
 * depends on the receipt's invoices, whose payment rows total `invoicesTotal` (see
 * `getCreditsUsedDebtor`): the Deel business when they carry the fees before credits, the fees
 * account when they are net of them.
 *
 * The asset holds prepaid credits in the currency they were bought in, so prepaid credits held in
 * another currency than the payment's are reported, not booked.
 */
export function getReceiptCreditBookings(
  receipt: PaymentReceipts,
  settings: DeelBookkeepingSettings,
  invoicesTotal: number,
): DeelBookings {
  const { prepaidCreditsTaxCategoryId } = settings;
  const label = receipt.label || receipt.deel_reference || receipt.id;
  const sources: CreditSource[] = [
    {
      used: receipt.prepaid_billing_credits_used,
      name: 'prepaid credits',
      heldInPaymentCurrency: true,
    },
    {
      used: receipt.deel_granted_credits_used,
      name: 'Deel granted credits',
      heldInPaymentCurrency: false,
    },
  ];

  const bookings = noBookings();
  if (!prepaidCreditsTaxCategoryId) {
    return bookings;
  }
  for (const { used, name, heldInPaymentCurrency } of sources) {
    // a source Deel does not report was not used
    if (!used) {
      continue;
    }
    const skip = (reason: string) => {
      bookings.issues.push(`${label}: ${name} used not booked: ${reason}`);
    };

    // Deel reports '0.00' for credits not used
    const amount = Number(used.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0) {
      skip(`the amount used, ${used.amount}, is not an amount to book`);
      continue;
    }
    if (amount === 0) {
      continue;
    }
    const currency = toCurrency(receipt.payment_currency);
    if (!currency) {
      skip(`the payment currency, ${receipt.payment_currency ?? 'none'}, is not supported`);
      continue;
    }
    if (heldInPaymentCurrency) {
      if (used.original_currency !== receipt.payment_currency) {
        skip(
          `they were held in ${used.original_currency ?? 'a currency Deel does not report'}, but the receipt is paid in ${receipt.payment_currency}`,
        );
        continue;
      }
      if (used.original_amount != null && Number(used.original_amount) !== amount) {
        skip(
          `Deel reports ${used.original_amount} ${used.original_currency} taken from them, but ${used.amount} ${receipt.payment_currency} used`,
        );
        continue;
      }
    }
    const paidAt = firstInstant(receipt.paid_at, receipt.created_at);
    if (!paidAt) {
      skip('Deel reports no payment date for the receipt');
      continue;
    }
    const debtor = getCreditsUsedDebtor(receipt, invoicesTotal, settings);
    if ('reason' in debtor) {
      skip(debtor.reason);
      continue;
    }

    bookings.expenses.push({
      debtorId: debtor.debtorId,
      creditorId: prepaidCreditsTaxCategoryId,
      amount,
      currency,
      description: `${label}: ${formatStringifyAmount(amount)} ${currency} paid from ${name}`,
      invoiceDate: instantToTimelessDate(paidAt),
      valueDate: paidAt,
    });
  }
  return bookings;
}

type ZeroFeeInvoice = Pick<Invoice, 'billing_type' | 'total' | 'label' | 'id'>;

/** Whether a Deel invoice is a fee invoice with a total of 0, which Deel paid from credits */
function isZeroFeeInvoice(invoice: ZeroFeeInvoice): boolean {
  return invoice.billing_type === 'FEE' && Number(invoice.total) === 0;
}

/**
 * The issue a new Deel fee invoice with a total of 0 raises when it is on a receipt whose credits
 * the sync did not book: Deel issues one when it pays the fees from prepaid credits, and the
 * invoice carries no amount for the credits it took. The fees its PDF shows are booked by hand,
 * from the credits asset to the fees account. Null for any other invoice.
 */
export function getZeroFeeInvoiceIssue(invoice: ZeroFeeInvoice): string | null {
  if (!isZeroFeeInvoice(invoice)) {
    return null;
  }
  return `${invoice.label || invoice.id}: a fee invoice of 0. If Deel paid its fees from prepaid credits, book the fees its PDF shows from the credits account to the fees account by hand`;
}

/**
 * The note on a new Deel fee invoice with a total of 0 that no receipt pays yet. Deel issues the
 * receipt of the credits it used later, and the sync that first records that receipt books its
 * credits (see `getReceiptCreditBookings`), so nothing is booked by hand: entries booked now would
 * be booked twice. Null for any other invoice.
 */
export function getZeroFeeInvoiceAwaitingReceiptNote(invoice: ZeroFeeInvoice): string | null {
  if (!isZeroFeeInvoice(invoice)) {
    return null;
  }
  return `${invoice.label || invoice.id}: a fee invoice of 0 that Deel has not issued a receipt for yet. If Deel paid it from prepaid credits, a later sync books those credits once the receipt is issued. Do not book them by hand`;
}

type ExistingMiscExpense = Pick<
  IGetExpensesByChargeIdsResult,
  'debtor_id' | 'creditor_id' | 'amount' | 'description'
>;

/** Whether a charge's misc expense is the entry: the same sides, amount and description */
export function isSameMiscExpense(
  existing: ExistingMiscExpense,
  expense: DeelMiscExpense,
): boolean {
  return (
    existing.debtor_id === expense.debtorId &&
    existing.creditor_id === expense.creditorId &&
    Number(existing.amount) === expense.amount &&
    existing.description === expense.description
  );
}

/**
 * Books Deel entries on a charge inside the caller's transaction, owned by `ownerId`. An entry the
 * charge already holds (see `isSameMiscExpense`) is skipped, so a repeated run books nothing twice;
 * the charge is locked while it is checked. Returns the entries booked.
 */
export async function insertDeelMiscExpenses(
  injector: Injector,
  client: PoolClient,
  {
    chargeId,
    ownerId,
    expenses,
  }: { chargeId: string; ownerId: string | null; expenses: readonly DeelMiscExpense[] },
): Promise<DeelMiscExpense[]> {
  if (expenses.length === 0) {
    return [];
  }
  const miscExpensesProvider = injector.get(MiscExpensesProvider);
  const existing = await miscExpensesProvider.getExpensesByChargeIdWithChargeLock(chargeId, client);

  const booked: ExistingMiscExpense[] = [...existing];
  const toBook: DeelMiscExpense[] = [];
  for (const expense of expenses) {
    if (booked.some(row => isSameMiscExpense(row, expense))) {
      log('info', 'deel-entry-already-booked', { chargeId });
      continue;
    }
    toBook.push(expense);
    booked.push({
      debtor_id: expense.debtorId,
      creditor_id: expense.creditorId,
      amount: String(expense.amount),
      description: expense.description,
    });
  }

  if (toBook.length > 0) {
    await miscExpensesProvider.insertExpenses(
      {
        miscExpenses: toBook.map(expense => ({
          chargeId,
          ownerId,
          debtorId: expense.debtorId,
          creditorId: expense.creditorId,
          amount: expense.amount,
          currency: expense.currency,
          description: expense.description,
          invoiceDate: expense.invoiceDate,
          valueDate: expense.valueDate,
        })),
      },
      client,
    );
  }
  return toBook;
}
