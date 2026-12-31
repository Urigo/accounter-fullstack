import type { SourceType } from '../shared/source-types.js';
import type { MissingAccounts, ServerMessage } from '../shared/ws-protocol.js';
import { accountsNotSetUpError } from './missing-accounts.js';
import { BlockedError } from './scrape-runner.js';

/** How long a paused task waits for the user before it ends as blocked. */
export const ACCOUNTS_GATE_TIMEOUT_MS = 15 * 60_000;

/** One look at the accounts a scrape found so far. */
export type GateResult = {
  /** Accounts the user hasn't decided on in the Accounts tab yet (new, or with no business). */
  unknown: string[];
  /** Accounts the user chose to ignore: not fetched where that can be avoided, never uploaded. */
  ignored: string[];
  /**
   * Accounts an upload would be refused for, because the Accounter business they go to doesn't
   * have them. One entry per business, none when there is nothing to fix.
   */
  missing: MissingAccounts[];
};

export type GateCheck = {
  sourceId: string;
  /** The source the task-blocked message names when the user gives up. */
  sourceType: SourceType;
  emit: (msg: ServerMessage) => void;
  /** Re-run on every "Check again", so it must read the vault and Accounter afresh. */
  evaluate: () => Promise<GateResult>;
  timeoutMs?: number;
};

function isClear(result: GateResult): boolean {
  return result.unknown.length === 0 && result.missing.length === 0;
}

type Pending = {
  recheck: () => void;
  cancel: () => void;
};

/**
 * Holds a task while the accounts it found need the user: approving them in the Accounts tab,
 * creating them in Accounter, or both. Like the OTP prompt, the task's browser session stays
 * open, so once the user clicks "Check again" with everything resolved the scrape continues
 * where it stopped, with no second sign-in. One gate per run, shared by its tasks.
 */
export class AccountsGate {
  private readonly pending = new Map<string, Pending>();
  /** Set by `cancelAll`: nobody is left to answer, so a later pause ends at once. */
  private closed = false;

  /**
   * Resolves with the result once nothing is unknown or missing: at once when that is already
   * so. Otherwise emits `task-accounts-pending` and waits for `recheck` or `cancel`. Cancelling,
   * or the timeout, ends the task as it ends without the gate: blocked when accounts still need
   * approving (after emitting `task-blocked`), else refused with the missing accounts.
   */
  async check({
    sourceId,
    sourceType,
    emit,
    evaluate,
    timeoutMs = ACCOUNTS_GATE_TIMEOUT_MS,
  }: GateCheck): Promise<GateResult> {
    const first = await evaluate();
    if (isClear(first)) return first;

    this.cancel(sourceId);
    return new Promise<GateResult>((resolve, reject) => {
      let latest = first;
      let checking = false;

      const announce = () =>
        emit({
          type: 'task-accounts-pending',
          sourceId,
          unknownAccounts: latest.unknown,
          ...(latest.missing.length > 0 && { missingAccounts: latest.missing }),
        });

      const settle = () => {
        clearTimeout(timer);
        this.pending.delete(sourceId);
      };

      const giveUp = () => {
        settle();
        if (latest.unknown.length > 0) {
          emit({
            type: 'task-blocked',
            sourceId,
            sourceType,
            unknownAccounts: latest.unknown,
          });
          reject(new BlockedError(latest.unknown));
        } else {
          // isClear is false, so with nothing unknown something is missing.
          reject(accountsNotSetUpError(latest.missing));
        }
      };

      const recheck = () => {
        if (checking) return;
        checking = true;
        evaluate()
          .then(result => {
            // Cancelled or timed out while the check ran: that already ended the task.
            if (this.pending.get(sourceId) !== entry) return;
            latest = result;
            if (isClear(result)) {
              settle();
              emit({ type: 'task-accounts-resolved', sourceId });
              resolve(result);
            } else {
              announce();
            }
          })
          .catch((error: unknown) => {
            if (this.pending.get(sourceId) !== entry) return;
            settle();
            reject(error);
          })
          .finally(() => {
            checking = false;
          });
      };

      const entry: Pending = { recheck, cancel: giveUp };
      const timer = setTimeout(giveUp, timeoutMs);
      this.pending.set(sourceId, entry);
      // The window went away before this task got here, or during its first check.
      if (this.closed) {
        giveUp();
        return;
      }
      announce();
    });
  }

  recheck(sourceId: string): void {
    this.pending.get(sourceId)?.recheck();
  }

  cancel(sourceId: string): void {
    this.pending.get(sourceId)?.cancel();
  }

  /**
   * Ends every paused task, as when the app's window goes away mid-run. A task that reaches the
   * gate afterwards ends the same way instead of pausing, since no one can answer it.
   */
  cancelAll(): void {
    this.closed = true;
    // Each cancel deletes its own entry, which a Map's iteration allows.
    for (const entry of this.pending.values()) entry.cancel();
  }

  hasPending(sourceId: string): boolean {
    return this.pending.has(sourceId);
  }
}
