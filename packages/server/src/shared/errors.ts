import { GraphQLError } from 'graphql';

export class LedgerLockError extends GraphQLError {
  constructor(
    message = 'Cannot adjust locked ledger records',
    extensions: Record<string, unknown> = {},
  ) {
    super(message, {
      extensions: {
        ...extensions,
        code: 'LEDGER_LOCK_ERROR',
      },
    });
  }
}

/**
 * A change to account metadata (such as a sort code's classification) that the reports of a locked
 * period are computed from. The ledger lock freezes the records; this keeps their figures frozen too.
 */
export class LockedPeriodClassificationError extends GraphQLError {
  constructor(message: string, extensions: Record<string, unknown> = {}) {
    super(message, {
      extensions: {
        ...extensions,
        code: 'LEDGER_LOCK_CLASSIFICATION_ERROR',
      },
    });
  }
}

/**
 * The text of a `LockedPeriodClassificationError`: what cannot be changed, the lock date, the date
 * the ledger has to be reopened to and where that is done, and the tax year the change can start
 * from instead. One wording for every such refusal.
 *
 * The singular and the plural are each one whole sentence, so the client can translate them
 * (`packages/client/src/i18n/server-he`); `subject` and `what` are phrases it translates too.
 */
export function lockedPeriodClassificationMessage({
  subject,
  what,
  ledgerLock,
  reopenTo,
  earliestFromYear,
  plural = false,
}: {
  /** What the change is made to, as the sentence starts: `Sort code 990 (Financing)` */
  subject: string;
  /** What cannot be changed on it: `tax treatment` */
  what: string;
  ledgerLock: string;
  /** The day before the earliest locked record the check counted */
  reopenTo: string;
  /** The first tax year the change can start from with no locked record in the way */
  earliestFromYear: number;
  /** The subject names more than one thing */
  plural?: boolean;
}): string {
  return plural
    ? `${subject} are used by ledger records in the locked period (the ledger is locked until ${ledgerLock}), so their ${what} cannot be changed. The change would affect the reports of every year from their first record on, not only the last locked year. To make it anyway: in the annual audit screen, step 8 (Lock Ledger), reopen the ledger with ${reopenTo} as the new lock date and a reason (unlockLedger, which is logged), make the change, then lock the ledger again. Or keep the locked years as they were reported: make the change from the tax year ${earliestFromYear} on (classificationFromYear).`
    : `${subject} is used by ledger records in the locked period (the ledger is locked until ${ledgerLock}), so its ${what} cannot be changed. The change would affect the reports of every year from its first record on, not only the last locked year. To make it anyway: in the annual audit screen, step 8 (Lock Ledger), reopen the ledger with ${reopenTo} as the new lock date and a reason (unlockLedger, which is logged), make the change, then lock the ledger again. Or keep the locked years as they were reported: make the change from the tax year ${earliestFromYear} on (classificationFromYear).`;
}

/**
 * A change to a business setting (which tax category fills an accounting role) that the reports of
 * a locked period are computed from. The reports read the setting as it is now, so replacing it
 * would recompute the years that were already reported.
 */
export class LockedPeriodSettingError extends GraphQLError {
  constructor(message: string, extensions: Record<string, unknown> = {}) {
    super(message, {
      extensions: {
        ...extensions,
        code: 'LEDGER_LOCK_SETTING_ERROR',
      },
    });
  }
}

export function errorSimplifier(message: string, error: unknown): GraphQLError {
  console.error(`${message}:`, error);
  if (error instanceof GraphQLError) {
    return error;
  }
  return new GraphQLError(message);
}
