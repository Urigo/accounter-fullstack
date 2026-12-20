import type { YearOfRelevanceInput } from '../../../../../gql/graphql.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';

/**
 * The spread proposed for a bill dated after year end whose service falls in the closing year.
 *
 * The charge's years of relevance name the closing year. With no amount the ledger books the whole
 * (net of VAT) amount in the closing year, through the accrued expenses or accrued income account.
 * With a partial amount it books that share in the closing year, and the ledger adds the year of the
 * document for the rest. The amount is net of VAT, in the document currency.
 */
export function proposedSpread(
  year: number,
  closingYearShare?: number | null,
): YearOfRelevanceInput[] {
  const entry: YearOfRelevanceInput = { year: `${year}-12-31` as TimelessDateString };
  if (closingYearShare != null && Number.isFinite(closingYearShare)) {
    entry.amount = closingYearShare;
  }
  return [entry];
}

/**
 * Reads the share typed in the accrual dialog. Empty means the whole net amount. Returns an error
 * message for a value that is not a positive number up to the net amount.
 */
export function parseClosingYearShare(
  raw: string,
  netAmount: number,
): { share: number | null; error?: string } {
  const text = raw.replaceAll(',', '').trim();
  if (!text) return { share: null };
  const share = Number(text);
  if (!Number.isFinite(share) || share <= 0) {
    return { share: null, error: 'Enter a positive amount, or leave it empty for the whole bill' };
  }
  if (share > Math.abs(netAmount) + 0.005) {
    return { share: null, error: 'The share cannot be more than the net amount' };
  }
  // the whole amount is the same as no amount: let the ledger take it from the document
  if (Math.abs(share - Math.abs(netAmount)) < 0.005) return { share: null };
  return { share: Math.round(share * 100) / 100 };
}

/** The account a closing-year share of a bill dated after year end is accrued to. */
export function accrualAccountLabel(direction: 'EXPENSE' | 'INCOME'): string {
  return direction === 'EXPENSE' ? 'expenses to pay' : 'income to collect';
}

/**
 * Why a bill cannot be accrued here: the server's refusal of its proposal, or, for a bill with no
 * proposal, a ledger locked through the closing year. Null when it can.
 */
export function accrualRefusal(
  bill: { proposal?: { refusal?: string | null } | null },
  year: number,
  ledgerLock: string | null,
): string | null {
  if (bill.proposal?.refusal) return bill.proposal.refusal;
  if (ledgerLock && `${year}-12-31` <= ledgerLock) {
    return `The ledger is locked up to ${ledgerLock}, so ${year} cannot take this share. Book it in the next open year as a prior-period correction.`;
  }
  return null;
}
