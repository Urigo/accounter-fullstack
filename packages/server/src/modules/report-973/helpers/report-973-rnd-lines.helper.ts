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
 * `null` when the record has none (a reclassification between R&D categories, say).
 *
 * Pure: the same records and entities always give the same lines, in record order.
 */
export function extractRndLines(
  records: readonly RndLedgerRecord[],
  currentEntities: ReadonlyMap<string, RndEntity>,
  /** The entities as they were classified in a tax year; each record is read by its own year */
  entitiesOfYear?: (year: number) => ReadonlyMap<string, RndEntity>,
): PartDLine[] {
  const lines: PartDLine[] = [];
  for (const record of records) {
    const entities = entitiesOfYear?.(Number(record.invoice_date.slice(0, 4))) ?? currentEntities;
    const sides = sidesOf(record);
    for (const side of sides) {
      const entity = entities.get(side.entityId);
      if (!entity || !isRnd(entity)) {
        continue;
      }
      const counterparty = sides
        .filter(other => other.debit !== side.debit && !isRnd(entities.get(other.entityId)))
        .toSorted((a, b) => b.amount - a.amount)[0];
      lines.push({
        chargeId: record.charge_id,
        taxCategoryId: side.entityId,
        taxCategoryName: entity.name,
        sortCode: entity.sort_code!,
        counterpartyId: counterparty?.entityId ?? null,
        date: record.invoice_date,
        amount: side.debit ? side.amount : -side.amount,
      });
    }
  }
  return lines;
}
