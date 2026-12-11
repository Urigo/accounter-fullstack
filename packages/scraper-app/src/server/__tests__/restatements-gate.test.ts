import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangedTransaction, ServerMessage } from '../../shared/ws-protocol.js';
import { RestatementsGate } from '../restatements-gate.js';

const restatements: ChangedTransaction[] = [
  { id: 'r1', changedFields: [{ field: 'date', oldValue: '2026-01-02', newValue: '2026-01-01' }] },
  { id: 'r2', changedFields: [{ field: 'name', oldValue: 'SHOP', newValue: 'SHOP LTD' }] },
];

let emitted: ServerMessage[];
const emit = (msg: ServerMessage) => emitted.push(msg);

beforeEach(() => {
  emitted = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RestatementsGate', () => {
  it('asks nothing when there is nothing to review', async () => {
    const gate = new RestatementsGate();
    await expect(gate.ask({ sourceId: 's', emit, restatements: [] })).resolves.toEqual([]);
    expect(emitted).toEqual([]);
    expect(gate.hasPending('s')).toBe(false);
  });

  it('pauses with the restatements and resolves with the ids the user chose', async () => {
    const gate = new RestatementsGate();
    const answer = gate.ask({ sourceId: 's', emit, restatements });

    expect(emitted).toEqual([{ type: 'task-restatements-pending', sourceId: 's', restatements }]);
    expect(gate.hasPending('s')).toBe(true);

    gate.submit('s', ['r2']);
    await expect(answer).resolves.toEqual(['r2']);
    expect(emitted.at(-1)).toEqual({ type: 'task-restatements-resolved', sourceId: 's' });
    expect(gate.hasPending('s')).toBe(false);
  });

  it('keeps only ids it offered, each once', async () => {
    const gate = new RestatementsGate();
    const answer = gate.ask({ sourceId: 's', emit, restatements });
    gate.submit('s', ['r1', 'r1', 'not-offered']);
    await expect(answer).resolves.toEqual(['r1']);
  });

  it('skips them all on cancel', async () => {
    const gate = new RestatementsGate();
    const answer = gate.ask({ sourceId: 's', emit, restatements });
    gate.cancel('s');
    await expect(answer).resolves.toEqual([]);
    expect(emitted.at(-1)).toEqual({ type: 'task-restatements-resolved', sourceId: 's' });
  });

  it('skips them all when nobody answers in time', async () => {
    vi.useFakeTimers();
    const gate = new RestatementsGate();
    const answer = gate.ask({ sourceId: 's', emit, restatements, timeoutMs: 1000 });
    vi.advanceTimersByTime(1000);
    await expect(answer).resolves.toEqual([]);
    expect(gate.hasPending('s')).toBe(false);
  });

  it('skips for every paused task when the window goes away', async () => {
    const gate = new RestatementsGate();
    const a = gate.ask({ sourceId: 'a', emit, restatements });
    const b = gate.ask({ sourceId: 'b', emit, restatements });
    gate.cancelAll();
    await expect(Promise.all([a, b])).resolves.toEqual([[], []]);
    expect(gate.hasPending('a') || gate.hasPending('b')).toBe(false);
  });

  it('skips a later ask at once, asking nothing, after the window went away', async () => {
    vi.useFakeTimers();
    const gate = new RestatementsGate();
    gate.cancelAll();
    // Resolves without the timeout running: no timer advances here.
    await expect(gate.ask({ sourceId: 's', emit, restatements })).resolves.toEqual([]);
    expect(emitted).toEqual([]);
    expect(gate.hasPending('s')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores an answer when nothing is waiting, and a second answer', async () => {
    const gate = new RestatementsGate();
    gate.submit('s', ['r1']);
    expect(emitted).toEqual([]);

    const answer = gate.ask({ sourceId: 's', emit, restatements });
    gate.submit('s', ['r1']);
    gate.submit('s', ['r2']);
    await expect(answer).resolves.toEqual(['r1']);
    expect(emitted.filter(m => m.type === 'task-restatements-resolved')).toHaveLength(1);
  });
});
