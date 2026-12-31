import type { IGetInvoicePaymentCandidatesResult } from '../types.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

/**
 * Pairs each payment that names an invoice with the charge of that invoice, to merge the payment
 * into it (the invoice's charge is the one with the description and tags). The query already checks
 * the number, the amount, the currency and the customer. A payment that fits the invoices of several
 * charges, or an invoice that several payments name, is reported and left for a person.
 *
 * A payment whose charge has a frozen ledger record cannot be merged into another charge, so it is
 * left out without a report. It still counts as a fit, so that it does not make another payment
 * look like the only one. An invoice charge with frozen records takes its payment like any other.
 */
export function buildInvoicePaymentMergePlans(
  candidates: readonly IGetInvoicePaymentCandidatesResult[],
  frozenChargeIds: ReadonlySet<string> = new Set(),
): { plans: MergeChargePlan[]; skipped: string[] } {
  const invoiceChargesByPayment = new Map<string, Set<string>>();
  const paymentsByInvoiceCharge = new Map<string, Set<string>>();
  for (const { id, invoice_charge_id } of candidates) {
    addTo(invoiceChargesByPayment, id, invoice_charge_id);
    addTo(paymentsByInvoiceCharge, invoice_charge_id, id);
  }

  const plans = new Map<string, MergeChargePlan>();
  const skipped = new Map<string, string>();
  for (const candidate of candidates) {
    const { id, invoice_number, invoice_charge_id, event_date, amount, currency } = candidate;
    if (frozenChargeIds.has(candidate.charge_id)) {
      continue;
    }
    if (
      invoiceChargesByPayment.get(id)?.size === 1 &&
      paymentsByInvoiceCharge.get(invoice_charge_id)?.size === 1
    ) {
      plans.set(id, {
        reference: invoice_number,
        baseChargeId: invoice_charge_id,
        chargeIdsToMerge: [candidate.charge_id],
        counterparties: candidate.business_id
          ? []
          : [{ transactionId: id, businessId: candidate.customer_id }],
      });
    } else {
      skipped.set(
        id,
        `Left the payment of ${event_date} (${amount} ${currency}) for you to merge: it and invoice ${invoice_number} do not fit each other only`,
      );
    }
  }
  return { plans: [...plans.values()], skipped: [...skipped.values()] };
}

function addTo(map: Map<string, Set<string>>, key: string, value: string) {
  const values = map.get(key) ?? new Set<string>();
  values.add(value);
  map.set(key, values);
}
