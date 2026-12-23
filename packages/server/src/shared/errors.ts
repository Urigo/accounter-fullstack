import { GraphQLError } from 'graphql';

export class LedgerLockError extends GraphQLError {
  constructor(message = 'Cannot adjust locked ledger records') {
    super(message, {
      extensions: {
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

export function errorSimplifier(message: string, error: unknown): GraphQLError {
  console.error(`${message}:`, error);
  if (error instanceof GraphQLError) {
    return error;
  }
  return new GraphQLError(message);
}
