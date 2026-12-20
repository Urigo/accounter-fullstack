import { isResearchAndDevelopmentSortCode } from '../../reports/helpers/profit-and-loss.helper.js';
import type { PartDLine } from '../domain/index.js';

/** The columns of a ledger record the extraction reads. */
export interface RndLedgerRecord {
  charge_id: string;
  /** `YYYY-MM-DD`. */
  invoice_date: string;
  credit_entity1: string | null;
  credit_entity2: string | null;
  credit_local_amount1: string | null;
  credit_local_amount2: string | null;
  debit_entity1: string | null;
  debit_entity2: string | null;
  debit_local_amount1: string | null;
  debit_local_amount2: string | null;
  /** The reference of the record: for a line from a document, the document's serial number. */
  reference1?: string | null;
}

/** What the extraction reads of a financial entity. */
export interface RndEntity {
  name: string;
  sort_code: number | null;
}

interface Side {
  entityId: string;
  /** NIS, positive for money on this side of the record. */
  amount: number;
  debit: boolean;
}

/**
 * How to find the real counterparty of a line whose other side is an account that only stands
 * between the expense and the supplier: a cross-year account of the admin context (expenses to pay,
 * expenses in advance, and the like). A year-end accrual posts R&D against such an account, and the
 * supplier is the charge's counterparty, as the ledger description has it.
 */
export interface RndPassThroughAccounts {
  accountIds: ReadonlySet<string>;
  /**
   * Who each charge with such a line was paid to, by document: a charge paid through a payment
   * platform for several workers has a share per worker. A charge missing here, or with no shares,
   * keeps the account as the counterparty.
   */
  chargeCounterparties: ReadonlyMap<string, readonly RndCounterpartyShare[]>;
}

/** A part of a charge paid to one counterparty. */
export interface RndCounterpartyShare {
  counterpartyId: string;
  /** The serial number of the document the share comes from; `null` for the whole charge. */
  reference: string | null;
  /** The size of the share against the others of the charge (a document's amount). */
  weight: number;
  /**
   * A platform's own fee document: it takes the lines that reference it, but no part of a line of
   * the charge that names no document.
   */
  feeOnly?: boolean;
}

/**
 * The counterparties a line of a charge goes to, with the part of its amount: the shares of the
 * document the line comes from (its reference), or else of the whole charge, in proportion to their
 * weights; one counterparty with several shares gets their sum.
 */
function splitByShares(
  amount: number,
  reference: string | null | undefined,
  shares: readonly RndCounterpartyShare[],
): { counterpartyId: string; amount: number }[] {
  const ofDocument = reference ? shares.filter(share => share.reference === reference) : [];
  const withoutFees = shares.filter(share => !share.feeOnly);
  const chosen = ofDocument.length > 0 ? ofDocument : withoutFees.length > 0 ? withoutFees : shares;
  const weights = new Map<string, number>();
  for (const share of chosen) {
    weights.set(
      share.counterpartyId,
      (weights.get(share.counterpartyId) ?? 0) + Math.abs(share.weight),
    );
  }
  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const entries = [...weights.entries()];
  if (entries.length === 1 || total === 0) {
    return [{ counterpartyId: entries[0][0], amount }];
  }
  // the last share takes the rounding remainder, so the parts add up to the line
  let assigned = 0;
  return entries.map(([counterpartyId, weight], index) => {
    const part =
      index === entries.length - 1
        ? amount - assigned
        : Math.round(((amount * weight) / total) * 100) / 100;
    assigned += part;
    return { counterpartyId, amount: part };
  });
}

const isRnd = (entity: RndEntity | undefined): boolean =>
  isResearchAndDevelopmentSortCode(entity?.sort_code);

function sidesOf(record: RndLedgerRecord): Side[] {
  const sides: [string | null, string | null, boolean][] = [
    [record.debit_entity1, record.debit_local_amount1, true],
    [record.debit_entity2, record.debit_local_amount2, true],
    [record.credit_entity1, record.credit_local_amount1, false],
    [record.credit_entity2, record.credit_local_amount2, false],
  ];
  return sides.flatMap(([entityId, amount, debit]) => {
    if (!entityId) {
      return [];
    }
    const value = Number(amount ?? 0);
    return [{ entityId, amount: Number.isFinite(value) ? value : 0, debit }];
  });
}

/**
 * The R&D lines of ledger records: every side of a record whose entity has an R&D sort code (920 to
 * 925, 930, 931; the lines of the profit and loss report's R&D) becomes a line, an expense
 * positive (a debit adds, a credit takes away). The counterparty is the business on the other side
 * of the record: of the other side's entities that are not R&D categories themselves, the one with
 * the largest amount (a VAT category sits on the expense's own side, so it is not in the way);
 * `null` when the record has none (a reclassification between R&D categories, say). When that
 * entity is one of `passThrough.accountIds` (an accrual), the counterparty comes from the charge
 * instead (`passThrough.chargeCounterparties`): the worker of the line's document for a charge paid
 * through a payment platform (several workers split the line), else its main business.
 *
 * Pure: the same records and entities always give the same lines, in record order.
 */
export function extractRndLines(
  records: readonly RndLedgerRecord[],
  entities: ReadonlyMap<string, RndEntity>,
  passThrough?: RndPassThroughAccounts,
): PartDLine[] {
  const lines: PartDLine[] = [];
  for (const record of records) {
    const sides = sidesOf(record);
    for (const side of sides) {
      const entity = entities.get(side.entityId);
      if (!entity || !isRnd(entity)) {
        continue;
      }
      const counterparty = sides
        .filter(other => other.debit !== side.debit && !isRnd(entities.get(other.entityId)))
        .toSorted((a, b) => b.amount - a.amount)[0];
      const counterpartyId = counterparty?.entityId ?? null;
      const amount = side.debit ? side.amount : -side.amount;
      const shares =
        counterpartyId && passThrough?.accountIds.has(counterpartyId)
          ? passThrough.chargeCounterparties.get(record.charge_id)
          : undefined;
      const parts =
        shares && shares.length > 0
          ? splitByShares(amount, record.reference1, shares)
          : [{ counterpartyId, amount }];
      for (const part of parts) {
        lines.push({
          chargeId: record.charge_id,
          taxCategoryId: side.entityId,
          taxCategoryName: entity.name,
          sortCode: entity.sort_code!,
          counterpartyId: part.counterpartyId,
          date: record.invoice_date,
          amount: part.amount,
        });
      }
    }
  }
  return lines;
}

/**
 * The charges whose R&D lines have a pass-through account (`accountIds`) as their counterparty:
 * the charges whose main business `extractRndLines` needs.
 */
export function chargesWithPassThroughRndLines(
  records: readonly RndLedgerRecord[],
  entities: ReadonlyMap<string, RndEntity>,
  accountIds: ReadonlySet<string>,
): string[] {
  if (accountIds.size === 0) {
    return [];
  }
  const charges = new Set<string>();
  for (const line of extractRndLines(records, entities)) {
    if (line.counterpartyId && accountIds.has(line.counterpartyId)) {
      charges.add(line.chargeId);
    }
  }
  return [...charges];
}

/** The cross-year accounts of an admin context: accruals that stand between expense and supplier. */
export function crossYearAccountIds(
  crossYear: Record<string, string | null | undefined>,
): Set<string> {
  return new Set(Object.values(crossYear).filter((id): id is string => !!id));
}
