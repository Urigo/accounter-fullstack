import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { degradeChargesAccountantApproval } from '../../accountant-approval/helpers/degrade-charges.helper.js';
import { DeelClientProvider } from '../../app-providers/deel/deel-client.provider.js';
import type { Invoice } from '../../app-providers/deel/schemas.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import { DeelInvoicesProvider } from '../providers/deel-invoices.provider.js';
import type { IGetInvoicesByIdsResult } from '../types.js';
import { billsWorker } from './billing-types.js';

export type BillingTypeUpdate = {
  invoiceId: string;
  billingType: string;
  /**
   * The invoice record's document, when the new billing type moves its booking between a worker
   * and Deel (see `getDeelEmployeeId`)
   */
  reroutedDocumentId: string | null;
};

/**
 * The billing types Deel now gives the recorded invoices whose stored one is missing or differs.
 * An invoice Deel returns that is not recorded is left out: recording it is the sync's job.
 */
export function getBillingTypeUpdates(
  invoices: readonly Invoice[],
  recordsById: ReadonlyMap<string, IGetInvoicesByIdsResult>,
): BillingTypeUpdate[] {
  const updates: BillingTypeUpdate[] = [];
  for (const invoice of invoices) {
    const record = recordsById.get(invoice.id);
    if (!record || !invoice.billing_type || record.billing_type === invoice.billing_type) {
      continue;
    }
    // only a record with a contract is booked through a worker
    const isRerouted =
      !!record.contract_id &&
      billsWorker(record.billing_type) !== billsWorker(invoice.billing_type);
    updates.push({
      invoiceId: invoice.id,
      billingType: invoice.billing_type,
      reroutedDocumentId: isRerouted ? record.document_id : null,
    });
  }
  return updates;
}

/**
 * Stores the billing type Deel gives each recorded invoice issued since `issuedFrom`, for records
 * stored before it was, or outside the sync's one-year window since. Nothing else is changed, and
 * no invoice is recorded. Returns the charges whose Deel bookings change: their ledger must be
 * regenerated to move a fee off the worker it was booked to.
 */
export async function backfillDeelBillingTypes(
  injector: Injector,
  issuedFrom: TimelessDateString,
): Promise<IGetChargesByIdsResult[]> {
  const invoices = await injector.get(DeelClientProvider).getSalaryInvoices(issuedFrom);
  const invoicesProvider = injector.get(DeelInvoicesProvider);
  const records = await invoicesProvider.getInvoicesByIdLoader.loadMany(
    invoices.map(invoice => invoice.id),
  );
  const recordsById = new Map(
    records
      .filter((record): record is IGetInvoicesByIdsResult => !!record && !(record instanceof Error))
      .map(record => [record.id, record]),
  );

  const updates = getBillingTypeUpdates(invoices, recordsById);
  if (updates.length === 0) {
    return [];
  }

  await injector.get(TenantAwareDBClient).transaction(async client => {
    for (const { invoiceId, billingType } of updates) {
      await invoicesProvider.updateDeelInvoiceRecords({ id: invoiceId, billingType }, client);
    }
  });

  const documentIds = updates
    .map(update => update.reroutedDocumentId)
    .filter((id): id is string => !!id);
  const documents = await injector
    .get(DocumentsProvider)
    .getDocumentsByIdLoader.loadMany(documentIds);
  const chargeIds = [
    ...new Set(
      documents
        .map(document => (document && !(document instanceof Error) ? document.charge_id : null))
        .filter((id): id is string => !!id),
    ),
  ];
  if (chargeIds.length === 0) {
    return [];
  }

  const degradedCharges = await degradeChargesAccountantApproval(injector, chargeIds);
  const charges = await injector.get(ChargesProvider).getChargeByIdLoader.loadMany(chargeIds);
  return charges
    .filter((charge): charge is IGetChargesByIdsResult => !!charge && !(charge instanceof Error))
    .map(charge => degradedCharges.get(charge.id) ?? charge);
}
