/**
 * The mark in the description of a ledger record that was posted because of the ledger lock: see
 * `reconcileLedgerWithLock`.
 */

/** Starts the description of a record that cancels a frozen record. */
export const STORNO_REVERSAL_DESCRIPTION_PREFIX = 'Storno';
/** Starts the description of a record posted on behalf of a closed period. */
export const STORNO_CORRECTION_DESCRIPTION_PREFIX = 'Storno correction';

const STORNO_DESCRIPTION_PATTERN = new RegExp(
  `^(?:${STORNO_CORRECTION_DESCRIPTION_PREFIX}|${STORNO_REVERSAL_DESCRIPTION_PREFIX})(?:: |$)`,
);

/** The description as the generation wrote it, without the storno mark; null stays null. */
export function stripStornoMark(description: string | null): string | null {
  return description ? description.replace(STORNO_DESCRIPTION_PATTERN, '') || null : description;
}

/** The description with the storno mark `prefix`, replacing any mark it already has. */
export function withStornoMark(description: string | null, prefix: string): string {
  const original = stripStornoMark(description);
  return original ? `${prefix}: ${original}` : prefix;
}
