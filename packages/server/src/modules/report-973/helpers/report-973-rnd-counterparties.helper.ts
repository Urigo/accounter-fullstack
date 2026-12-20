import type { Injector } from 'graphql-modules';
import { getChargeBusinesses } from '../../charges/helpers/common.helper.js';
import type { PartDLine } from '../domain/index.js';
import {
  chargesWithPassThroughRndLines,
  crossYearAccountIds,
  extractRndLines,
  type RndEntity,
  type RndLedgerRecord,
} from './report-973-rnd-lines.helper.js';

/**
 * The R&D lines of ledger records (`extractRndLines`), with the counterparty of a line posted
 * against a cross-year account (a year-end accrual: expenses to pay, expenses in advance) taken
 * from its charge's main business rather than the account. Shared by form 973 Part D and the
 * corporate tax ruling compliance report, so the two attribute R&D to the same counterparties.
 */
export async function loadRndLines(
  injector: Injector,
  records: readonly RndLedgerRecord[],
  entities: ReadonlyMap<string, RndEntity>,
  crossYear: Record<string, string | null | undefined> | null | undefined,
): Promise<PartDLine[]> {
  const accountIds = crossYearAccountIds(crossYear ?? {});
  const chargeIds = chargesWithPassThroughRndLines(records, entities, accountIds);
  if (chargeIds.length === 0) {
    return extractRndLines(records, entities);
  }
  const mainBusinesses = await Promise.all(
    chargeIds.map(async chargeId => {
      const { mainBusinessId } = await getChargeBusinesses(chargeId, injector);
      return [chargeId, mainBusinessId ?? null] as const;
    }),
  );
  return extractRndLines(records, entities, {
    accountIds,
    chargeCounterparties: new Map(mainBusinesses),
  });
}
