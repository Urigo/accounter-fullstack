import type { Injector } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { Currency } from '../../../shared/enums.js';
import { formatStringifyAmount, instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { PaymentReceipts } from '../../app-providers/deel/schemas.js';
import { MiscExpensesProvider } from '../../misc-expenses/providers/misc-expenses.provider.js';
import type { IGetExpensesByChargeIdsResult } from '../../misc-expenses/types.js';
import type { DeelInvoiceMatch } from './deel.helper.js';

/*
 * Bookkeeping of Deel credits by the Deel document sync, as misc expenses on the charges it
 * records. The Deel business is a supplier account that nets to zero per currency: its invoices
 * credit it for their totals and the bank debits it for what was paid. Credits break that balance
 * unless they are booked too:
 *
 * - A prepaid credits purchase is recorded as an `OTHER` document, which books nothing. Its entry
 *   moves the invoice total from the Deel business to the credits asset. One recorded before it was
 *   paid has an `INVOICE` document, made before Deel told it apart; it becomes an `OTHER` document
 *   with its entry when the payment is recorded (see `updateDeelInvoiceRecord`).
 * - A receipt paid partly or wholly from prepaid credits is paid by the bank only for what is left
 *   (`total_due`). Its entry moves the credits used from the credits asset to the Deel business.
 * - Deel-granted credits used on a receipt are a discount on Deel's fees. Their entry credits the
 *   fees account.
 *
 * Each entry is booked only when its account is set on the tenant's Deel integration.
 */

/** The breakdown contract type of a prepaid credits purchase */
export const PREPAID_BILLING_CONTRACT_TYPE = 'prepaid_billing';

/** The accounts the Deel sync books to, set on the tenant's Deel integration */
export type DeelBookkeepingSettings = {
  /** The business that represents Deel in the books (see `getDeelBusinessId`) */
  deelBusinessId: string;
  /** The asset tax category prepaid credits are held in; no credits are booked without it */
  prepaidCreditsTaxCategoryId: string | null;
  /** The tax category of Deel's fees; no Deel-granted credits are booked without it */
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
 * The entry of a prepaid credits purchase: a Deel invoice whose breakdown row is a prepaid billing,
 * recorded as an `OTHER` document. The credits asset is debited and the Deel business credited for
 * the invoice total, in its currency, dated on the tenant's day of the payment (the issue, when
 * Deel reports no payment).
 *
 * Only a paid invoice is booked, and only when it is paid in its own currency, so that the Deel
 * business nets to zero in it. Anything else is reported, not guessed.
 */
export function getCreditPurchaseBookings(
  match: DeelInvoiceMatch,
  { deelBusinessId, prepaidCreditsTaxCategoryId }: DeelBookkeepingSettings,
): DeelBookings {
  if (
    match.breakdown_contract_type !== PREPAID_BILLING_CONTRACT_TYPE ||
    !prepaidCreditsTaxCategoryId
  ) {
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
        creditorId: deelBusinessId,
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
  /** The account the credits are taken from; null books none */
  creditorId: string | null;
  /** Whether the credits must be held in the payment currency to be booked */
  heldInPaymentCurrency: boolean;
};

/**
 * The entries of the credits a Deel payment receipt used, booked on the receipt's charge:
 *
 * - Prepaid credits: the Deel business is debited and the credits asset credited for the credits
 *   used. The asset holds the credits in the currency they were bought in, so credits held in
 *   another currency than the payment's are reported, not booked.
 * - Deel-granted credits: the Deel business is debited and the fees account credited, as a
 *   discount on Deel's fees.
 *
 * With these, a receipt paid partly or wholly from credits balances by itself: its invoices credit
 * the Deel business for their totals, the bank debits it for `total_due`, and these entries for the
 * rest. Each is in the payment currency, dated on the tenant's day of the payment.
 */
export function getReceiptCreditBookings(
  receipt: PaymentReceipts,
  { deelBusinessId, prepaidCreditsTaxCategoryId, feesTaxCategoryId }: DeelBookkeepingSettings,
): DeelBookings {
  const label = receipt.label || receipt.deel_reference || receipt.id;
  const sources: CreditSource[] = [
    {
      used: receipt.prepaid_billing_credits_used,
      name: 'prepaid credits',
      creditorId: prepaidCreditsTaxCategoryId,
      heldInPaymentCurrency: true,
    },
    {
      used: receipt.deel_granted_credits_used,
      name: 'Deel granted credits',
      creditorId: feesTaxCategoryId,
      heldInPaymentCurrency: false,
    },
  ];

  const bookings = noBookings();
  for (const { used, name, creditorId, heldInPaymentCurrency } of sources) {
    // a source Deel does not report was not used
    if (!creditorId || !used) {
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

    bookings.expenses.push({
      debtorId: deelBusinessId,
      creditorId,
      amount,
      currency,
      description: `${label}: ${formatStringifyAmount(amount)} ${currency} paid from ${name}`,
      invoiceDate: instantToTimelessDate(paidAt),
      valueDate: paidAt,
    });
  }
  return bookings;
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
      console.log(`Deel entry already booked on charge ${chargeId}: ${expense.description}`);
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
