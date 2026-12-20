import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  calculateFifoCostBasis,
  calculateFifoHolding,
  type CostBasisExecution,
} from '../security-cost-basis.helper.js';

/*
 * FIFO purchase cost of the units a redemption (or a sale) takes out of its account's position,
 * replayed from the ingested executions of one security across the owner's accounts. All values
 * are made up.
 */

const USD_LABEL = 'דולר ארה"ב';
/** Two of the owner's portfolio accounts, at the same bank and branch */
const OLD_ACCOUNT = 111111;
const NEW_ACCOUNT = 222222;
const EUR_LABEL = 'אירו';

function execution(overrides: Partial<CostBasisExecution> & Pick<CostBasisExecution, 'id'>) {
  return {
    trade_date: '2024-01-10',
    trade_type: 'קניה',
    security: '1111111',
    nv: '10',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: '-1000.00',
    net_value_settlement_currency: '-1000.00',
    net_value_nis: '-3700.00',
    transaction_type: 'קניה',
    trade_price: '100',
    is_cancel_transaction: 'לא',
    payment_type: null,
    trade_gross_value_trade_currency: null,
    bank_number: 12,
    branch_number: 600,
    account_number: OLD_ACCOUNT,
    ...overrides,
  } satisfies CostBasisExecution;
}

const buy = (id: string, tradeDate: TimelessDateString, units: number, cost: number) =>
  execution({
    id,
    trade_date: tradeDate,
    nv: String(units),
    net_value_trade_currency: String(-cost),
    net_value_settlement_currency: String(-cost),
  });

const sell = (id: string, tradeDate: TimelessDateString, units: number, proceeds: number) =>
  execution({
    id,
    trade_date: tradeDate,
    trade_type: 'מכירה',
    nv: String(units),
    net_value_trade_currency: String(proceeds),
    net_value_settlement_currency: String(proceeds),
  });

const redemption = (id: string, tradeDate: TimelessDateString, units: number, proceeds: number) =>
  execution({
    id,
    trade_date: tradeDate,
    trade_type: 'פדיון',
    nv: String(units),
    net_value_trade_currency: String(proceeds),
    net_value_settlement_currency: String(proceeds),
  });

describe('calculateFifoCostBasis', () => {
  it('costs a fully redeemed single lot at what was paid for it', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), target],
      target,
      Currency.Usd,
    );

    expect(result.redeemedUnits).toBe(10);
    expect(result.coveredUnits).toBe(10);
    expect(result.costForeign).toBeCloseTo(1000, 6);
    expect(result.missingUnits).toBe(0);
    expect(result.unknownCostUnits).toBe(0);
    expect(result.historyStartDate).toBe('2024-01-10');
    expect(result.openingPositionUnknown).toBe(false);
  });

  it('consumes the oldest lots first, splitting a lot when needed', () => {
    const target = redemption('r1', '2025-03-01', 15, 1600);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), buy('b2', '2024-02-10', 10, 1200), target],
      target,
      Currency.Usd,
    );

    // all 10 units of the first lot (1,000) and 5 of the second (5 × 120 = 600)
    expect(result.costForeign).toBeCloseTo(1600, 6);
    expect(result.coveredUnits).toBe(15);
  });

  it('lets earlier sales and redemptions use up the oldest lots before this one', () => {
    const target = redemption('r2', '2025-03-01', 12, 1500);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 1000),
        buy('b2', '2024-02-10', 10, 1200),
        sell('s1', '2024-03-10', 5, 600),
        redemption('r1', '2024-06-10', 3, 330),
        target,
      ],
      target,
      Currency.Usd,
    );

    // 8 units of the first lot are gone; 2 left (200) plus 10 of the second (1,200)
    expect(result.costForeign).toBeCloseTo(1400, 6);
    expect(result.coveredUnits).toBe(12);
  });

  it('replays by trade date and then id, whatever order the rows come in', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [target, buy('b2', '2024-02-10', 10, 1200), buy('b1', '2024-01-10', 10, 1000)],
      target,
      Currency.Usd,
    );

    expect(result.costForeign).toBeCloseTo(1000, 6);
  });

  it('ignores everything after the redemption', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 5, 500), target, buy('b2', '2025-04-01', 10, 900)],
      target,
      Currency.Usd,
    );

    expect(result.coveredUnits).toBe(5);
    expect(result.missingUnits).toBe(5);
  });

  it('skips cancelled executions', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [
        { ...buy('b0', '2024-01-01', 10, 800), is_cancel_transaction: 'כן' },
        buy('b1', '2024-01-10', 10, 1000),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.costForeign).toBeCloseTo(1000, 6);
  });

  it('drops a cancelled sale together with its cancellation, so it takes no lot', () => {
    const target = sell('s2', '2025-03-01', 10, 1300);
    const cancelled = sell('s1', '2024-06-01', 10, 1200);
    const cancellation = {
      ...sell('s1-cancel', '2024-06-03', 10, -1200),
      is_cancel_transaction: 'כן',
    };

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 1000),
        buy('b2', '2024-02-10', 10, 1100),
        cancelled,
        cancellation,
        target,
      ],
      target,
      Currency.Usd,
    );

    // the cancelled sale never happened, so the oldest lot is still there to draw on
    expect(result.lots.map(lot => lot.executionId)).toEqual(['b1']);
    expect(result.costForeign).toBeCloseTo(1000, 6);
    expect(result.openingPositionUnknown).toBe(false);
  });

  it('drops a cancelled buy together with its cancellation, so it adds no lot', () => {
    const target = sell('s1', '2025-03-01', 10, 1300);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 900),
        { ...buy('b1-cancel', '2024-01-11', 10, -900), is_cancel_transaction: 'כן' },
        buy('b2', '2024-02-10', 10, 1100),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.lots.map(lot => lot.executionId)).toEqual(['b2']);
    expect(result.costForeign).toBeCloseTo(1100, 6);
  });

  it('drops a cancelled buy the bank reports as a sale, so it adds no lot', () => {
    const target = sell('s1', '2025-03-01', 10, 1300);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 900),
        { ...sell('b1-cancel', '2024-01-10', 10, 900), is_cancel_transaction: 'כן' },
        buy('b2', '2024-02-10', 10, 1100),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.lots.map(lot => lot.executionId)).toEqual(['b2']);
    expect(result.costForeign).toBeCloseTo(1100, 6);
  });

  it('ignores cash-only actions such as dividends and interest', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 1000),
        execution({
          id: 'i1',
          trade_date: '2024-07-01',
          trade_type: 'ריבית תשלום',
          nv: '0',
          net_value_trade_currency: '50',
          net_value_settlement_currency: '50',
        }),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.costForeign).toBeCloseTo(1000, 6);
    expect(result.coveredUnits).toBe(10);
  });

  it('reports units drawn from lots with no known cost (transfers in, distributions)', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [
        execution({
          id: 't1',
          trade_type: 'העברה לזכות הפקדון',
          nv: '6',
          net_value_trade_currency: '0',
          net_value_settlement_currency: '0',
        }),
        buy('b1', '2024-02-10', 4, 400),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.unknownCostUnits).toBe(6);
    expect(result.coveredUnits).toBe(4);
    expect(result.costForeign).toBeCloseTo(400, 6);
  });

  it('costs units received as a dividend in kind at their gross value', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-02-10', 4, 400),
        execution({
          id: 'd1',
          trade_date: '2024-06-10',
          trade_type: 'הטבה חלוקת מניות',
          payment_type: 'דיבידנד בעין',
          nv: '6',
          trade_gross_value_trade_currency: '720',
          // a distribution's net value is its commission, never its cost
          net_value_trade_currency: '0',
          net_value_settlement_currency: '-2',
        }),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.unknownCostUnits).toBe(0);
    expect(result.coveredUnits).toBe(10);
    expect(result.costForeign).toBeCloseTo(1120, 6);
  });

  it('leaves units of another distribution, or of one in another currency, without cost', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);
    const distribution = (id: string, overrides: Partial<CostBasisExecution>) =>
      execution({
        id,
        trade_date: '2024-06-10',
        trade_type: 'הטבה חלוקת מניות',
        nv: '5',
        trade_gross_value_trade_currency: '600',
        net_value_trade_currency: '0',
        net_value_settlement_currency: '0',
        ...overrides,
      });

    const result = calculateFifoCostBasis(
      [
        distribution('d1', { payment_type: null }),
        distribution('d2', {
          payment_type: 'דיבידנד בעין',
          trade_currency: EUR_LABEL,
          settlement_currency: EUR_LABEL,
        }),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.unknownCostUnits).toBe(10);
    expect(result.coveredUnits).toBe(0);
  });

  it('reports the units the ingested history does not cover', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-05-10', 4, 400), target],
      target,
      Currency.Usd,
    );

    expect(result.coveredUnits).toBe(4);
    expect(result.missingUnits).toBe(6);
    expect(result.historyStartDate).toBe('2024-05-10');
  });

  it('treats a lot bought in another currency as having no known cost in this one', () => {
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [
        execution({
          id: 'b1',
          trade_currency: EUR_LABEL,
          settlement_currency: EUR_LABEL,
          net_value_trade_currency: '-900',
          net_value_settlement_currency: '-900',
        }),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.unknownCostUnits).toBe(10);
    expect(result.coveredUnits).toBe(0);
  });

  it('flags a history that starts mid-position, ahead of every observed lot', () => {
    // units held from before the scraped history: 5 of them are sold before any buy is seen, so
    // an opening holding of unknown size and cost comes first in FIFO order
    const target = redemption('r1', '2025-03-01', 10, 1100);

    const result = calculateFifoCostBasis(
      [sell('s1', '2024-01-05', 5, 500), buy('b1', '2024-02-10', 10, 1000), target],
      target,
      Currency.Usd,
    );

    expect(result.openingPositionUnknown).toBe(true);
  });

  it('does not flag sales the observed lots cover', () => {
    const target = redemption('r1', '2025-03-01', 5, 550);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), sell('s1', '2024-02-10', 5, 600), target],
      target,
      Currency.Usd,
    );

    expect(result.openingPositionUnknown).toBe(false);
  });

  it('takes nothing out for a cancelled redemption', () => {
    const target = { ...redemption('r1', '2025-03-01', 10, 1100), is_cancel_transaction: 'כן' };

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), target],
      target,
      Currency.Usd,
    );

    expect(result.redeemedUnits).toBe(0);
    expect(result.coveredUnits).toBe(0);
  });

  it('reports zero redeemed units when the execution carries none', () => {
    const target = redemption('r1', '2025-03-01', 0, 1100);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), target],
      target,
      Currency.Usd,
    );

    expect(result.redeemedUnits).toBe(0);
    expect(result.coveredUnits).toBe(0);
  });

  it('absorbs a feed-rounding shortfall into the lots drawn, at no extra cost', () => {
    const target = redemption('r1', '2025-03-01', 16002.44, 210_000);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 8099.98, 100_000),
        buy('b2', '2024-02-10', 7902.45, 100_000),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.redeemedUnits).toBeCloseTo(16002.44, 6);
    expect(result.coveredUnits).toBeCloseTo(16002.44, 6);
    expect(result.missingUnits).toBe(0);
    expect(result.unknownCostUnits).toBe(0);
    expect(result.costForeign).toBeCloseTo(200_000, 4);
    expect(result.lots[0]?.executionId).toBe('b1');
    expect(result.lots[0]?.units).toBeCloseTo(8099.98, 6);
    expect(result.lots[1]?.executionId).toBe('b2');
    expect(result.lots[1]?.units).toBeCloseTo(7902.46, 6);
    expect(result.lots[1]?.costForeign).toBeCloseTo(100_000, 4);
  });

  it('still reports a shortfall above the rounding tolerance as missing', () => {
    const target = redemption('r1', '2025-03-01', 10.02, 1100);

    const result = calculateFifoCostBasis(
      [buy('b1', '2024-01-10', 10, 1000), target],
      target,
      Currency.Usd,
    );

    expect(result.coveredUnits).toBe(10);
    expect(result.missingUnits).toBeCloseTo(0.02, 6);
  });

  it('does not read a rounding residue after an earlier sale as an unknown opening position', () => {
    const target = redemption('r1', '2025-03-01', 5, 550);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 1000),
        sell('s1', '2024-02-10', 10.01, 600),
        buy('b2', '2024-03-10', 5, 500),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.openingPositionUnknown).toBe(false);
    expect(result.coveredUnits).toBe(5);
    expect(result.missingUnits).toBe(0);
  });

  it('still flags a shortfall above the rounding tolerance after an earlier sale', () => {
    const target = redemption('r1', '2025-03-01', 5, 550);

    const result = calculateFifoCostBasis(
      [
        buy('b1', '2024-01-10', 10, 1000),
        sell('s1', '2024-02-10', 10.02, 600),
        buy('b2', '2024-03-10', 5, 500),
        target,
      ],
      target,
      Currency.Usd,
    );

    expect(result.openingPositionUnknown).toBe(true);
  });

  describe('lots, and transfers between the owner accounts', () => {
    const inNew = <T extends CostBasisExecution>(row: T): T => ({
      ...row,
      account_number: NEW_ACCOUNT,
    });

    /** Out of the old account, or into the new one unless another account is given */
    const transfer = (
      id: string,
      tradeDate: TimelessDateString,
      units: number,
      direction: 'in' | 'out',
      accountNumber = direction === 'in' ? NEW_ACCOUNT : OLD_ACCOUNT,
    ) =>
      execution({
        id,
        trade_date: tradeDate,
        trade_type: direction === 'in' ? 'העברה לזכות הפקדון' : 'העברה לחובת הפקדון',
        nv: String(units),
        net_value_trade_currency: '0',
        net_value_settlement_currency: '0',
        account_number: accountNumber,
      });

    it('absorbs a rounding residue in a transfer out without flagging the accounts or adding an unknown lot', () => {
      const target = inNew(redemption('r1', '2025-03-01', 10.01, 1100));

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          transfer('out', '2024-06-01', 10.01, 'out'),
          transfer('in', '2024-06-02', 10.01, 'in'),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.openingPositionUnknown).toBe(false);
      expect(result.coveredUnits).toBeCloseTo(10.01, 6);
      expect(result.unknownCostUnits).toBe(0);
      expect(result.missingUnits).toBe(0);
      expect(result.costForeign).toBeCloseTo(1000, 6);
    });

    it('lists the costed lots the units were drawn from, with their acquisitions', () => {
      const target = sell('s1', '2025-03-01', 15, 1800);

      const result = calculateFifoCostBasis(
        [buy('b1', '2024-01-10', 10, 1000), buy('b2', '2024-02-10', 10, 1200), target],
        target,
        Currency.Usd,
      );

      expect(result.lots).toEqual([
        { executionId: 'b1', tradeDate: '2024-01-10', units: 10, costForeign: 1000 },
        { executionId: 'b2', tradeDate: '2024-02-10', units: 5, costForeign: 600 },
      ]);
    });

    it('leaves lots with no known cost out of the list', () => {
      const target = sell('s1', '2025-03-01', 10, 1100);

      const result = calculateFifoCostBasis(
        [
          transfer('t1', '2024-01-05', 4, 'in', OLD_ACCOUNT),
          buy('b1', '2024-02-10', 6, 600),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.unknownCostUnits).toBe(4);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b1']);
    });

    it('carries lots moved between two accounts of the owner with their cost and place', () => {
      // bought in the old account, moved to the new one, where more was bought before it arrived
      const target = inNew(sell('s1', '2025-03-01', 12, 1500));

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          transfer('out', '2024-06-01', 10, 'out'),
          inNew(buy('b2', '2024-06-02', 10, 1500)),
          transfer('in', '2024-06-03', 10, 'in'),
          target,
        ],
        target,
        Currency.Usd,
      );

      // the moved lot takes its purchase-order place, ahead of the new account's own later buy:
      // all 10 of it (1,000), then 2 of the later buy (300)
      expect(result.unknownCostUnits).toBe(0);
      expect(result.openingPositionUnknown).toBe(false);
      expect(result.costForeign).toBeCloseTo(1300, 6);
      expect(result.lots.map(lot => [lot.executionId, lot.units])).toEqual([
        ['b1', 10],
        ['b2', 2],
      ]);
    });

    it('pairs a transfer out with the transfer in of the same day', () => {
      const target = inNew(sell('s1', '2025-03-01', 10, 1100));

      const result = calculateFifoCostBasis(
        // the ids would put the transfer in first
        [
          buy('b1', '2024-01-10', 10, 1000),
          transfer('a-in', '2024-06-01', 10, 'in'),
          transfer('z-out', '2024-06-01', 10, 'out'),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.unknownCostUnits).toBe(0);
      expect(result.costForeign).toBeCloseTo(1000, 6);
    });

    it('does not take an unrelated, later transfer in for the arrival of a transfer out', () => {
      // units given away in March; months later, units of the same security arrive from elsewhere
      const target = inNew(sell('s1', '2025-03-01', 5, 600));

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 5, 500),
          transfer('out', '2024-03-01', 5, 'out'),
          transfer('in', '2024-09-01', 5, 'in'),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.unknownCostUnits).toBe(5);
      expect(result.lots).toEqual([]);
    });

    it('does not pair transfers of different units', () => {
      const target = inNew(sell('s1', '2025-03-01', 10, 1100));

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          transfer('out', '2024-06-01', 10, 'out'),
          transfer('in', '2024-06-02', 8, 'in'),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.unknownCostUnits).toBe(8);
      expect(result.missingUnits).toBe(2);
    });

    it('does not pair a transfer back into the account it left', () => {
      const target = sell('s1', '2025-03-01', 10, 1100);

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          transfer('out', '2024-06-01', 10, 'out'),
          transfer('in', '2024-06-02', 10, 'in', OLD_ACCOUNT),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.unknownCostUnits).toBe(10);
    });

    it('treats units transferred out and never back as gone', () => {
      const target = sell('s1', '2025-03-01', 5, 600);

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 5, 500),
          transfer('out', '2024-03-01', 5, 'out'),
          buy('b2', '2024-04-10', 5, 550),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.costForeign).toBeCloseTo(550, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b2']);
    });

    it('lets a same-day buy cover a sale, whatever their ids', () => {
      const target = sell('a-sell', '2025-03-01', 5, 600);

      const result = calculateFifoCostBasis(
        [buy('z-buy', '2025-03-01', 5, 500), target],
        target,
        Currency.Usd,
      );

      expect(result.coveredUnits).toBe(5);
      expect(result.costForeign).toBeCloseTo(500, 6);
    });
  });

  describe('a buy the bank reverses the same day, unflagged', () => {
    // two buys of different units for the same amount, and a sale of one of them; the ids rank
    // the kept buy first, so plain FIFO would have the sale draw on it
    const kept = buy('a-kept', '2025-03-01', 98, 10_000);
    const reversed = buy('b-reversed', '2025-03-01', 100, 10_000);
    const reversal = sell('c-reversal', '2025-03-01', 100, 10_000);
    const dividendInKind = execution({
      id: 'd1',
      trade_date: '2025-06-01',
      trade_type: 'הטבה חלוקת מניות',
      payment_type: 'דיבידנד בעין',
      nv: '2',
      trade_gross_value_trade_currency: '200',
      net_value_trade_currency: '0',
      net_value_settlement_currency: '0',
    });

    it('costs the reversing sale at the buy it reverses, so it gains nothing', () => {
      const result = calculateFifoCostBasis([kept, reversed, reversal], reversal, Currency.Usd);

      expect(result.coveredUnits).toBe(100);
      expect(result.costForeign).toBeCloseTo(10_000, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b-reversed']);
    });

    it('leaves the lot of the buy that was not reversed for later sales', () => {
      const target = sell('e-sale', '2025-07-01', 98, 12_000);

      const result = calculateFifoCostBasis(
        [kept, reversed, reversal, target],
        target,
        Currency.Usd,
      );

      expect(result.lots.map(lot => lot.executionId)).toEqual(['a-kept']);
      expect(result.costForeign).toBeCloseTo(10_000, 6);
    });

    it('holds the kept buy and a later dividend in kind at their cost', () => {
      const result = calculateFifoHolding(
        [kept, reversed, reversal, dividendInKind],
        '2025-12-31',
        Currency.Usd,
      );

      expect(result.units).toBe(100);
      expect(result.costForeign).toBeCloseTo(10_200, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['a-kept', 'd1']);
    });
  });

  describe('per account', () => {
    const inAccount = <T extends CostBasisExecution>(row: T, accountNumber: number): T => ({
      ...row,
      account_number: accountNumber,
    });
    const old = <T extends CostBasisExecution>(row: T) => inAccount(row, OLD_ACCOUNT);
    const neu = <T extends CostBasisExecution>(row: T) => inAccount(row, NEW_ACCOUNT);
    const moveToNew = (id: string, tradeDate: TimelessDateString, units: number) => [
      old(
        execution({
          id: `${id}-out`,
          trade_date: tradeDate,
          trade_type: 'העברה לחובת הפקדון',
          nv: String(units),
          net_value_trade_currency: '0',
          net_value_settlement_currency: '0',
        }),
      ),
      neu(
        execution({
          id: `${id}-in`,
          trade_date: tradeDate,
          trade_type: 'העברה לזכות הפקדון',
          nv: String(units),
          net_value_trade_currency: '0',
          net_value_settlement_currency: '0',
        }),
      ),
    ];

    it('draws a sale only on the lots of its own account', () => {
      const target = neu(sell('s1', '2025-02-01', 10, 1700));

      const result = calculateFifoCostBasis(
        [
          old(buy('b-old', '2023-03-01', 10, 1000)),
          neu(buy('b-new', '2024-05-01', 10, 1500)),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.costForeign).toBeCloseTo(1500, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b-new']);
    });

    it("leaves another account's lots for that account's own sale", () => {
      const target = old(sell('s-old', '2025-06-01', 10, 1600));

      const result = calculateFifoCostBasis(
        [
          old(buy('b-old', '2023-03-01', 10, 1000)),
          neu(buy('b-new', '2024-05-01', 10, 1500)),
          neu(sell('s-new', '2025-02-01', 10, 1700)),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.costForeign).toBeCloseTo(1000, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b-old']);
    });

    it("places moved lots by purchase date among the receiving account's own lots", () => {
      const target = neu(sell('s1', '2025-06-01', 30, 4000));

      const result = calculateFifoCostBasis(
        [
          neu(buy('b-2023', '2023-02-01', 10, 1000)),
          old(buy('b-2024-01', '2024-01-10', 10, 1100)),
          neu(buy('b-2024-06', '2024-06-10', 10, 1200)),
          ...moveToNew('move', '2025-01-15', 10),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.lots.map(lot => lot.executionId)).toEqual([
        'b-2023',
        'b-2024-01',
        'b-2024-06',
      ]);
      expect(result.costForeign).toBeCloseTo(3300, 6);
    });

    it('does not flag a sale for a gap in another account', () => {
      const target = neu(sell('s-new', '2024-06-01', 5, 600));

      const result = calculateFifoCostBasis(
        [
          old(sell('s-old', '2024-01-05', 5, 500)),
          neu(buy('b-new', '2024-02-10', 5, 500)),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.openingPositionUnknown).toBe(false);
      expect(result.costForeign).toBeCloseTo(500, 6);
    });

    it('flags the receiving account of a transfer out larger than its source held', () => {
      const target = neu(sell('s1', '2025-03-01', 10, 1100));

      const result = calculateFifoCostBasis(
        [old(buy('b1', '2024-01-10', 5, 500)), ...moveToNew('move', '2024-06-01', 10), target],
        target,
        Currency.Usd,
      );

      expect(result.openingPositionUnknown).toBe(true);
    });

    it('flags the receiving account of lots from a source whose history starts mid-position', () => {
      const target = neu(sell('s1', '2025-03-01', 10, 1100));

      const result = calculateFifoCostBasis(
        [
          old(sell('s-old', '2024-01-05', 5, 500)),
          old(buy('b1', '2024-02-10', 10, 1000)),
          ...moveToNew('move', '2024-06-01', 10),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.openingPositionUnknown).toBe(true);
    });

    it("dates the history from the sale's own account", () => {
      const target = neu(sell('s1', '2025-03-01', 5, 600));

      const result = calculateFifoCostBasis(
        [
          old(buy('b-old', '2022-05-01', 5, 400)),
          neu(buy('b-new', '2024-03-01', 5, 500)),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.historyStartDate).toBe('2024-03-01');
    });
  });

  describe('splits and bonus issues booked as transfers', () => {
    const CORPORATE_ACTIONS = 'תשלומים ואירועי חברה';
    /** A consolidation payment type, which the bank also puts on a forward split */
    const CAPITAL_RESTATEMENT = 'איחוד/הפחתת הון';

    /** A one-sided deposit transfer the way the bank books a forward split's credit */
    const corporateTransfer = (
      id: string,
      tradeDate: TimelessDateString,
      units: number,
      direction: 'in' | 'out',
      overrides: Partial<CostBasisExecution> = {},
    ) =>
      execution({
        id,
        trade_date: tradeDate,
        trade_type: direction === 'in' ? 'העברה לזכות הפקדון' : 'העברה לחובת הפקדון',
        transaction_type: CORPORATE_ACTIONS,
        payment_type: CAPITAL_RESTATEMENT,
        trade_price: '0',
        nv: String(units),
        net_value_trade_currency: '0',
        net_value_settlement_currency: '0',
        net_value_nis: '0',
        ...overrides,
      });

    const dividend = (id: string, tradeDate: TimelessDateString, amount: number) =>
      execution({
        id,
        trade_date: tradeDate,
        trade_type: 'דבידנד תשלום',
        transaction_type: CORPORATE_ACTIONS,
        payment_type: 'דיבידנד',
        trade_price: '0',
        nv: '0',
        net_value_trade_currency: String(amount),
        net_value_settlement_currency: String(amount),
      });

    /** A made-up security */
    const DEMO_ETF = '99999901';

    /**
     * A 3-for-1 forward split of DEMO ETF, booked the way the bank books one: an unpaired
     * transfer in at price 0 under corporate events, crediting twice the units held
     */
    const demoSplitHistory = () => [
      execution({
        id: 'demo-buy',
        security: DEMO_ETF,
        trade_date: '2024-03-04',
        nv: '100',
        trade_price: '30',
        net_value_trade_currency: '-3000',
        net_value_settlement_currency: '-3000',
      }),
      { ...dividend('demo-div-1', '2024-04-15', 12), security: DEMO_ETF },
      { ...dividend('demo-div-2', '2024-07-15', 14), security: DEMO_ETF },
      { ...corporateTransfer('demo-split', '2024-08-19', 200, 'in'), security: DEMO_ETF },
    ];

    it('spreads the cost of the holding over the units a split credits', () => {
      const target = { ...sell('demo-sell', '2024-11-05', 300, 3300), security: DEMO_ETF };

      const result = calculateFifoCostBasis([...demoSplitHistory(), target], target, Currency.Usd);

      expect(result.redeemedUnits).toBe(300);
      expect(result.coveredUnits).toBe(300);
      expect(result.unknownCostUnits).toBe(0);
      expect(result.missingUnits).toBe(0);
      expect(result.openingPositionUnknown).toBe(false);
      expect(result.costForeign).toBeCloseTo(3000, 6);
      expect(result.lots).toHaveLength(1);
      expect(result.lots[0]).toMatchObject({
        executionId: 'demo-buy',
        tradeDate: '2024-03-04',
        units: 300,
      });
      expect(result.lots[0]!.costForeign).toBeCloseTo(3000, 6);
    });

    it('costs a partial sale after the split at the post-split unit cost, from the original purchase', () => {
      const target = { ...sell('demo-sell', '2024-11-05', 100, 1100), security: DEMO_ETF };

      const result = calculateFifoCostBasis([...demoSplitHistory(), target], target, Currency.Usd);

      // 100 × 30 / 3 = 100 × 10, not the 100 × 30 the pre-split lot would give
      expect(result.costForeign).toBeCloseTo(1000, 6);
      expect(result.coveredUnits).toBe(100);
      expect(result.unknownCostUnits).toBe(0);
      expect(result.lots).toEqual([
        { executionId: 'demo-buy', tradeDate: '2024-03-04', units: 100, costForeign: 1000 },
      ]);
    });

    it('keeps every lot, its acquisition date and its order through the split', () => {
      const target = sell('s1', '2025-06-01', 30, 4000);

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          buy('b2', '2024-02-10', 10, 1200),
          // 2-for-1: one more unit for each held
          corporateTransfer('split', '2024-05-01', 20, 'in'),
          buy('b3', '2024-05-20', 10, 700),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.lots).toEqual([
        { executionId: 'b1', tradeDate: '2024-01-10', units: 20, costForeign: 1000 },
        { executionId: 'b2', tradeDate: '2024-02-10', units: 10, costForeign: 600 },
      ]);
      expect(result.costForeign).toBeCloseTo(1600, 6);
    });

    it('restates only the account the split is credited to', () => {
      const target = { ...sell('s-new', '2025-06-01', 10, 1500), account_number: NEW_ACCOUNT };

      const result = calculateFifoCostBasis(
        [
          buy('b-old', '2024-01-10', 10, 1000),
          { ...buy('b-new', '2024-02-10', 10, 1200), account_number: NEW_ACCOUNT },
          corporateTransfer('split', '2024-05-01', 10, 'in'),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.costForeign).toBeCloseTo(1200, 6);
      expect(result.lots.map(lot => lot.executionId)).toEqual(['b-new']);
    });

    it('carries the split through to the lots a later move between accounts takes', () => {
      const target = { ...sell('s1', '2025-06-01', 20, 2500), account_number: NEW_ACCOUNT };

      const result = calculateFifoCostBasis(
        [
          buy('b1', '2024-01-10', 10, 1000),
          corporateTransfer('split', '2024-05-01', 10, 'in'),
          execution({
            id: 'move-out',
            trade_date: '2024-09-01',
            trade_type: 'העברה לחובת הפקדון',
            transaction_type: 'העברות',
            trade_price: '0',
            nv: '20',
            net_value_trade_currency: '0',
            net_value_settlement_currency: '0',
          }),
          execution({
            id: 'move-in',
            trade_date: '2024-09-01',
            trade_type: 'העברה לזכות הפקדון',
            transaction_type: 'העברות',
            trade_price: '0',
            nv: '20',
            net_value_trade_currency: '0',
            net_value_settlement_currency: '0',
            account_number: NEW_ACCOUNT,
          }),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.lots).toEqual([
        { executionId: 'b1', tradeDate: '2024-01-10', units: 20, costForeign: 1000 },
      ]);
    });

    describe('keeps an unpaired transfer in of unknown cost when the evidence falls short', () => {
      const cases: Array<[string, Partial<CostBasisExecution>, number]> = [
        [
          'a genuine transfer, filed under transfers with no payment type',
          { transaction_type: 'העברות', payment_type: null },
          20,
        ],
        [
          // the scraper has seen one-sided transfers filed under the corporate-actions bucket
          'a transfer under corporate actions with no payment type',
          { payment_type: null },
          20,
        ],
        [
          'a corporate action that is not a restatement (a compulsory tender offer)',
          { payment_type: 'הצעת רכש כפויה' },
          20,
        ],
        [
          // a consolidation into this security from another one credits the new units at a price
          'a consolidation credited at a price',
          { payment_type: 'איחוד מניות', trade_price: '42.5' },
          20,
        ],
        ['a credit with no reported price', { trade_price: null }, 20],
        ['a credit that is not a whole multiple of the holding', {}, 15],
      ];

      it.each(cases)('%s', (_label, overrides, credited) => {
        const target = sell('s1', '2025-06-01', 10 + credited, 3000);

        const result = calculateFifoCostBasis(
          [
            buy('b1', '2024-01-10', 10, 1000),
            corporateTransfer('t1', '2024-05-01', credited, 'in', overrides),
            target,
          ],
          target,
          Currency.Usd,
        );

        expect(result.unknownCostUnits).toBe(credited);
        expect(result.coveredUnits).toBe(10);
        expect(result.costForeign).toBeCloseTo(1000, 6);
      });

      it('a credit to an account that holds nothing', () => {
        const target = sell('s1', '2025-06-01', 20, 3000);

        const result = calculateFifoCostBasis(
          [corporateTransfer('t1', '2024-05-01', 20, 'in'), target],
          target,
          Currency.Usd,
        );

        expect(result.unknownCostUnits).toBe(20);
        expect(result.coveredUnits).toBe(0);
      });

      it('a credit to an account whose history starts mid-position', () => {
        const target = sell('s2', '2025-06-01', 20, 3000);

        const result = calculateFifoCostBasis(
          [
            sell('s1', '2024-01-05', 5, 500),
            buy('b1', '2024-02-10', 10, 1000),
            // the observed 10 may not be the whole holding, so 20 is no proof of a 3-for-1
            corporateTransfer('t1', '2024-05-01', 20, 'in'),
            target,
          ],
          target,
          Currency.Usd,
        );

        expect(result.unknownCostUnits).toBe(10);
        expect(result.coveredUnits).toBe(10);
        expect(result.openingPositionUnknown).toBe(true);
      });
    });

    it('lets a transfer out of another owner account pair with the credit before reading it as a split', () => {
      const target = { ...sell('s1', '2025-06-01', 30, 4000), account_number: NEW_ACCOUNT };

      const result = calculateFifoCostBasis(
        [
          buy('b-old', '2024-01-10', 20, 2000),
          { ...buy('b-new', '2024-02-10', 10, 1500), account_number: NEW_ACCOUNT },
          corporateTransfer('out', '2024-05-01', 20, 'out', {
            transaction_type: 'העברות',
            payment_type: null,
          }),
          corporateTransfer('in', '2024-05-01', 20, 'in', { account_number: NEW_ACCOUNT }),
          target,
        ],
        target,
        Currency.Usd,
      );

      expect(result.lots.map(lot => lot.executionId)).toEqual(['b-old', 'b-new']);
      expect(result.costForeign).toBeCloseTo(3500, 6);
    });

    describe('reverse splits booked as a debit', () => {
      it('concentrates the cost on the units a reverse split leaves', () => {
        const target = sell('s1', '2025-06-01', 300, 95_000);

        const result = calculateFifoCostBasis(
          [
            buy('b1', '2024-01-10', 900, 90_000),
            // 1-for-3: 600 of the 900 units are cancelled
            corporateTransfer('rsplit', '2024-05-01', 600, 'out'),
            target,
          ],
          target,
          Currency.Usd,
        );

        expect(result.coveredUnits).toBe(300);
        expect(result.unknownCostUnits).toBe(0);
        expect(result.missingUnits).toBe(0);
        expect(result.openingPositionUnknown).toBe(false);
        expect(result.costForeign).toBeCloseTo(90_000, 6);
        expect(result.lots).toEqual([
          { executionId: 'b1', tradeDate: '2024-01-10', units: 300, costForeign: 90_000 },
        ]);
      });

      it('takes a debit that leaves no whole fraction of the holding for a transfer out', () => {
        const target = sell('s1', '2025-06-01', 400, 45_000);

        const result = calculateFifoCostBasis(
          [
            buy('b1', '2024-01-10', 900, 90_000),
            corporateTransfer('out', '2024-05-01', 500, 'out'),
            target,
          ],
          target,
          Currency.Usd,
        );

        expect(result.costForeign).toBeCloseTo(40_000, 6);
        expect(result.coveredUnits).toBe(400);
      });

      it('takes a debit of the whole holding (a consolidation into another security) for a transfer out', () => {
        const target = sell('s1', '2025-06-01', 10, 1000);

        const result = calculateFifoCostBasis(
          [
            buy('b1', '2024-01-10', 900, 90_000),
            corporateTransfer('out', '2024-05-01', 900, 'out', { payment_type: 'איחוד מניות' }),
            target,
          ],
          target,
          Currency.Usd,
        );

        // the holding left: nothing is left to draw on
        expect(result.missingUnits).toBe(10);
        expect(result.coveredUnits).toBe(0);
      });
    });
  });
});

describe('calculateFifoHolding', () => {
  const YEAR_END = '2024-12-31' as TimelessDateString;

  const transfer = (
    id: string,
    tradeDate: TimelessDateString,
    units: number,
    direction: 'in' | 'out',
    accountNumber: number,
  ) =>
    execution({
      id,
      trade_date: tradeDate,
      trade_type: direction === 'in' ? 'העברה לזכות הפקדון' : 'העברה לחובת הפקדון',
      nv: String(units),
      net_value_trade_currency: '0',
      net_value_settlement_currency: '0',
      account_number: accountNumber,
    });

  it('keeps the newest lots after FIFO sales, at their cost', () => {
    const result = calculateFifoHolding(
      [
        buy('b1', '2024-01-10', 10, 1000),
        buy('b2', '2024-02-10', 10, 1200),
        sell('s1', '2024-06-01', 15, 1800),
      ],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(5, 6);
    expect(result.coveredUnits).toBeCloseTo(5, 6);
    expect(result.costForeign).toBeCloseTo(600, 6);
    expect(result.unknownCostUnits).toBe(0);
    expect(result.openingPositionUnknown).toBe(false);
    expect(result.lots).toEqual([
      { executionId: 'b2', tradeDate: '2024-02-10', units: 5, costForeign: 600 },
    ]);
  });

  it('counts executions of the date itself and nothing after it', () => {
    const result = calculateFifoHolding(
      [
        buy('b1', '2024-01-10', 10, 1000),
        buy('b2', '2024-12-31', 5, 550),
        sell('s1', '2025-01-02', 15, 1700),
      ],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(15, 6);
    expect(result.costForeign).toBeCloseTo(1550, 6);
  });

  it('holds nothing once everything is sold', () => {
    const result = calculateFifoHolding(
      [buy('b1', '2024-01-10', 10, 1000), sell('s1', '2024-06-01', 10, 1100)],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(0, 6);
    expect(result.lots).toEqual([]);
  });

  it('adds up the holdings of every account, keeping moved lots at their cost', () => {
    const result = calculateFifoHolding(
      [
        buy('b1', '2024-01-10', 10, 1000),
        transfer('t-out', '2024-03-01', 10, 'out', OLD_ACCOUNT),
        transfer('t-in', '2024-03-02', 10, 'in', NEW_ACCOUNT),
        execution({
          id: 'b2',
          trade_date: '2024-04-01',
          nv: '4',
          net_value_trade_currency: '-480',
          net_value_settlement_currency: '-480',
          account_number: OLD_ACCOUNT,
        }),
      ],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(14, 6);
    expect(result.costForeign).toBeCloseTo(1480, 6);
    expect(result.unknownCostUnits).toBe(0);
  });

  it('reports units held with no known cost', () => {
    const result = calculateFifoHolding(
      [transfer('t1', '2024-01-05', 4, 'in', OLD_ACCOUNT), buy('b1', '2024-02-10', 6, 600)],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(10, 6);
    expect(result.unknownCostUnits).toBeCloseTo(4, 6);
    expect(result.coveredUnits).toBeCloseTo(6, 6);
  });

  it('flags a holding whose account history starts mid-position', () => {
    const result = calculateFifoHolding(
      [sell('s1', '2024-01-05', 5, 500), buy('b1', '2024-02-10', 6, 600)],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.openingPositionUnknown).toBe(true);
  });

  it('does not flag an account that started mid-position but holds nothing', () => {
    const result = calculateFifoHolding(
      [sell('s1', '2024-01-05', 5, 500)],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBe(0);
    expect(result.openingPositionUnknown).toBe(false);
  });

  it('skips a cancelled buy together with its cancellation', () => {
    const result = calculateFifoHolding(
      [
        buy('b1', '2024-01-10', 10, 1000),
        buy('b2', '2024-02-10', 5, 600),
        { ...buy('b2-cancel', '2024-02-11', 5, -600), is_cancel_transaction: 'כן' },
      ],
      YEAR_END,
      Currency.Usd,
    );

    expect(result.units).toBeCloseTo(10, 6);
    expect(result.costForeign).toBeCloseTo(1000, 6);
  });
});
