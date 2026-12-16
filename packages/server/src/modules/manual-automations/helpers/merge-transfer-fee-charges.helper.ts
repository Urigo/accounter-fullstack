import type { IGetTransferFeeMergeCandidatesResult } from '../types.js';
import type { MergeChargePlan } from './merge-charges-by-reference.helper.js';

type Row = IGetTransferFeeMergeCandidatesResult;

/**
 * The kinds of outgoing transfer the bank charges a transfer fee for: to another account of the
 * bank, and to another bank. Voucher payments are not among them (see the candidates query).
 */
const TRANSFER_KINDS: ReadonlySet<string> = new Set(['TO_OTHER', 'OTHER_BANK']);

/** What one kind of transfer was seen to cost, in a charge that already holds fee and transfer. */
type PriceEvidence = {
  kind: string;
  /** In agorot, so prices compare exactly */
  price: number;
  date: string;
  /** The fee carries its transfer's reference: the bank itself says they belong together */
  sharedReference: boolean;
};

/**
 * Pairs each charge that holds only a bank transfer fee with the charge of the transfer it was
 * charged for, to merge it in.
 *
 * The bank usually gives a transfer fee the reference of its transfer, and the merge by reference
 * joins the two. Sometimes the fee gets a reference of its own, and then nothing on the fee names
 * its transfer. What is left to go by is the price: the fee depends on the kind of transfer.
 *
 * - The price of a kind is learned from the charges that already hold fees and transfers of one
 *   kind in equal numbers, the latest one up to the day in question. For a kind that has charges
 *   where fee and transfer share a reference, only those count: a charge a person put together can
 *   be wrong.
 * - On one account and day, the fees of a price are merged into the transfers of that price only
 *   when there are as many of one as of the other. Among equals, which fee joins which transfer
 *   makes no difference to the books; they are paired in reference order to keep runs stable.
 * - A day with a transfer whose kind has no known price yet is left alone: its fee could be any.
 * - Only the fee's own day is looked at. A fee the bank charged on a later day than its transfer
 *   stays in its own charge.
 */
export function buildTransferFeeMergePlans(rows: readonly Row[]): MergeChargePlan[] {
  const fees = rows.filter(row => row.kind === 'FEE');
  const transfers = rows.filter(row => row.kind != null && TRANSFER_KINDS.has(row.kind));
  const feesByCharge = groupBy(fees, row => row.charge_id);
  const transfersByCharge = groupBy(transfers, row => row.charge_id);
  const evidence = collectPriceEvidence(feesByCharge, transfersByCharge);

  // A fee alone in its charge, with a reference no other transaction has
  const openFees = fees.filter(fee => fee.charge_transaction_count === 1 && !fee.reference_shared);
  // A transfer whose charge has no transfer fee yet
  const openTransfers = transfers.filter(transfer => !feesByCharge.has(transfer.charge_id));
  const openTransfersByDay = groupBy(openTransfers, dayKey);

  const plans: MergeChargePlan[] = [];
  for (const [day, dayFees] of groupBy(openFees, dayKey)) {
    const dayTransfers = (openTransfersByDay.get(day) ?? []).map(transfer => ({
      transfer,
      price: priceOf(evidence, transfer),
    }));
    if (dayTransfers.some(({ price }) => price === null)) {
      continue;
    }
    for (const [price, pricedFees] of groupBy(dayFees, fee => agorot(fee.amount))) {
      const pricedTransfers = dayTransfers
        .filter(candidate => candidate.price === price)
        .map(({ transfer }) => transfer);
      if (pricedTransfers.length !== pricedFees.length) {
        continue;
      }
      const orderedFees = [...pricedFees].sort(byReference);
      const orderedTransfers = [...pricedTransfers].sort(byReference);
      for (const [index, fee] of orderedFees.entries()) {
        plans.push({
          reference: fee.source_reference,
          baseChargeId: orderedTransfers[index].charge_id,
          chargeIdsToMerge: [fee.charge_id],
        });
      }
    }
  }
  return plans;
}

function collectPriceEvidence(
  feesByCharge: ReadonlyMap<string, Row[]>,
  transfersByCharge: ReadonlyMap<string, Row[]>,
): PriceEvidence[] {
  const evidence: PriceEvidence[] = [];
  for (const [chargeId, chargeFees] of feesByCharge) {
    const chargeTransfers = transfersByCharge.get(chargeId) ?? [];
    if (chargeTransfers.length !== chargeFees.length) {
      continue;
    }
    const kinds = new Set(chargeTransfers.map(transfer => transfer.kind));
    const prices = new Set(chargeFees.map(fee => agorot(fee.amount)));
    const [kind] = kinds;
    const [price] = prices;
    if (kinds.size !== 1 || prices.size !== 1 || !kind || price === undefined) {
      continue;
    }
    evidence.push({
      kind,
      price,
      date: chargeFees.map(fee => fee.event_date).sort()[0],
      sharedReference: chargeFees.every(fee =>
        chargeTransfers.some(transfer => transfer.source_reference === fee.source_reference),
      ),
    });
  }
  return evidence;
}

/** What the transfer's kind cost on its day, in agorot; null when nothing tells. */
function priceOf(evidence: readonly PriceEvidence[], transfer: Row): number | null {
  const ofKind = evidence.filter(item => item.kind === transfer.kind);
  const byReference = ofKind.filter(item => item.sharedReference);
  const trusted = byReference.length ? byReference : ofKind;
  const date = transfer.event_date;
  let latest: PriceEvidence | null = null;
  for (const item of trusted) {
    if (item.date <= date && (!latest || item.date > latest.date)) {
      latest = item;
    }
  }
  return latest ? latest.price : null;
}

function agorot(amount: string): number {
  return Math.round(Math.abs(Number(amount)) * 100);
}

function dayKey(row: Row): string {
  return `${row.account_id}|${row.event_date}`;
}

function byReference(a: Row, b: Row): number {
  const [first, second] = [Number(a.source_reference), Number(b.source_reference)];
  if (Number.isFinite(first) && Number.isFinite(second) && first !== second) {
    return first - second;
  }
  return a.source_reference.localeCompare(b.source_reference) || a.id.localeCompare(b.id);
}

function groupBy<Key, Item>(items: readonly Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}
