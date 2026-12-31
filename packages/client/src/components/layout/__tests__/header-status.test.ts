import { describe, expect, it } from 'vitest';
import { MissingChargeInfo } from '../../../gql/graphql.js';
import { attentionFilter } from '../attention-badge.js';
import { describeBusinessScope } from '../business-scope-switcher.js';
import { formatAgo, summarizeSync } from '../sync-status.js';

describe('attentionFilter', () => {
  it('asks for every kind of missing information', () => {
    expect(attentionFilter(null)).toEqual({ missingInfo: Object.values(MissingChargeInfo) });
  });

  it('starts the day after the ledger lock', () => {
    expect(attentionFilter('2026-06-30').fromAnyDate).toBe('2026-07-01');
    expect(attentionFilter('2026-12-31').fromAnyDate).toBe('2027-01-01');
  });
});

describe('summarizeSync', () => {
  const now = new Date('2026-12-14T12:00:00Z');

  it('takes the newest import across accounts and lists accounts newest first', () => {
    const summary = summarizeSync(
      [
        { id: 'a', name: 'Card', lastImportedAt: '2026-12-14T09:00:00Z' },
        { id: 'b', name: 'Old deposit', lastImportedAt: null },
        { id: 'c', name: 'Bank', lastImportedAt: new Date('2026-12-14T11:00:00Z') },
        { id: 'd', name: 'Dormant', lastImportedAt: '2026-11-01T00:00:00Z' },
      ],
      now,
    );
    expect(summary.latest?.toISOString()).toBe('2026-12-14T11:00:00.000Z');
    expect(summary.stale).toBe(false);
    expect(summary.accounts.map(a => [a.name, a.stale])).toEqual([
      ['Bank', false],
      ['Card', false],
      ['Dormant', true],
      ['Old deposit', false],
    ]);
  });

  it('is stale when nothing came in for three days', () => {
    const summary = summarizeSync(
      [{ id: 'a', name: 'Bank', lastImportedAt: '2026-12-11T11:00:00Z' }],
      now,
    );
    expect(summary.stale).toBe(true);
  });

  it('has no latest import when no account has any', () => {
    const summary = summarizeSync([{ id: 'a', name: 'Bank', lastImportedAt: null }], now);
    expect(summary.latest).toBeNull();
    expect(summary.stale).toBe(false);
  });
});

describe('describeBusinessScope', () => {
  const options = [
    { id: 'b1', name: 'Acme' },
    { id: 'b2', name: 'Globex' },
    { id: 'b3', name: 'Initech' },
  ];

  it('names the scope', () => {
    expect(describeBusinessScope([], options)).toBe('All businesses');
    expect(describeBusinessScope([], [options[0]])).toBe('Acme');
    expect(describeBusinessScope(['b2'], options)).toBe('Globex');
    expect(describeBusinessScope(['b3', 'b1'], options)).toBe('Initech +1');
  });
});

describe('formatAgo', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  const before = (ms: number) => new Date(now.getTime() - ms);

  it('picks the largest whole unit', () => {
    expect(formatAgo(before(20_000), now)).toBe('just now');
    expect(formatAgo(before(5 * 60_000), now)).toBe('5m ago');
    expect(formatAgo(before(3 * 3_600_000), now)).toBe('3h ago');
    expect(formatAgo(before(47 * 3_600_000), now)).toBe('47h ago');
    expect(formatAgo(before(4 * 86_400_000), now)).toBe('4d ago');
  });
});
