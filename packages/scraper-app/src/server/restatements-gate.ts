import type { RestatementEntry, RestatementKind, ServerMessage } from '../shared/ws-protocol.js';

/** How long a paused task waits for the user before it skips every restatement. */
export const RESTATEMENTS_GATE_TIMEOUT_MS = 15 * 60_000;

export type RestatementsAsk = {
  sourceId: string;
  emit: (msg: ServerMessage) => void;
  /**
   * Each is a stored transaction the bank restated, with the fields the update would change, or
   * (`kind: 'security-prices'`) a security whose price history the bank rewrote.
   */
  restatements: RestatementEntry[];
  /** `transactions` when absent. */
  kind?: RestatementKind;
  /** The business whose data it is, for the user to see. */
  businessName?: string;
  timeoutMs?: number;
};

/** What the user decided: the ids to update, and whether anyone answered at all. */
export type RestatementsAnswer = {
  updateIds: string[];
  /**
   * False when nobody answered: the timeout, the window going away, or the ask being cancelled.
   * True for an answer, including an explicit skip (no ids).
   */
  answered: boolean;
};

/**
 * Holds a task while the user decides which restated transactions to update. The bank rewrote
 * deals Accounter already has (a new date, name or notes); the server pairs each with the stored
 * row and changes nothing until the user approves it. One gate per run, shared by its tasks, like
 * the accounts gate. Unlike that gate, nothing here fails the task: giving up, the timeout or the
 * window going away all skip, and a skipped restatement is offered again on the next scrape.
 */
export class RestatementsGate {
  private readonly pending = new Map<string, (updateIds: string[], answered: boolean) => void>();
  /** Set when the app's window went away: nobody can answer any more, so nothing waits. */
  private closed = false;

  /**
   * Emits `task-restatements-pending` and resolves with the ids the user chose to update: only
   * ids that were offered, each once. An empty list means skip them all. Once the window has gone
   * away it skips at once, rather than hold the task (and its bank session) until the timeout.
   */
  async ask(request: RestatementsAsk): Promise<string[]> {
    return (await this.askForAnswer(request)).updateIds;
  }

  /**
   * `ask`, telling an answer (an explicit skip included) from no answer at all: the timeout, the
   * window going away, or a cancel. Nothing to review counts as answered.
   */
  askForAnswer({
    sourceId,
    emit,
    restatements,
    kind,
    businessName,
    timeoutMs = RESTATEMENTS_GATE_TIMEOUT_MS,
  }: RestatementsAsk): Promise<RestatementsAnswer> {
    if (restatements.length === 0) return Promise.resolve({ updateIds: [], answered: true });
    if (this.closed) return Promise.resolve({ updateIds: [], answered: false });

    this.cancel(sourceId);
    const offered = new Set(restatements.map(r => r.id));
    return new Promise<RestatementsAnswer>(resolve => {
      const settle = (updateIds: string[], answered: boolean) => {
        clearTimeout(timer);
        this.pending.delete(sourceId);
        emit({ type: 'task-restatements-resolved', sourceId });
        resolve({ updateIds: [...new Set(updateIds)].filter(id => offered.has(id)), answered });
      };
      const timer = setTimeout(() => settle([], false), timeoutMs);
      this.pending.set(sourceId, settle);
      emit({
        type: 'task-restatements-pending',
        sourceId,
        ...(kind ? { kind } : {}),
        ...(businessName ? { businessName } : {}),
        restatements,
      });
    });
  }

  /** The user's answer. Ignored when the task isn't waiting (already answered or timed out). */
  submit(sourceId: string, updateIds: string[]): void {
    this.pending.get(sourceId)?.(updateIds, true);
  }

  /** Skips every restatement the task is waiting on, as unanswered. */
  cancel(sourceId: string): void {
    this.pending.get(sourceId)?.([], false);
  }

  /**
   * Skips for every paused task, as when the app's window goes away mid-run, and every later ask:
   * the run's tasks go on, but nobody is there to answer.
   */
  cancelAll(): void {
    this.closed = true;
    // Each settle deletes its own entry, which a Map's iteration allows.
    for (const settle of this.pending.values()) settle([], false);
  }

  hasPending(sourceId: string): boolean {
    return this.pending.has(sourceId);
  }
}
