import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { VatProvider } from '../../vat/providers/vat.provider.js';
import type { IGetAllDocumentsResult } from '../types.js';
import { isInvoice } from './common.helper.js';

/** The VAT included in an amount, at a rate given as a fraction (0.18), rounded to 2 decimals. */
export function vatIncludedInAmount(amountWithVat: number, vatRate: number): number {
  const vat = (amountWithVat / (1 + vatRate)) * vatRate;
  // `+ 0` turns a rounded -0 into 0
  return Math.round(vat * 100) / 100 + 0;
}

/**
 * The VAT to suggest for an invoice that has none stored: the VAT included in its amount, at the
 * rate of its date. Only for an invoice (invoice, invoice-receipt, credit invoice) with a local
 * business as its counterparty, and not when its issuer is an exempt dealer, who charges no VAT.
 * Null when the document does not qualify or lacks what the calculation needs.
 */
export async function getSuggestedVatAmount(
  document: IGetAllDocumentsResult,
  injector: Injector,
): Promise<number | null> {
  if (
    !isInvoice(document.type) ||
    document.vat_amount != null ||
    !document.total_amount ||
    !document.date
  ) {
    return null;
  }

  const counterpartyIds = [document.creditor_id, document.debtor_id].filter(
    (id): id is string => !!id && id !== document.owner_id,
  );
  if (counterpartyIds.length !== 1) {
    // no counterparty set, or we cannot tell which side is the owner
    return null;
  }

  const businessesProvider = injector.get(BusinessesProvider);
  const [{ locality }, counterparty, issuer, vatRate] = await Promise.all([
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
    businessesProvider.getBusinessByIdLoader.load(counterpartyIds[0]),
    document.creditor_id
      ? businessesProvider.getBusinessByIdLoader.load(document.creditor_id)
      : undefined,
    injector.get(VatProvider).getVatValueByDateLoader.load(document.date),
  ]);

  if (!vatRate || !locality || !counterparty?.country || counterparty.country !== locality) {
    return null;
  }
  if (issuer?.exempt_dealer) {
    return null;
  }

  const amountWithVat =
    document.total_amount - (document.no_vat_amount ? Number(document.no_vat_amount) : 0);
  return vatIncludedInAmount(amountWithVat, vatRate);
}
