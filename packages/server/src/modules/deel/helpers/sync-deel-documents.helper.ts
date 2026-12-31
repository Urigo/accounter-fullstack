import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import { DocumentType } from '../../../shared/enums.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import type { Invoice } from '../../app-providers/deel/schemas.js';
import { deleteChargesIfEmpty } from '../../charges/helpers/delete-empty-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import {
  getCreditPurchaseBookings,
  getCreditPurchaseDescription,
  getReceiptCreditBookings,
  getZeroFeeInvoiceAwaitingReceiptNote,
  getZeroFeeInvoiceIssue,
  type DeelBookings,
} from './deel-bookkeeping.helper.js';
import {
  createDeelInvoiceMatchFromUnmatchedInvoice,
  fetchAndFilterInvoices,
  fetchPaymentBreakdowns,
  fetchReceipts,
  getChargeMatchesForPayments,
  getContractsFromPaymentBreakdowns,
  getDeelBookkeepingSettings,
  getDeelChargeDescription,
  insertDeelInvoiceRecord,
  matchInvoicesWithPayments,
  refreshDeelInvoiceRecord,
  updateDeelInvoiceRecord,
  validateContracts,
  type DeelInvoiceChargeTarget,
  type DeelInvoiceMatch,
} from './deel.helper.js';

const { log } = getLogger(import.meta.url);

/** A charge that got Deel invoice records in a sync run. */
export type SyncedDeelCharge = {
  charge: IGetChargesByIdsResult;
  /** True when the charge was created by this run, false when an existing charge was reused */
  isNew: boolean;
  /**
   * Number of Deel invoices recorded on the charge in this run: inserted, moved to it, or with a
   * document updated to a change Deel made to the invoice
   */
  invoiceCount: number;
};

/** The charges a sync run touched */
type SyncTally = {
  /** Charge ID → number of invoices written to it. Insertion order is the returned order */
  invoiceCountByChargeId: Map<string, number>;
  /** Charges this run created */
  createdChargeIds: Set<string>;
  /** Charges a document was moved off in this run */
  formerChargeIds: Set<string>;
  /** Entries the tenant's settings ask for that this run could not book, and why */
  bookingIssues: string[];
  /** Invoices on a receipt whose credits this run booked */
  creditsBookedInvoiceIds: Set<string>;
  /** New invoices that no receipt pays yet */
  awaitingReceiptInvoiceIds: Set<string>;
};

/**
 * Adds to `tally` the entries of `bookings` that need a person's attention: the ones that cannot be
 * booked when the write they belong to booked its entries (`booked`), or every entry when it did
 * not, because the invoice or receipt was already recorded (`notBookedReason`).
 */
function reportBookings(
  tally: SyncTally,
  bookings: DeelBookings,
  { booked, notBookedReason }: { booked: boolean; notBookedReason: string },
) {
  if (booked) {
    tally.bookingIssues.push(...bookings.issues);
    return;
  }
  tally.bookingIssues.push(
    ...bookings.expenses.map(expense => `${expense.description} not booked: ${notBookedReason}`),
  );
}

/**
 * Adds to `tally` what needs a person's attention in a credits purchase an earlier sync recorded
 * before it was paid (see `updateDeelInvoiceRecord`): what could not be booked with it, or, when
 * its document was changed by hand since, its entries, which are left to that person.
 */
function reportRecordedCreditsPurchase(
  tally: SyncTally,
  match: DeelInvoiceMatch,
  bookings: DeelBookings,
  {
    booked,
    documentType,
    categoriesSet,
  }: { booked: boolean; documentType: string | null; categoriesSet: boolean },
) {
  if (booked) {
    tally.bookingIssues.push(...bookings.issues);
    return;
  }
  if (documentType !== DocumentType.Invoice) {
    reportBookings(tally, bookings, {
      booked: false,
      notBookedReason: `its document is ${documentType ?? 'missing'}, no longer the invoice an earlier sync recorded`,
    });
    return;
  }
  // the invoice books the purchase as a fee; without its entry the fee is not moved to the credits
  if (bookings.issues.length > 0) {
    tally.bookingIssues.push(...bookings.issues);
  } else if (!categoriesSet) {
    tally.bookingIssues.push(
      `${getCreditPurchaseDescription(match)} not booked: the prepaid credits and fees tax categories are not both set; the invoice books it as a fee`,
    );
  }
}

function countWrittenInvoice(
  tally: SyncTally,
  { chargeId, isNewCharge }: { chargeId: string | null; isNewCharge: boolean },
) {
  if (!chargeId) {
    return;
  }
  if (isNewCharge) {
    tally.createdChargeIds.add(chargeId);
  }
  tally.invoiceCountByChargeId.set(chargeId, (tally.invoiceCountByChargeId.get(chargeId) ?? 0) + 1);
}

/**
 * Pulls new Deel invoices and payments, records them, and attaches them to charges (creating
 * charges where needed). Recorded invoices whose status or amounts Deel has changed are brought up
 * to date first, documents included. Charges left empty, including the ones a document was moved
 * off, are deleted; the existing charges whose documents changed are re-flagged for accountant
 * review. Returns the remaining charges that got invoice records or document changes.
 *
 * The credits of the invoices and receipts the run records for the first time are booked as misc
 * expenses, in the same transaction, to the tax categories set on the tenant's Deel integration
 * (see `getCreditPurchaseBookings` and `getReceiptCreditBookings`). Nothing is booked for what an
 * earlier run recorded, except a credits purchase it recorded before it was paid, while its
 * document is still the invoice that run made (see `updateDeelInvoiceRecord`). The entries the
 * settings ask for that cannot be booked are returned as `bookingIssues`, for a person to book by
 * hand, with the new fee invoices of 0 Deel paid from credits (see `getZeroFeeInvoiceIssue`)
 * whose receipt's credits this run did not book. The new fee invoices of 0 that no receipt pays
 * yet are returned as `notes`: the sync that records their receipt books its credits.
 *
 * Runs for the admin context's owner: new charges take it from the same place as the invoice
 * records, documents and contracts the Deel helpers write.
 */
export async function syncDeelDocuments(
  injector: Injector,
): Promise<{ charges: SyncedDeelCharge[]; bookingIssues: string[]; notes: string[] }> {
  const { newInvoices, unmatchedExistingInvoices, changedInvoices } =
    await fetchAndFilterInvoices(injector);

  const tally: SyncTally = {
    invoiceCountByChargeId: new Map(),
    createdChargeIds: new Set(),
    formerChargeIds: new Set(),
    bookingIssues: [],
    creditsBookedInvoiceIds: new Set(),
    awaitingReceiptInvoiceIds: new Set(),
  };

  // bring the recorded invoices Deel changed up to date before any of them is matched to a payment
  for (const changedInvoice of changedInvoices) {
    const refreshed = await refreshDeelInvoiceRecord(injector, changedInvoice);
    if (refreshed.documentChanged) {
      // only a changed document changes the charge
      countWrittenInvoice(tally, { chargeId: refreshed.chargeId, isNewCharge: false });
    }
  }

  // with nothing new or unmatched, there is nothing to match: skip the Deel API calls it needs
  if (newInvoices.length > 0 || unmatchedExistingInvoices.length > 0) {
    await recordInvoices(injector, { newInvoices, unmatchedExistingInvoices }, tally);
  }

  // a fee invoice Deel paid from credits when it issued it has nothing the sync can book, unless
  // the receipt it is on reports the credits it used and this run booked them. One no receipt
  // pays yet waits for the run that records its receipt, which books them
  const zeroFeeInvoices = newInvoices.filter(
    invoice => !tally.creditsBookedInvoiceIds.has(invoice.id),
  );
  const bookingIssues = [
    ...zeroFeeInvoices.flatMap(invoice =>
      tally.awaitingReceiptInvoiceIds.has(invoice.id)
        ? []
        : (getZeroFeeInvoiceIssue(invoice) ?? []),
    ),
    ...tally.bookingIssues,
  ];
  const notes = zeroFeeInvoices.flatMap(invoice =>
    tally.awaitingReceiptInvoiceIds.has(invoice.id)
      ? (getZeroFeeInvoiceAwaitingReceiptNote(invoice) ?? [])
      : [],
  );
  const { invoiceCountByChargeId, createdChargeIds, formerChargeIds } = tally;
  if (invoiceCountByChargeId.size === 0 && formerChargeIds.size === 0) {
    return { charges: [], bookingIssues, notes };
  }

  // delete the charges left empty, both the ones written to and the ones documents moved off
  const updatedChargeIds = Array.from(invoiceCountByChargeId.keys());
  const deletedChargeIds = new Set(
    await deleteChargesIfEmpty([...updatedChargeIds, ...formerChargeIds], injector),
  );
  const remainingChargeIds = updatedChargeIds.filter(chargeId => !deletedChargeIds.has(chargeId));

  // re-flag for accountant review the existing charges whose documents changed: the ones that
  // got invoices, and the ones that lost one but were not deleted
  const degradedCharges = await degradeChargesAccountantApproval(injector, [
    ...remainingChargeIds.filter(chargeId => !createdChargeIds.has(chargeId)),
    ...[...formerChargeIds].filter(chargeId => !deletedChargeIds.has(chargeId)),
  ]);

  const charges = await injector
    .get(ChargesProvider)
    .getChargeByIdLoader.loadMany(remainingChargeIds);

  return {
    charges: charges
      .filter((charge): charge is IGetChargesByIdsResult => !!charge && !(charge instanceof Error))
      .map(charge => ({
        charge: degradedCharges.get(charge.id) ?? charge,
        isNew: createdChargeIds.has(charge.id),
        invoiceCount: invoiceCountByChargeId.get(charge.id) ?? 0,
      })),
    bookingIssues,
    notes,
  };
}

/**
 * Matches the new invoices and the recorded ones still without a payment to Deel's payments, and
 * records them on charges: the new ones are inserted, and a recorded one that is now paid moves to
 * its payment's charge. A new invoice's credits purchase is booked with it, and a receipt's credits
 * with the charge this run creates for it. A credits purchase recorded before it was paid is booked
 * when its payment is, unless its document was changed by hand since. Adds the charges it writes
 * to, creates or moves documents off, and the entries it could not book to `tally`.
 */
async function recordInvoices(
  injector: Injector,
  {
    newInvoices,
    unmatchedExistingInvoices,
  }: { newInvoices: Invoice[]; unmatchedExistingInvoices: Invoice[] },
  tally: SyncTally,
): Promise<void> {
  const unmatchedExistingInvoicesSet = new Set(unmatchedExistingInvoices.map(i => i.id));

  // NOTE: avoiding fetching receipts and invoices in parallel to avoid hitting Deel API rate limits
  const receipts = await fetchReceipts(injector);
  const paymentBreakdowns = await fetchPaymentBreakdowns(injector, receipts);

  const { matches, unmatched } = await matchInvoicesWithPayments(
    [...newInvoices, ...unmatchedExistingInvoices],
    paymentBreakdowns,
  );

  if (matches.length + unmatched.length <= 0) {
    return;
  }

  // the business that issues the Deel documents, and the accounts credits are booked to, set on
  // the tenant's Deel integration
  const bookkeepingSettings = await getDeelBookkeepingSettings(injector);
  const { deelBusinessId } = bookkeepingSettings;

  // fetch contacts and validate
  const contractsInfo = getContractsFromPaymentBreakdowns(matches);
  await validateContracts(contractsInfo, injector, deelBusinessId);

  // the receipts whose credits this run booked, on the charge it created for them
  const creditsBookedReceiptIds = new Set<string>();

  const { receiptChargeMap, invoiceChargeMap, newReceipts } = await getChargeMatchesForPayments(
    injector,
    receipts,
    paymentBreakdowns,
  );

  // insert unmatched Deel invoice records
  for (const invoice of unmatched) {
    // an already-recorded invoice that is still unmatched has nothing new to persist — skip
    // it before generating a charge, which would otherwise be created and immediately cleaned
    // up as empty
    if (unmatchedExistingInvoicesSet.has(invoice.id)) {
      continue;
    }

    const chargeId = invoiceChargeMap.get(invoice.id);
    if (chargeId) {
      log('info', 'deel-invoice-matched-through-charge', { invoiceId: invoice.id, chargeId });
    } else {
      tally.awaitingReceiptInvoiceIds.add(invoice.id);
    }

    const match = createDeelInvoiceMatchFromUnmatchedInvoice(invoice);
    const inserted = await insertDeelInvoiceRecord(
      injector,
      match,
      chargeId ? { chargeId } : { newCharge: { userDescription: `Deel invoice ${invoice.label}` } },
      deelBusinessId,
    );
    countWrittenInvoice(tally, inserted);
  }

  // insert/update matched Deel invoice records
  for (const match of matches) {
    // prefer the receipt-level charge (the breakdown-centric grouping used across this run)
    // and fall back to any invoice-level charge mapping
    const chargeId =
      receiptChargeMap.get(match.breakdown_receipt_id) ?? invoiceChargeMap.get(match.id);

    // without a charge, the invoice goes on a new charge for its receipt, created with the
    // receipt's credits booked on it
    let target: DeelInvoiceChargeTarget;
    let receiptBookings: DeelBookings | null = null;
    if (chargeId) {
      target = { chargeId };
    } else {
      const receipt = newReceipts.find(r => r.id === match.breakdown_receipt_id);
      if (!receipt) {
        throw new Error('Charge not found for invoice');
      }
      const userDescription = getDeelChargeDescription(receipt, paymentBreakdowns, [
        ...newInvoices,
        ...unmatchedExistingInvoices,
      ]);
      // what the receipt's invoices total tells whether they carry the fees its credits paid
      const invoicesTotal = paymentBreakdowns
        .filter(row => row.receipt_id === receipt.id)
        .reduce((sum, row) => sum + Number(row.total_payment_currency), 0);
      receiptBookings = getReceiptCreditBookings(receipt, bookkeepingSettings, invoicesTotal);
      target = { newCharge: { userDescription, expenses: receiptBookings.expenses } };
      // TODO: upload receipt file (currently not available from Deel API)
    }

    let written: { chargeId: string | null; isNewCharge: boolean };
    if (unmatchedExistingInvoicesSet.has(match.id)) {
      // update existing invoice record, moving its document to the payment's charge; a credits
      // purchase recorded before it was paid is booked now, while its document is still the
      // invoice the earlier sync made
      const invoiceBookings = getCreditPurchaseBookings(match, bookkeepingSettings);
      const updated = await updateDeelInvoiceRecord(
        injector,
        match,
        target,
        invoiceBookings.expenses,
      );
      if (updated.formerChargeId) {
        tally.formerChargeIds.add(updated.formerChargeId);
      }
      if (updated.creditsPurchase) {
        reportRecordedCreditsPurchase(tally, match, invoiceBookings, {
          ...updated.creditsPurchase,
          categoriesSet:
            !!bookkeepingSettings.prepaidCreditsTaxCategoryId &&
            !!bookkeepingSettings.feesTaxCategoryId,
        });
      }
      written = updated;
    } else {
      // insert new invoice record, with its credits purchase if it is one
      const invoiceBookings = getCreditPurchaseBookings(match, bookkeepingSettings);
      const inserted = await insertDeelInvoiceRecord(
        injector,
        match,
        target,
        deelBusinessId,
        invoiceBookings.expenses,
      );
      reportBookings(tally, invoiceBookings, {
        booked: !inserted.linkedExistingDocument,
        notBookedReason: 'an earlier sync recorded its document',
      });
      written = inserted;
    }
    if (receiptBookings) {
      reportBookings(tally, receiptBookings, {
        booked: written.isNewCharge,
        notBookedReason: "an earlier sync recorded the receipt's charge",
      });
      if (written.isNewCharge && receiptBookings.expenses.length > 0) {
        creditsBookedReceiptIds.add(match.breakdown_receipt_id);
      }
    }
    if (creditsBookedReceiptIds.has(match.breakdown_receipt_id)) {
      tally.creditsBookedInvoiceIds.add(match.id);
    }
    if (written.chargeId && !receiptChargeMap.has(match.breakdown_receipt_id)) {
      // the receipt's other invoices join the charge this one went on
      receiptChargeMap.set(match.breakdown_receipt_id, written.chargeId);
    }
    countWrittenInvoice(tally, written);
  }
}
