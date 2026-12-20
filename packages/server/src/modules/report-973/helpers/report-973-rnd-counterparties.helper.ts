import type { Injector } from 'graphql-modules';
import { getChargeBusinesses } from '../../charges/helpers/common.helper.js';
import { getDeelBusinessId, isDeelDocument } from '../../deel/helpers/deel.helper.js';
import { DeelContractsProvider } from '../../deel/providers/deel-contracts.provider.js';
import { DocumentsProvider } from '../../documents/providers/documents.provider.js';
import type { PartDLine } from '../domain/index.js';
import {
  chargesWithPassThroughRndLines,
  crossYearAccountIds,
  extractRndLines,
  type RndCounterpartyShare,
  type RndEntity,
  type RndLedgerRecord,
} from './report-973-rnd-lines.helper.js';

/**
 * The businesses that are payment platforms: the work is done by the worker paid through them, not
 * by the platform. Today the business set on the tenant's Deel integration; empty when it cannot be
 * read.
 */
export async function loadPaymentPlatformIds(injector: Injector): Promise<Set<string>> {
  try {
    return new Set([await getDeelBusinessId(injector)]);
  } catch {
    return new Set();
  }
}

/**
 * Who a charge was paid to, by document. A charge paid through a payment platform goes to the
 * worker linked to each of its platform documents (the Deel contract of the document, as the ledger
 * generation does); a document with no linked worker stays on the platform. Any other charge goes
 * to its main business. No shares when the charge has no counterparty at all.
 */
async function chargeCounterpartyShares(
  injector: Injector,
  chargeId: string,
  platformIds: ReadonlySet<string>,
): Promise<RndCounterpartyShare[]> {
  const documents = await injector
    .get(DocumentsProvider)
    .getDocumentsByChargeIdLoader.load(chargeId);
  const platformShares: RndCounterpartyShare[] = [];
  for (const platformId of platformIds) {
    for (const document of documents.filter(found => isDeelDocument(found, platformId))) {
      const [workerId, feeOnly] = await Promise.all([
        injector.get(DeelContractsProvider).getEmployeeIdByDocumentIdLoader.load(document.id),
        injector.get(DeelContractsProvider).isFeeDocumentLoader.load(document.id),
      ]);
      platformShares.push({
        counterpartyId: workerId ?? platformId,
        reference: document.serial_number,
        weight: document.total_amount ?? 0,
        feeOnly,
      });
    }
  }
  if (platformShares.length > 0) {
    return platformShares;
  }
  const { mainBusinessId } = await getChargeBusinesses(chargeId, injector);
  return mainBusinessId ? [{ counterpartyId: mainBusinessId, reference: null, weight: 1 }] : [];
}

/**
 * The R&D lines of ledger records (`extractRndLines`), with the counterparty of a line posted
 * against a cross-year account (a year-end accrual: expenses to pay, expenses in advance) taken
 * from its charge rather than the account: the worker of the document for a charge paid through a
 * payment platform, else the charge's main business. Shared by form 973 Part D and the corporate
 * tax ruling compliance report, so the two attribute R&D to the same counterparties.
 */
export async function loadRndLines(
  injector: Injector,
  records: readonly RndLedgerRecord[],
  entities: ReadonlyMap<string, RndEntity>,
  crossYear: Record<string, string | null | undefined> | null | undefined,
  platformIds?: ReadonlySet<string>,
): Promise<PartDLine[]> {
  const accountIds = crossYearAccountIds(crossYear ?? {});
  const chargeIds = chargesWithPassThroughRndLines(records, entities, accountIds);
  if (chargeIds.length === 0) {
    return extractRndLines(records, entities);
  }
  const platforms = platformIds ?? (await loadPaymentPlatformIds(injector));
  const shares = await Promise.all(
    chargeIds.map(
      async chargeId =>
        [chargeId, await chargeCounterpartyShares(injector, chargeId, platforms)] as const,
    ),
  );
  return extractRndLines(records, entities, {
    accountIds,
    chargeCounterparties: new Map(shares),
  });
}
