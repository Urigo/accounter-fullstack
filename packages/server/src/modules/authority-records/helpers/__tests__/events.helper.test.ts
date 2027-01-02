import { describe, expect, it } from 'vitest';
import { subjectKeys } from '../differences.helper.js';
import { compareEvents } from '../events.helper.js';
import { event, resolution, resolutionsOf, storedEvents } from './fixtures.js';

const NONE = new Map<string, never>();
const covered = { coveredFrom: '2026-01-01', coveredTo: '2026-03-31' };

describe('compareEvents', () => {
  const [charge, payment, fine, refund, offset] = storedEvents('s1', [
    event({ amount: 1200, valueDate: '2026-02-10', meaning: 'CHARGE' }),
    event({ amount: -1200, valueDate: '2026-02-17', meaning: 'PAYMENT' }),
    event({ amount: 150, valueDate: '2026-03-05', meaning: 'FINE' }),
    event({ amount: 400, valueDate: '2026-03-10', meaning: 'REFUND' }),
    event({ amount: 500, valueDate: '2026-03-12', meaning: 'OFFSET' }),
  ]);
  const events = [charge, payment, fine, refund, offset];
  const bank = [{ id: 'b-paid', date: '2026-02-15', amount: -1200 }];

  const compare = (overrides: Partial<Parameters<typeof compareEvents>[0]> = {}) =>
    compareEvents({
      events,
      bankMovements: bank,
      offsetPairs: NONE,
      resolutions: NONE,
      ...covered,
      ...overrides,
    });

  const rowOf = (comparison: ReturnType<typeof compareEvents>, fingerprint: string) =>
    comparison.rows.find(row => row.event.fingerprint === fingerprint)!;

  it('stands a payment next to its bank transfer', () => {
    expect(rowOf(compare(), payment.fingerprint)).toMatchObject({
      matchKind: 'BANK',
      bankMovementId: 'b-paid',
      difference: { status: 'MATCH' },
    });
  });

  it('leaves a refund the bank does not show open, for its whole amount', () => {
    expect(rowOf(compare(), refund.fingerprint)).toMatchObject({
      matchKind: 'NONE',
      difference: { status: 'OPEN', difference: 400 },
    });
  });

  it('reports a fine as something only the authority knows', () => {
    expect(rowOf(compare(), fine.fingerprint).difference).toMatchObject({ status: 'OPEN', difference: 150 });
  });

  it('expects nothing next to the charge of a report', () => {
    expect(rowOf(compare(), charge.fingerprint)).toMatchObject({
      matchKind: 'NOT_EXPECTED',
      difference: { status: 'NOT_COMPARED', difference: null },
    });
  });

  it('stands an offset next to the row on the other file', () => {
    expect(rowOf(compare(), offset.fingerprint).difference.status).toBe('OPEN');
    expect(
      rowOf(compare({ offsetPairs: new Map([[offset.fingerprint, 'other-file-row']]) }), offset.fingerprint),
    ).toMatchObject({ matchKind: 'OFFSET', offsetWith: 'other-file-row', difference: { status: 'MATCH' } });
  });

  it('compares no payment when the bank could not be searched', () => {
    const comparison = compare({ bankMovements: null });
    expect(rowOf(comparison, payment.fingerprint).difference.status).toBe('NOT_COMPARED');
    // A fine needs no bank to be a difference.
    expect(rowOf(comparison, fine.fingerprint).difference.status).toBe('OPEN');
    expect(comparison.bankOnly).toEqual([]);
  });

  it('keeps a decision about a fine', () => {
    const key = subjectKeys.event(fine.fingerprint);
    const comparison = compare({
      resolutions: resolutionsOf(resolution({ subjectKey: key, kind: 'BOOKED', difference: 150 })),
    });
    expect(rowOf(comparison, fine.fingerprint).difference.status).toBe('BOOKED');
  });

  it('reports a transfer to the authority that the authority does not show', () => {
    const comparison = compare({
      bankMovements: [...bank, { id: 'b-unknown', date: '2026-03-01', amount: -700 }],
    });
    expect(comparison.bankOnly).toEqual([
      {
        bankMovementId: 'b-unknown',
        // The business paid 700 the authority has not credited, so the authority shows 700 more.
        difference: expect.objectContaining({ status: 'OPEN', difference: 700 }),
      },
    ]);
  });

  it('does not hold the authority to a transfer of the last days or of before its list', () => {
    const comparison = compare({
      bankMovements: [
        ...bank,
        { id: 'b-recent', date: '2026-03-28', amount: -700 },
        { id: 'b-before', date: '2025-12-20', amount: -650 },
      ],
    });
    expect(comparison.bankOnly).toEqual([]);
  });
});
