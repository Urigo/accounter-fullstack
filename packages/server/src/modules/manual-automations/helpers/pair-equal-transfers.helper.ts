import type { OwnTransfer } from '../../transactions/helpers/own-transfer.helper.js';
import type { IGetTransactionsByChargeIdsResult } from '../../transactions/types.js';
import { toCents } from './merge-deel-payments.helper.js';

type ChargeTransaction = Pick<
  IGetTransactionsByChargeIdsResult,
  | 'id'
  | 'account_id'
  | 'amount'
  | 'currency'
  | 'event_date'
  | 'debit_date'
  | 'debit_date_override'
  | 'is_fee'
  | 'source_reference'
  | 'source_description'
>;

/** What a charge on either side of a transfer holds, beyond what the transfer says about it. */
export type TransferCharge = {
  transactions: readonly ChargeTransaction[];
  /** Whether a person gave the charge a description */
  isDescribed: boolean;
  /** Whether the charge has tags */
  isTagged: boolean;
};

export type FeeMove = {
  transactionId: string;
  fromChargeId: string;
  toChargeId: string;
};

export type EqualTransferGroup = {
  /** One pair per withdrawal, in the order of the withdrawals' references */
  pairs: OwnTransfer[];
  /** Fees to move first, so that every deposit's charge holds one */
  feeMoves: FeeMove[];
};

/** One side of a transfer: its transaction, and the fees in its charge */
type Side = {
  id: string;
  chargeId: string;
  isDescribed: boolean;
  main: ChargeTransaction;
  fees: ChargeTransaction[];
};

/**
 * Pairs transfers that nothing tells apart: several withdrawals of one amount on one day, and as
 * many deposits of one amount on one day. The bank does not say which deposit is which withdrawal,
 * and it does not matter to the books, as every pairing gives charges of the same amounts, dates
 * and accounts. They are paired in the order of their references.
 *
 * That holds only when the transfers are really equal, so a group is left out unless:
 *
 * - it has as many deposits as withdrawals, every one of them fits every one on the other side, and
 *   none fits a transfer outside the group
 * - the withdrawals agree on account, amount, dates, description and fees, and the deposits on
 *   account, amount and dates
 * - no charge has a document, and people have not described charges on both sides, which may say
 *   which belongs to which
 * - what is missing from each deposit is one bank fee, and there is one such fee per deposit. They
 *   may all sit in one deposit's charge, and are then spread out
 */
export function pairEqualTransfers(
  transfers: readonly OwnTransfer[],
  chargeById: ReadonlyMap<string, TransferCharge>,
): EqualTransferGroup[] {
  return groupConnected(transfers).flatMap(group => pairGroup(group, chargeById) ?? []);
}

function pairGroup(
  transfers: readonly OwnTransfer[],
  chargeById: ReadonlyMap<string, TransferCharge>,
): EqualTransferGroup | null {
  const withdrawals = loadSides(
    transfers.map(({ withdrawalId, withdrawalChargeId }) => [withdrawalId, withdrawalChargeId]),
    chargeById,
  );
  const deposits = loadSides(
    transfers.map(({ depositId, depositChargeId }) => [depositId, depositChargeId]),
    chargeById,
  );
  if (!withdrawals || !deposits) {
    return null;
  }
  const count = withdrawals.length;
  if (count < 2 || deposits.length !== count || transfers.length !== count * count) {
    return null;
  }
  if (
    transfers.some(({ candidate }) => candidate.has_documents) ||
    (withdrawals.some(side => side.isDescribed) && deposits.some(side => side.isDescribed))
  ) {
    return null;
  }
  if (
    !allEqual(withdrawals, ({ main, fees }) => [
      ...identity(main),
      main.source_description,
      ...fees.map(fee => identity(fee).join()).sort(),
    ]) ||
    !allEqual(deposits, ({ main }) => identity(main))
  ) {
    return null;
  }

  const sortedDeposits = sortByReference(deposits, side => side.main.source_reference);
  const feeMoves = spreadFees(withdrawals[0].main, sortedDeposits);
  if (!feeMoves) {
    return null;
  }
  const transferByIds = new Map(
    transfers.map(transfer => [`${transfer.withdrawalId}:${transfer.depositId}`, transfer]),
  );
  const pairs = sortByReference(withdrawals, side => side.main.source_reference).flatMap(
    (withdrawal, index) => transferByIds.get(`${withdrawal.id}:${sortedDeposits[index].id}`) ?? [],
  );
  return { pairs, feeMoves };
}

/** The moves that leave one fee in each deposit's charge, or null when the fees do not add up. */
function spreadFees(withdrawal: ChargeTransaction, deposits: readonly Side[]): FeeMove[] | null {
  const withdrawn = toCents(withdrawal.amount);
  const arrived = toCents(deposits[0].main.amount);
  if (withdrawn === null || arrived === null) {
    return null;
  }
  const missing = -withdrawn - arrived;
  const fees = deposits.flatMap(({ chargeId, fees }) => fees.map(fee => ({ fee, chargeId })));
  if (fees.length === 0) {
    return missing === 0 ? [] : null;
  }
  const [{ fee: firstFee }] = fees;
  const charged = toCents(firstFee.amount);
  if (
    fees.length !== deposits.length ||
    !allEqual(fees, ({ fee }) => identity(fee)) ||
    firstFee.currency !== withdrawal.currency ||
    charged === null ||
    // a deposit can also arrive in full, with its fee charged on top
    (missing !== 0 && missing !== -charged)
  ) {
    return null;
  }
  return sortByReference(fees, ({ fee }) => payerReference(fee)).flatMap(
    ({ fee, chargeId }, index) => {
      const toChargeId = deposits[index].chargeId;
      return toChargeId === chargeId
        ? []
        : [{ transactionId: fee.id, fromChargeId: chargeId, toChargeId }];
    },
  );
}

/**
 * The payer's own number for the transfer a SWIFT fee is for ("/ROC/", ordering customer's
 * reference, in its payment details), which counts up like the references of the withdrawals. The
 * bank wraps the details at a fixed width, so the number can have a line break in it.
 */
function payerReference({ source_description, source_reference }: ChargeTransaction): string {
  const details = source_description?.replaceAll(/\s/g, '') ?? '';
  return /\/ROC\/(\d+)/.exec(details)?.[1] ?? source_reference;
}

/** What two transactions must share to be interchangeable in the books */
function identity(transaction: ChargeTransaction): unknown[] {
  return [
    transaction.account_id,
    transaction.currency,
    toCents(transaction.amount),
    transaction.event_date,
    transaction.debit_date_override ?? transaction.debit_date,
  ];
}

/** Each transaction once, with its charge, or null when one of the charges is not as expected. */
function loadSides(
  transactions: readonly [id: string, chargeId: string][],
  chargeById: ReadonlyMap<string, TransferCharge>,
): Side[] | null {
  const sides: Side[] = [];
  for (const [id, chargeId] of new Map(transactions)) {
    const charge = chargeById.get(chargeId);
    const main = charge?.transactions.find(transaction => transaction.id === id);
    if (!charge || !main) {
      return null;
    }
    sides.push({
      id,
      chargeId,
      isDescribed: charge.isDescribed,
      main,
      fees: charge.transactions.filter(transaction => transaction.is_fee),
    });
  }
  return sides;
}

/** Groups the transfers that share a withdrawal or a deposit, directly or through others. */
function groupConnected(transfers: readonly OwnTransfer[]): OwnTransfer[][] {
  let groups: OwnTransfer[][] = [];
  for (const transfer of transfers) {
    const isConnected = (group: OwnTransfer[]) =>
      group.some(
        ({ withdrawalId, depositId }) =>
          withdrawalId === transfer.withdrawalId || depositId === transfer.depositId,
      );
    groups = [
      ...groups.filter(group => !isConnected(group)),
      [...groups.filter(isConnected).flat(), transfer],
    ];
  }
  return groups;
}

function allEqual<T>(items: readonly T[], valuesOf: (item: T) => unknown[]): boolean {
  return new Set(items.map(item => JSON.stringify(valuesOf(item)))).size === 1;
}

function sortByReference<T>(items: readonly T[], referenceOf: (item: T) => string): T[] {
  return items.toSorted((a, b) =>
    referenceOf(a).localeCompare(referenceOf(b), 'en', { numeric: true }),
  );
}
