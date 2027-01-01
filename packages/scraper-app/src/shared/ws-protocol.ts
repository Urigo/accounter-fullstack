import { z } from 'zod';
import { SOURCE_TYPES } from './source-types.js';

// ── Client → Server ──────────────────────────────────────────────────────────

export const CancelScrapeSchema = z.object({
  type: z.literal('cancel-scrape'),
});

export const PingSchema = z.object({
  type: z.literal('ping'),
});

export const RunStartSchema = z.object({
  type: z.literal('run-start'),
  sourceIds: z.array(z.string()).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
});

export type RunStartMessage = z.infer<typeof RunStartSchema>;

export const OtpSubmitSchema = z.object({
  type: z.literal('otp-submit'),
  sourceId: z.string(),
  otp: z.string(),
});

export type OtpSubmitMessage = z.infer<typeof OtpSubmitSchema>;

/** "Check again" on a task paused for accounts: re-reads the vault and Accounter. */
export const AccountsRecheckSchema = z.object({
  type: z.literal('accounts-recheck'),
  sourceId: z.string(),
});

/** Gives up on a task paused for accounts; it ends blocked, or failed with the missing ones. */
export const AccountsCancelSchema = z.object({
  type: z.literal('accounts-cancel'),
  sourceId: z.string(),
});

/**
 * The answer to `task-restatements-pending`: the restated transactions to update. Those left out
 * are skipped, and offered again on the next scrape; an empty list skips them all.
 */
export const RestatementsSubmitSchema = z.object({
  type: z.literal('restatements-submit'),
  sourceId: z.string(),
  updateIds: z.array(z.string()),
});

export const ClientMessageSchema = z.discriminatedUnion('type', [
  CancelScrapeSchema,
  PingSchema,
  RunStartSchema,
  OtpSubmitSchema,
  AccountsRecheckSchema,
  AccountsCancelSchema,
  RestatementsSubmitSchema,
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ── Server → Client ──────────────────────────────────────────────────────────

export const ConnectedSchema = z.object({
  type: z.literal('connected'),
});

export type ConnectedMessage = z.infer<typeof ConnectedSchema>;

export const PongSchema = z.object({
  type: z.literal('pong'),
});

export const WsErrorSchema = z.object({
  type: z.literal('error'),
  message: z.string(),
});

export const TaskPendingSchema = z.object({
  type: z.literal('task-pending'),
  sourceId: z.string(),
});

export type TaskPendingMessage = z.infer<typeof TaskPendingSchema>;

export const TaskRunningSchema = z.object({
  type: z.literal('task-running'),
  sourceId: z.string(),
});

export type TaskRunningMessage = z.infer<typeof TaskRunningSchema>;

/** The kinds of data a scrape reads and uploads for an account, one step each. */
export const TxnTypeSchema = z.enum([
  'ils',
  'foreign',
  'swift',
  'transferOrders',
  'securitiesInfo',
  'securitiesTransactions',
  'depositTaxEvents',
  /** The account's holdings as the bank lists them (`uploadPoalimSecurityBalances`). */
  'securityBalances',
]);
export type TxnType = z.infer<typeof TxnTypeSchema>;

/** The vault business (`Business.id`) a row or an upload went to. */
const BusinessIdSchema = z.string().optional();

/** Where a row came from, for a source that reads several accounts step by step. */
const RowOriginSchema = z.object({
  /** The account as the steps name it, e.g. `600-100001`. */
  accountId: z.string().optional(),
  txnType: TxnTypeSchema.optional(),
});
export type RowOrigin = z.infer<typeof RowOriginSchema>;

const InsertedTransactionSummarySchema = z.object({
  id: z.string(),
  businessId: BusinessIdSchema,
  ...RowOriginSchema.shape,
  date: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  amount: z.string().nullable().optional(),
  account: z.string().nullable().optional(),
  /** The Accounter charge the row is in, when it has one (a server before this field sends none). */
  chargeId: z.string().nullable().optional(),
});

export type InsertedTransactionSummary = z.infer<typeof InsertedTransactionSummarySchema>;

const ChangedFieldSchema = z.object({
  field: z.string(),
  oldValue: z.string().nullable().optional(),
  newValue: z.string().nullable().optional(),
});

/** What a restated value date means for the ledger of the row's charge. */
const ValueDateRestatementSchema = z.object({
  oldValueDate: z.string().nullable().optional(),
  newValueDate: z.string().nullable().optional(),
  ledgerBuilt: z.boolean(),
  inLockedPeriod: z.boolean(),
});

const ChangedTransactionSchema = z.object({
  id: z.string(),
  businessId: BusinessIdSchema,
  ...RowOriginSchema.shape,
  changedFields: z.array(ChangedFieldSchema),
  /** Set when the bank restated the row's value date and the row is in a charge. */
  valueDateRestatement: ValueDateRestatementSchema.nullable().optional(),
  /** The Accounter charge the row is in, when it has one (a server before this field sends none). */
  chargeId: z.string().nullable().optional(),
});

export type ChangedTransaction = z.infer<typeof ChangedTransactionSchema>;

/**
 * One thing the bank restated, for the user to update or skip: a stored transaction with the
 * fields an update would change, or a security whose price history the bank rewrote, with the
 * changed dates as `field` (date), `oldValue` (stored close) and `newValue` (new close).
 */
const RestatementEntrySchema = ChangedTransactionSchema.extend({
  /** A heading for the entry; the id is shown when there is none. */
  title: z.string().optional(),
  /** One line about the entry as a whole, e.g. the ratio of a rewritten price history. */
  note: z.string().optional(),
});

export type RestatementEntry = z.infer<typeof RestatementEntrySchema>;

/** What a restatement prompt is about: stored transactions, or securities' price histories. */
export const RestatementKindSchema = z.enum(['transactions', 'security-prices']);
export type RestatementKind = z.infer<typeof RestatementKindSchema>;

/** What a source stored in one business: `BusinessTotals` in `types.ts`. */
const BusinessTotalsSchema = z.object({
  id: z.string(),
  name: z.string(),
  inserted: z.number(),
  skipped: z.number(),
});

/** What a task stored in Accounter. */
const TaskTotalsSchema = z.object({
  inserted: z.number(),
  skipped: z.number(),
  insertedTransactions: z.array(InsertedTransactionSummarySchema).optional(),
  changedTransactions: z.array(ChangedTransactionSchema).optional(),
  /** The totals of each business the source uploaded to. */
  businesses: z.array(BusinessTotalsSchema).optional(),
});

export const TaskDoneSchema = TaskTotalsSchema.extend({
  type: z.literal('task-done'),
  sourceId: z.string(),
  /** From the task's start to its last upload, logins and waits for the user included. */
  durationMs: z.number().optional(),
  insertedIds: z.array(z.string()),
});

export type TaskDoneMessage = z.infer<typeof TaskDoneSchema>;

/**
 * Follows `task-error` or `task-blocked` when the task had uploaded something before it stopped:
 * those rows are in Accounter, and the run's totals count them.
 */
export const TaskPartialSchema = TaskTotalsSchema.extend({
  type: z.literal('task-partial'),
  sourceId: z.string(),
});

/**
 * Why the server refused an account (`ACCOUNT_NOT_SET_UP`): it isn't in Accounter at all, it is
 * there without bank details, or its bank details name another bank or branch.
 */
export const MissingAccountReasonSchema = z.enum([
  'NOT_SET_UP',
  'NO_BANK_DETAILS',
  'BANK_BRANCH_MISMATCH',
]);

export type MissingAccountReason = z.infer<typeof MissingAccountReasonSchema>;

/**
 * An account or card the Accounter server refused an upload for because it isn't set up there
 * (`ACCOUNT_NOT_SET_UP`), with what the scraper knows to fill in Accounter's "New Account" form.
 */
export const MissingAccountSchema = z.object({
  type: z.enum(['BANK_ACCOUNT', 'CREDIT_CARD']),
  /** Exactly as the server looks it up, so the account must be created with this number. */
  number: z.string(),
  bankNumber: z.number().nullable(),
  branchNumber: z.number().nullable(),
  /** Currencies seen on its transactions; each needs a tax category in Accounter. */
  currencies: z.array(z.string()),
  suggestedName: z.string(),
  /** Only `NOT_SET_UP` is fixed by creating the account; the others by editing its bank details. */
  reason: MissingAccountReasonSchema,
  /** For `BANK_BRANCH_MISMATCH`: the bank details the account is set up with in Accounter. */
  setUpAs: z.array(z.object({ bankNumber: z.number(), branchNumber: z.number() })).optional(),
});

export type MissingAccount = z.infer<typeof MissingAccountSchema>;

/**
 * Whether two refused accounts are the same one: the same type and number, and the same bank and
 * branch where both name them. A number can be set up at more than one branch (Poalim, Discount),
 * and each of those needs its own fix; an upload that names no branch matches any.
 */
export function isSameMissingAccount(a: MissingAccount, b: MissingAccount): boolean {
  const agree = (x: number | null, y: number | null) => x === null || y === null || x === y;
  return (
    a.type === b.type &&
    a.number === b.number &&
    agree(a.bankNumber, b.bankNumber) &&
    agree(a.branchNumber, b.branchNumber)
  );
}

export const MissingAccountsSchema = z.object({
  /** Accounter's id for the business the accounts are uploaded to, for links into Accounter. */
  businessId: z.string(),
  businessName: z.string().optional(),
  accounts: z.array(MissingAccountSchema).min(1),
});

export type MissingAccounts = z.infer<typeof MissingAccountsSchema>;

export const TaskErrorSchema = z.object({
  type: z.literal('task-error'),
  sourceId: z.string(),
  /** What went wrong, in one plain sentence (or the server's own answer, for an upload error). */
  message: z.string(),
  /** The original error in full (message, call log, stack), for the developer console only. */
  technical: z.string().optional(),
  /** Human-readable supporting lines (error code, server hint), shown with the message. */
  details: z.string().optional(),
  /** Set when an upload was refused for accounts that aren't set up in Accounter, by business. */
  missingAccounts: z.array(MissingAccountsSchema).min(1).optional(),
});

export type TaskErrorMessage = z.infer<typeof TaskErrorSchema>;

export const TaskBlockedSchema = z.object({
  type: z.literal('task-blocked'),
  sourceId: z.string(),
  sourceType: z.enum(SOURCE_TYPES),
  unknownAccounts: z.array(z.string()),
});

export type TaskBlockedMessage = z.infer<typeof TaskBlockedSchema>;

/**
 * The task stopped as soon as it found accounts that need the user, and waits with its browser
 * session open: accounts to choose a business for, accounts to create in
 * Accounter, or both. `accounts-recheck` looks again; `accounts-cancel` gives up.
 */
export const TaskAccountsPendingSchema = z.object({
  type: z.literal('task-accounts-pending'),
  sourceId: z.string(),
  /** With no business chosen for them yet, and not ignored either. */
  unknownAccounts: z.array(z.string()),
  /** Not set up in the Accounter business they go to, so their upload would be refused. */
  missingAccounts: z.array(MissingAccountsSchema).min(1).optional(),
});

export type TaskAccountsPendingMessage = z.infer<typeof TaskAccountsPendingSchema>;

/** A check found everything resolved: the paused task carries on. */
export const TaskAccountsResolvedSchema = z.object({
  type: z.literal('task-accounts-resolved'),
  sourceId: z.string(),
});

/**
 * The bank restated data Accounter already has, and the task waits for the user to choose which to
 * update: `restatements-submit` answers with the ids of the entries to update. For transactions
 * (a new date, name or notes) each entry is the stored transaction's id with the fields an update
 * would change; for security prices, see `kind`.
 */
export const TaskRestatementsPendingSchema = z.object({
  type: z.literal('task-restatements-pending'),
  sourceId: z.string(),
  /**
   * `transactions` when absent. For `security-prices` each entry is a security (its id is the
   * security key) whose price history the bank rewrote; approving it replaces the stored history.
   */
  kind: RestatementKindSchema.optional(),
  /** The business whose data it is. A source with several asks for one after another. */
  businessName: z.string().optional(),
  restatements: z.array(RestatementEntrySchema),
});

export type TaskRestatementsPendingMessage = z.infer<typeof TaskRestatementsPendingSchema>;

/** The user answered, or the wait ended: the paused task carries on. */
export const TaskRestatementsResolvedSchema = z.object({
  type: z.literal('task-restatements-resolved'),
  sourceId: z.string(),
});

export const OtpRequiredSchema = z.object({
  type: z.literal('otp-required'),
  sourceId: z.string(),
  prompt: z.string().optional(),
});

export type OtpRequiredMessage = z.infer<typeof OtpRequiredSchema>;

export const RunCompleteSchema = z.object({
  type: z.literal('run-complete'),
  totalInserted: z.number(),
  totalSkipped: z.number(),
  errors: z.number(),
});

export type RunCompleteMessage = z.infer<typeof RunCompleteSchema>;

export const RunErrorSchema = z.object({
  type: z.literal('run-error'),
  message: z.string(),
});

// ── Per-month progress (Isracard, Amex, Discount, Cal) ───────────────────────

export const TaskMonthFetchingSchema = z.object({
  type: z.literal('task-month-fetching'),
  sourceId: z.string(),
  month: z.string(),
});

export const TaskMonthFetchedSchema = z.object({
  type: z.literal('task-month-fetched'),
  sourceId: z.string(),
  month: z.string(),
  transactionCount: z.number(),
});

export const TaskMonthErrorSchema = z.object({
  type: z.literal('task-month-error'),
  sourceId: z.string(),
  month: z.string(),
  error: z.string(),
});

export const TaskMonthUploadingSchema = z.object({
  type: z.literal('task-month-uploading'),
  sourceId: z.string(),
  month: z.string(),
  transactionCount: z.number(),
});

export const TaskMonthUploadedSchema = z.object({
  type: z.literal('task-month-uploaded'),
  sourceId: z.string(),
  month: z.string(),
  inserted: z.number(),
  skipped: z.number(),
});

// ── Per-account progress (Poalim) ─────────────────────────────────────────────

export const TaskAccountsFoundSchema = z.object({
  type: z.literal('task-accounts-found'),
  sourceId: z.string(),
  accounts: z.array(
    z.object({
      accountNumber: z.string(),
      /** `null` when the bank gives none to read (some Leumi accounts). */
      branchNumber: z.number().nullable(),
      bankNumber: z.number(),
    }),
  ),
});

export const TaskAccountVaultCheckedSchema = z.object({
  type: z.literal('task-account-vault-checked'),
  sourceId: z.string(),
  accountId: z.string(),
  status: z.enum(['accepted', 'ignored', 'blocked', 'unknown']),
});

export const TaskAccountTxnsFetchingSchema = z.object({
  type: z.literal('task-account-txns-fetching'),
  sourceId: z.string(),
  accountId: z.string(),
  txnType: TxnTypeSchema,
});

export const TaskAccountTxnsUploadingSchema = z.object({
  type: z.literal('task-account-txns-uploading'),
  sourceId: z.string(),
  accountId: z.string(),
  txnType: TxnTypeSchema,
  count: z.number(),
  businessId: BusinessIdSchema,
});

export const TaskAccountTxnsDoneSchema = z.object({
  type: z.literal('task-account-txns-done'),
  sourceId: z.string(),
  accountId: z.string(),
  txnType: TxnTypeSchema,
  inserted: z.number(),
  skipped: z.number(),
});

/**
 * A fetch that succeeded but needs the operator's attention: what it fetched still uploads,
 * but something about it is off. For example, securities executions whose paging stopped with
 * the bank's cursor still open (the window was not fully covered), a failed or partial fetch of
 * transfer orders or deposit tax events, or a securities info response whose shape changed in a
 * field the upload does not use (the issues are listed). It also reports a securities info
 * response that could not be read at all: that one is skipped, so the account's other data
 * still uploads, and its step ends as done with nothing inserted.
 */
export const TaskAccountWarningSchema = z.object({
  type: z.literal('task-account-warning'),
  sourceId: z.string(),
  accountId: z.string(),
  txnType: TxnTypeSchema,
  message: z.string(),
});

/**
 * Like `task-account-warning`, for a step of the source as a whole rather than of one account: a
 * row of the steps table (`task-month-*`), such as Poalim's `security prices`. A task can send
 * several for one step; each is shown. A warning about something left out says it was NOT
 * uploaded.
 */
export const TaskStepWarningSchema = z.object({
  type: z.literal('task-step-warning'),
  sourceId: z.string(),
  step: z.string(),
  message: z.string(),
});

/**
 * Something about the whole source the user should know, shown in its section of the run: for
 * example, that the bank serves less history than the run asked for, so it was read from a
 * later date.
 */
export const TaskNoticeSchema = z.object({
  type: z.literal('task-notice'),
  sourceId: z.string(),
  message: z.string(),
});

export const ServerMessageSchema = z.discriminatedUnion('type', [
  ConnectedSchema,
  PongSchema,
  WsErrorSchema,
  TaskPendingSchema,
  TaskRunningSchema,
  TaskDoneSchema,
  TaskPartialSchema,
  TaskErrorSchema,
  TaskBlockedSchema,
  TaskAccountsPendingSchema,
  TaskAccountsResolvedSchema,
  TaskRestatementsPendingSchema,
  TaskRestatementsResolvedSchema,
  OtpRequiredSchema,
  RunCompleteSchema,
  RunErrorSchema,
  TaskMonthFetchingSchema,
  TaskMonthFetchedSchema,
  TaskMonthErrorSchema,
  TaskMonthUploadingSchema,
  TaskMonthUploadedSchema,
  TaskAccountsFoundSchema,
  TaskAccountVaultCheckedSchema,
  TaskAccountTxnsFetchingSchema,
  TaskAccountTxnsUploadingSchema,
  TaskAccountTxnsDoneSchema,
  TaskAccountWarningSchema,
  TaskStepWarningSchema,
  TaskNoticeSchema,
]);

export type ServerMessage = z.infer<typeof ServerMessageSchema>;
