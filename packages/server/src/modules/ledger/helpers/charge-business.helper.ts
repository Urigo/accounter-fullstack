import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';

/**
 * Whose books a request works in, against whose the charge is in.
 *
 * A request can read several businesses, but it works in one: `getVerifiedAdminContext` gives the
 * settings (tax categories, internal accounts, local currency, ledger lock) of that one only.
 * Generating a ledger needs those of the charge's owner. Generated with another business's
 * settings, a sound ledger looks broken, and storing the result would write wrong records.
 */
export async function getChargeLedgerContext(
  charge: IGetChargesByIdsResult,
  injector: Injector,
): Promise<{
  /** Whether the ledger can be generated here: the charge is in the business the request works in */
  canGenerate: boolean;
  /** The ledger lock of the charge's own business */
  ledgerLock: TimelessDateString | undefined;
}> {
  const adminContextProvider = injector.get(AdminContextProvider);
  const { ownerId, ledgerLock } = await adminContextProvider.getVerifiedAdminContext();
  if (!charge.owner_id || charge.owner_id === ownerId) {
    return { canGenerate: true, ledgerLock };
  }
  const ownerContext = await adminContextProvider.adminContextByOwnerIdLoader.load(charge.owner_id);
  return { canGenerate: false, ledgerLock: ownerContext?.ledgerLock };
}

/** Why a ledger was not generated, for the reader of a `Ledger` or a `CommonError`. */
export function otherBusinessLedgerMessage(chargeId: string): string {
  return `The ledger of charge ${chargeId} was not generated: the charge belongs to another business than the one this request works in. Select only the business that owns the charge and try again`;
}
