/**
 * The files a replay writes. Every one of them holds real data when the source is a copy of
 * production, so they are written outside the repo (see `guard.ts`) and never printed.
 */

/** The reasons `validateCharge` and the All Charges missing-info filter report. */
export const MISSING_INFO_REASONS = [
  'COUNTERPARTY',
  'DOCUMENTS',
  'TRANSACTIONS',
  'DESCRIPTION',
  'TAGS',
  'VAT',
  'TAX_CATEGORY',
  'BANK_DEPOSIT',
] as const;
export type MissingInfoReason = (typeof MISSING_INFO_REASONS)[number];

/** A ledger record with what makes it the same record, ids and timestamps left out. */
export type NormalizedRecord = {
  invoiceDate: string;
  valueDate: string;
  currency: string;
  debit1: string | null;
  debitLocal1: number | null;
  debitForeign1: number | null;
  debit2: string | null;
  debitLocal2: number | null;
  debitForeign2: number | null;
  credit1: string | null;
  creditLocal1: number | null;
  creditForeign1: number | null;
  credit2: string | null;
  creditLocal2: number | null;
  creditForeign2: number | null;
  description: string | null;
  reference: string | null;
};

/** What the code under test made of one charge. */
export type ChargeOutcome = {
  chargeId: string;
  ownerId: string;
  /**
   * - `ok`: the ledger was generated (it may still carry errors, see `ledgerErrors`).
   * - `error`: generation returned an error instead of a ledger.
   * - `crash`: the server died on this charge, or never answered for it.
   */
  status: 'ok' | 'error' | 'crash';
  message: string | null;
  ledgerErrors: string[];
  isBalanced: boolean | null;
  /** The entities the ledger leaves off, with by how much, in local currency. */
  unbalanced: { entityId: string; amount: number }[];
  records: NormalizedRecord[];
  /** `validateCharge`, as the charge page shows it. Null when it could not be read. */
  missingInfo: MissingInfoReason[] | null;
  /** The All Charges missing-info filter (SQL). Null when this side's API has no such filter. */
  sqlMissingInfo: MissingInfoReason[] | null;
};

/** What a charge is made of, for the shapes test cases are drawn from. Holds no amounts. */
export type ChargeFacts = {
  chargeId: string;
  ownerId: string;
  /** `charges.type`, which is null for charges whose type is inferred. */
  type: string | null;
  documents: { type: string; currency: string | null; date: string | null }[];
  transactions: { currency: string | null; date: string | null }[];
  miscExpenses: number;
  /** Locked in the source database, by its records or by its owner's ledger lock. */
  lockedInSource: boolean;
};

export type SideSnapshot = {
  label: string;
  ref: string;
  commit: string;
  outcomes: Map<string, ChargeOutcome>;
};
