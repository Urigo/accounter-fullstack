import { describe, expect, it } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { identifyInterestTransactionIds } from '../bank-deposit-interest.helper.js';
import { buildDepositTimeline, type DepositMovement } from '../deposit-timeline.helper.js';

/*
 * A bank deposit charge that holds several movements: every deposit and withdrawal is principal,
 * and only the bank's interest lines are interest. All ids and figures are made up; the
 * descriptions are the wording the bank uses for these lines.
 */

const DEPOSIT = 'הפקדה לפקדון TRASFER TO DEP';
const WITHDRAWAL = "משיכת פקדון DEPOSIT W'TRL";
const INTEREST = 'ריבית מפקדון DEPOSIT INT';

type Row = { id: string; chargeId: string; date: string; amount: number; description: string };

// passed as a variable, so a rule that does not read the description still accepts it
const rowAccessors = {
  getId: (row: Row) => row.id,
  getChargeId: (row: Row) => row.chargeId,
  getAmount: (row: Row) => row.amount,
  getDescription: (row: Row) => row.description,
};

const interestIdsOf = (rows: Row[]) =>
  [...identifyInterestTransactionIds(rows, rowAccessors)].sort();

/** The deposit's timeline, with principal and interest told apart by the shared rule */
function timelineOf(rows: Row[]) {
  const interestIds = identifyInterestTransactionIds(rows, rowAccessors);
  const movements: DepositMovement[] = rows.map(row => ({
    id: row.id,
    chargeId: row.chargeId,
    date: row.date as TimelessDateString,
    amount: row.amount,
    rate: 1,
    isPrincipal: !interestIds.has(row.id),
  }));
  return buildDepositTimeline({
    currency: 'ILS',
    localCurrency: 'ILS',
    movements,
    isClosed: false,
  });
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const opening: Row = {
  id: 'open',
  chargeId: 'opening',
  date: '2025-05-01',
  amount: -20_000,
  description: DEPOSIT,
};

const twoDeposits: Row[] = [
  { id: 'd1', chargeId: 'c', date: '2025-06-02', amount: -5000, description: DEPOSIT },
  { id: 'd2', chargeId: 'c', date: '2025-06-04', amount: -3000, description: DEPOSIT },
];

const depositAndTwoWithdrawals: Row[] = [
  { id: 'd1', chargeId: 'c', date: '2025-06-02', amount: -10_000, description: DEPOSIT },
  { id: 'w1', chargeId: 'c', date: '2025-06-05', amount: 2000, description: WITHDRAWAL },
  { id: 'w2', chargeId: 'c', date: '2025-06-09', amount: 3000, description: WITHDRAWAL },
];

const twoWithdrawalsWithInterest: Row[] = [
  opening,
  { id: 'w1', chargeId: 'c', date: '2025-06-05', amount: 2000, description: WITHDRAWAL },
  { id: 'w1i', chargeId: 'c', date: '2025-06-05', amount: 0.5, description: INTEREST },
  { id: 'w2', chargeId: 'c', date: '2025-06-09', amount: 3000, description: WITHDRAWAL },
  { id: 'w2i', chargeId: 'c', date: '2025-06-09', amount: 0.8, description: INTEREST },
];

describe('a bank deposit charge with several movements', () => {
  describe('which lines are interest', () => {
    it('takes neither of two deposits as interest', () => {
      expect(interestIdsOf(twoDeposits)).toEqual([]);
    });

    it('takes neither of two partial withdrawals, nor the deposit, as interest', () => {
      expect(interestIdsOf(depositAndTwoWithdrawals)).toEqual([]);
    });

    it('takes only the interest lines of two withdrawals as interest', () => {
      expect(interestIdsOf(twoWithdrawalsWithInterest)).toEqual(['w1i', 'w2i']);
    });

    it('still takes the small line of a single withdrawal as its interest', () => {
      expect(interestIdsOf(twoWithdrawalsWithInterest.slice(0, 3))).toEqual(['w1i']);
    });
  });

  describe('the deposit timeline', () => {
    it('carries both deposits as principal', () => {
      const steps = timelineOf(twoDeposits).steps.filter(step => step.chargeId === 'c');
      expect(sum(steps.map(step => step.principalFlow))).toBeCloseTo(8000, 6);
      expect(sum(steps.map(step => step.visibleInterest))).toBeCloseTo(0, 6);
    });

    it('carries the deposit and both withdrawals as principal', () => {
      const timeline = timelineOf(depositAndTwoWithdrawals);
      const steps = timeline.steps.filter(step => step.chargeId === 'c');
      expect(sum(steps.map(step => step.principalFlow))).toBeCloseTo(5000, 6);
      expect(sum(steps.map(step => step.visibleInterest))).toBeCloseTo(0, 6);
      expect(timeline.finalPrincipal).toBeCloseTo(5000, 6);
    });

    it('takes both withdrawals out of the principal and counts only the real interest', () => {
      const timeline = timelineOf(twoWithdrawalsWithInterest);
      const steps = timeline.steps.filter(step => step.chargeId === 'c');
      expect(sum(steps.map(step => step.principalFlow))).toBeCloseTo(-5000, 6);
      expect(sum(steps.map(step => step.visibleInterest))).toBeCloseTo(1.3, 6);
      expect(timeline.finalPrincipal).toBeCloseTo(15_000, 6);
      expect(timeline.totalInterest).toBeCloseTo(1.3, 6);
    });
  });
});
