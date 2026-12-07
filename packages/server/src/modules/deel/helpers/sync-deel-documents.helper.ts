import type { Injector } from 'graphql-modules';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { deleteChargesIfEmpty } from '../../charges/helpers/delete-empty-charges.helper.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import {
  createDeelInvoiceMatchFromUnmatchedInvoice,
  fetchAndFilterInvoices,
  fetchPaymentBreakdowns,
  fetchReceipts,
  getChargeMatchesForPayments,
  getContractsFromPaymentBreakdowns,
  getDeelBusinessId,
  getDeelChargeDescription,
  insertDeelInvoiceRecord,
  matchInvoicesWithPayments,
  updateDeelInvoiceRecord,
  validateContracts,
  type DeelInvoiceChargeTarget,
} from './deel.helper.js';

/** A charge that got Deel invoice records in a sync run. */
export type SyncedDeelCharge = {
  charge: IGetChargesByIdsResult;
  /** True when the charge was created by this run, false when an existing charge was reused */
  isNew: boolean;
  /** Number of Deel invoice records inserted or updated for the charge in this run */
  invoiceCount: number;
};

/**
 * Pulls new Deel invoices and payments, records them, and attaches them to charges (creating
 * charges where needed). Charges left empty, including the ones a document was moved off, are
 * deleted; the existing charges whose documents changed are re-flagged for accountant review.
 * Returns the remaining charges that got invoice records.
 *
 * Runs for the admin context's owner: new charges take it from the same place as the invoice
 * records, documents and contracts the Deel helpers write.
 */
export async function syncDeelDocuments(
  injector: Injector,
): Promise<{ charges: SyncedDeelCharge[] }> {
  const { newInvoices, unmatchedExistingInvoices } = await fetchAndFilterInvoices(injector);
  if (newInvoices.length === 0 && unmatchedExistingInvoices.length === 0) {
    // nothing to fetch or reconcile — skip the Deel API calls below
    return { charges: [] };
  }

  const unmatchedExistingInvoicesSet = new Set(unmatchedExistingInvoices.map(i => i.id));

  // NOTE: avoiding fetching receipts and invoices in parallel to avoid hitting Deel API rate limits
  const receipts = await fetchReceipts(injector);
  const paymentBreakdowns = await fetchPaymentBreakdowns(injector, receipts);

  const { matches, unmatched } = await matchInvoicesWithPayments(
    [...newInvoices, ...unmatchedExistingInvoices],
    paymentBreakdowns,
  );

  if (matches.length + unmatched.length <= 0) {
    return { charges: [] };
  }

  // the business that issues the Deel documents, set on the tenant's Deel integration
  const deelBusinessId = await getDeelBusinessId(injector);

  // fetch contacts and validate
  const contractsInfo = getContractsFromPaymentBreakdowns(matches);
  await validateContracts(contractsInfo, injector, deelBusinessId);

  const { receiptChargeMap, invoiceChargeMap, newReceipts } = await getChargeMatchesForPayments(
    injector,
    receipts,
    paymentBreakdowns,
  );

  // charge ID → number of invoice records written to it. Insertion order is the returned order
  const invoiceCountByChargeId = new Map<string, number>();
  const createdChargeIds = new Set<string>();
  // charges a document was moved off in this run
  const formerChargeIds = new Set<string>();
  const countWrittenInvoice = ({
    chargeId,
    isNewCharge,
  }: {
    chargeId: string | null;
    isNewCharge: boolean;
  }) => {
    if (!chargeId) {
      return;
    }
    if (isNewCharge) {
      createdChargeIds.add(chargeId);
    }
    invoiceCountByChargeId.set(chargeId, (invoiceCountByChargeId.get(chargeId) ?? 0) + 1);
  };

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
      console.log('Found missing match for invoice via invoiceChargeMap:', invoice.id);
    }

    const match = createDeelInvoiceMatchFromUnmatchedInvoice(invoice);
    const inserted = await insertDeelInvoiceRecord(
      injector,
      match,
      chargeId ? { chargeId } : { newCharge: { userDescription: `Deel invoice ${invoice.label}` } },
      deelBusinessId,
    );
    countWrittenInvoice(inserted);
  }

  // insert/update matched Deel invoice records
  for (const match of matches) {
    // prefer the receipt-level charge (the breakdown-centric grouping used across this run)
    // and fall back to any invoice-level charge mapping
    const chargeId =
      receiptChargeMap.get(match.breakdown_receipt_id) ?? invoiceChargeMap.get(match.id);

    // without a charge, the invoice goes on a new charge for its receipt
    let target: DeelInvoiceChargeTarget;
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
      target = { newCharge: { userDescription } };
      // TODO: upload receipt file (currently not available from Deel API)
    }

    let written: { chargeId: string | null; isNewCharge: boolean };
    if (unmatchedExistingInvoicesSet.has(match.id)) {
      // update existing invoice record, moving its document to the payment's charge
      const updated = await updateDeelInvoiceRecord(injector, match, target);
      if (updated.formerChargeId) {
        formerChargeIds.add(updated.formerChargeId);
      }
      written = updated;
    } else {
      // insert new invoice record
      written = await insertDeelInvoiceRecord(injector, match, target, deelBusinessId);
    }
    if (written.chargeId && !receiptChargeMap.has(match.breakdown_receipt_id)) {
      // the receipt's other invoices join the charge this one went on
      receiptChargeMap.set(match.breakdown_receipt_id, written.chargeId);
    }
    countWrittenInvoice(written);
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
  };
}
