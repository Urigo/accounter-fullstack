import { describe, expect, it } from 'vitest';
import { eventFingerprints, filingKey, noticeFingerprints, round2 } from '../rows.helper.js';
import { event, filing, notice } from './fixtures.js';

describe('eventFingerprints', () => {
  const payment = event({ amount: -1200, eventCode: '610', valueDate: '2026-02-15', meaning: 'PAYMENT' });
  const fine = event({ amount: 150, eventCode: '260', valueDate: '2026-02-20', meaning: 'FINE' });

  it('gives a movement the same key in every export that carries it', () => {
    const [first] = eventFingerprints([payment]);
    const [, again] = eventFingerprints([fine, payment]);
    expect(again).toBe(first);
  });

  it('does not depend on how the authority labels the movement', () => {
    expect(eventFingerprints([{ ...payment, eventLabel: 'Payment', topicLabel: 'VAT' }])).toEqual(
      eventFingerprints([payment]),
    );
  });

  it('tells two payments of one amount on one day apart', () => {
    const [first, second, third] = eventFingerprints([payment, payment, payment]);
    expect(new Set([first, second, third]).size).toBe(3);
    // The first of them keeps the key it has when it stands alone.
    expect(first).toBe(eventFingerprints([payment])[0]);
  });

  it('changes with the amount, the date and the reference', () => {
    const [base] = eventFingerprints([payment]);
    for (const other of [
      { ...payment, amount: -1200.01 },
      { ...payment, valueDate: '2026-02-16' },
      { ...payment, reference: 'R-1' },
    ]) {
      expect(eventFingerprints([other])[0]).not.toBe(base);
    }
  });
});

describe('noticeFingerprints', () => {
  it('keys a letter by what it is, and tells repeats apart', () => {
    const letter = notice();
    const [first, second] = noticeFingerprints([letter, letter]);
    expect(first).not.toBe(second);
    expect(noticeFingerprints([{ ...letter, state: 'Closed' }])[0]).toBe(first);
    expect(noticeFingerprints([{ ...letter, amount: 351 }])[0]).not.toBe(first);
  });
});

describe('filingKey', () => {
  it('is shared by the versions of one report', () => {
    const report = filing();
    const amended = { ...report, version: 'AMENDED' };
    expect(filingKey(amended)).toBe(filingKey(report));
    expect(filingKey({ ...report, periodFrom: '2026-02-01', periodTo: '2026-02-28' })).not.toBe(
      filingKey(report),
    );
  });
});

describe('round2', () => {
  it('rounds to agorot and has no negative zero', () => {
    expect(round2(10.006)).toBe(10.01);
    expect(Object.is(round2(-0.001), 0)).toBe(true);
  });
});
