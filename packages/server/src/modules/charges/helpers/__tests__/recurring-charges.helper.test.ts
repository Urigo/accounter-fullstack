import { describe, expect, it } from 'vitest';
import { addMonthsToTimelessDate } from '../../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  detectRecurringSchedule,
  RECURRING_HISTORY_MONTHS,
  type RecurringChargeInput,
} from '../recurring-charges.helper.js';

// Made-up vendors and amounts only.

let nextId = 0;

function charge(
  date: TimelessDateString,
  overrides: Partial<RecurringChargeInput> = {},
): RecurringChargeInput {
  return {
    id: `charge-${++nextId}`,
    date,
    amount: 100,
    currency: 'ILS',
    missingDocument: false,
    ...overrides,
  };
}

/** `count` charges, `everyMonths` apart, the first on `first` */
function series(
  first: TimelessDateString,
  count: number,
  everyMonths = 1,
  overrides: Partial<RecurringChargeInput> = {},
): RecurringChargeInput[] {
  return Array.from({ length: count }, (_, index) =>
    charge(addMonthsToTimelessDate(first, index * everyMonths), overrides),
  );
}

function missingOf(charges: RecurringChargeInput[], asOf: TimelessDateString) {
  return detectRecurringSchedule(charges, asOf)?.missing.map(
    ({ kind, expectedDate, lastCharge }) => ({ kind, expectedDate, lastCharge: lastCharge.id }),
  );
}

describe('detectRecurringSchedule', () => {
  describe('deciding that a counterparty is recurring', () => {
    it('finds a monthly counterparty with nothing missing', () => {
      // paid on the 5th from January to June
      const charges = series('2026-01-05', 6);

      expect(detectRecurringSchedule(charges, '2026-06-20')).toEqual({
        cadence: 'MONTHLY',
        usualAmount: 100,
        currency: 'ILS',
        missing: [],
      });
    });

    it('does not depend on the order of the charges', () => {
      const charges = series('2026-01-05', 6);

      expect(detectRecurringSchedule(charges.toReversed(), '2026-07-20')).toEqual(
        detectRecurringSchedule(charges, '2026-07-20'),
      );
    });

    it('needs at least four of the last six months on schedule', () => {
      expect(detectRecurringSchedule(series('2026-04-05', 3), '2026-06-20')).toBeNull();
      expect(detectRecurringSchedule(series('2026-03-05', 4), '2026-06-20')?.cadence).toBe(
        'MONTHLY',
      );
    });

    it('is not recurring with one charge, or with none', () => {
      expect(detectRecurringSchedule([], '2026-06-20')).toBeNull();
      expect(detectRecurringSchedule([charge('2026-06-05')], '2026-06-20')).toBeNull();
    });

    it('takes a charge within five days of the usual day as on schedule', () => {
      const charges = [
        charge('2026-01-05'),
        charge('2026-02-08'),
        charge('2026-03-02'),
        charge('2026-04-10'),
        charge('2026-05-05'),
        charge('2026-06-01'),
      ];

      expect(detectRecurringSchedule(charges, '2026-06-20')?.cadence).toBe('MONTHLY');
    });

    it('is not recurring when the day of the month keeps moving', () => {
      const charges = [
        charge('2026-01-03'),
        charge('2026-02-19'),
        charge('2026-03-11'),
        charge('2026-04-27'),
        charge('2026-05-06'),
        charge('2026-06-21'),
      ];

      expect(detectRecurringSchedule(charges, '2026-06-25')).toBeNull();
    });

    it('follows a day at the end of the month into shorter months', () => {
      // the 31st: 28 February, 30 April, 30 June
      const charges = series('2026-01-31', 6);
      expect(charges.map(({ date }) => date)).toContain('2026-02-28');

      expect(missingOf(charges, '2026-08-10')).toEqual([
        { kind: 'NO_CHARGE', expectedDate: '2026-07-31', lastCharge: charges[5].id },
      ]);
    });

    it('takes charges on either side of a month end as one schedule', () => {
      const charges = [
        charge('2026-01-31'),
        charge('2026-03-01'),
        charge('2026-03-30'),
        charge('2026-05-02'),
        charge('2026-05-31'),
        charge('2026-07-01'),
      ];

      expect(detectRecurringSchedule(charges, '2026-07-04')).toMatchObject({
        cadence: 'MONTHLY',
        missing: [],
      });
    });

    it('is not recurring for a shop that is paid several times every month', () => {
      const days = ['02', '09', '13', '20', '26'];
      const charges = ['01', '02', '03', '04', '05', '06'].flatMap(month =>
        days.map(day => charge(`2026-${month}-${day}` as TimelessDateString)),
      );

      expect(detectRecurringSchedule(charges, '2026-08-25')).toBeNull();
    });

    it('stays recurring with an occasional extra charge off schedule', () => {
      const charges = [...series('2026-01-05', 6), charge('2026-03-19'), charge('2026-05-23')];

      expect(detectRecurringSchedule(charges, '2026-06-20')?.cadence).toBe('MONTHLY');
    });

    it.each([
      ['BIMONTHLY', 2, 4],
      ['QUARTERLY', 3, 3],
      ['YEARLY', 12, 2],
    ] as const)('finds a %s counterparty', (cadence, everyMonths, count) => {
      const charges = series('2022-01-10', count, everyMonths);

      expect(detectRecurringSchedule(charges, charges.at(-1)!.date)?.cadence).toBe(cadence);
    });

    it('calls a monthly counterparty monthly, though every longer cadence fits it too', () => {
      expect(detectRecurringSchedule(series('2023-01-05', 40), '2026-04-20')?.cadence).toBe(
        'MONTHLY',
      );
    });

    it('is not yearly for two purchases a year apart among others', () => {
      const charges = [
        charge('2024-03-10'),
        charge('2024-07-22'),
        charge('2024-11-02'),
        charge('2025-03-12'),
        charge('2025-08-30'),
      ];

      expect(detectRecurringSchedule(charges, '2025-09-15')).toBeNull();
    });
  });

  describe('a period with no charge', () => {
    const charges = series('2026-01-05', 6);
    const june = charges[5].id;

    it('is not reported while the expected date is within its tolerance', () => {
      // July's charge is expected on the 5th and waited for until the 10th
      expect(missingOf(charges, '2026-07-05')).toEqual([]);
      expect(missingOf(charges, '2026-07-10')).toEqual([]);
    });

    it('is reported once the tolerance has passed, with the last charge before it', () => {
      expect(missingOf(charges, '2026-07-11')).toEqual([
        { kind: 'NO_CHARGE', expectedDate: '2026-07-05', lastCharge: june },
      ]);
    });

    it('is reported for each period that passed', () => {
      expect(missingOf(charges, '2026-08-20')).toEqual([
        { kind: 'NO_CHARGE', expectedDate: '2026-07-05', lastCharge: june },
        { kind: 'NO_CHARGE', expectedDate: '2026-08-05', lastCharge: june },
      ]);
    });

    it('drops a counterparty that stopped: three months in a row with no charge', () => {
      expect(detectRecurringSchedule(charges, '2026-09-10')).not.toBeNull();
      expect(detectRecurringSchedule(charges, '2026-09-11')).toBeNull();
      expect(detectRecurringSchedule(charges, '2028-01-01')).toBeNull();
    });

    it('does not find a stopped monthly counterparty again at a longer cadence', () => {
      expect(detectRecurringSchedule(series('2023-01-05', 30), '2026-01-20')).toBeNull();
    });

    it('goes away when the charge arrives late', () => {
      const withLateJuly = [...charges, charge('2026-07-19')];

      expect(missingOf(withLateJuly, '2026-07-20')).toEqual([]);
    });

    it('is reported inside the history too, when later charges exist', () => {
      // no April charge
      const skipped = charges.filter(({ date }) => date !== '2026-04-05');

      expect(missingOf(skipped, '2026-06-20')).toEqual([
        { kind: 'NO_CHARGE', expectedDate: '2026-04-05', lastCharge: charges[2].id },
      ]);
    });

    it('is not reported before the first charge of the counterparty', () => {
      // four charges: the two months of the history before them are not gaps
      expect(missingOf(series('2026-03-05', 4), '2026-06-20')).toEqual([]);
    });

    it('is covered by an invoice that waits for its payment', () => {
      const invoice = charge('2026-07-01', { unpaid: true });

      expect(missingOf([...charges, invoice], '2026-07-20')).toEqual([]);
    });

    it('is reported for a yearly counterparty once its fifteen days have passed', () => {
      const yearly = series('2024-03-10', 2, 12);

      expect(missingOf(yearly, '2026-03-25')).toEqual([]);
      expect(missingOf(yearly, '2026-03-26')).toEqual([
        { kind: 'NO_CHARGE', expectedDate: '2026-03-10', lastCharge: yearly[1].id },
      ]);
      // the second year in a row with no charge: stopped
      expect(detectRecurringSchedule(yearly, '2027-03-26')).toBeNull();
    });

    it('is not reported when the data does not reach the expected date', () => {
      // the account was last imported on 30 June, whatever today is
      expect(missingOf(charges, '2026-06-30')).toEqual([]);
    });
  });

  describe('a period whose charge has no document', () => {
    it('is reported once the tolerance has passed, with that charge', () => {
      const charges = [...series('2026-01-05', 5), charge('2026-06-05', { missingDocument: true })];

      expect(missingOf(charges, '2026-06-10')).toEqual([]);
      expect(missingOf(charges, '2026-06-11')).toEqual([
        { kind: 'NO_DOCUMENT', expectedDate: '2026-06-05', lastCharge: charges[5].id },
      ]);
    });

    it('is reported for every such period of the history, oldest first', () => {
      const charges = series('2026-01-05', 6);
      charges[1].missingDocument = true;
      charges[4].missingDocument = true;

      expect(missingOf(charges, '2026-06-20')).toEqual([
        { kind: 'NO_DOCUMENT', expectedDate: '2026-02-05', lastCharge: charges[1].id },
        { kind: 'NO_DOCUMENT', expectedDate: '2026-05-05', lastCharge: charges[4].id },
      ]);
    });

    it('is not reported for periods before the history', () => {
      const charges = series('2025-01-05', 18);
      charges[0].missingDocument = true;

      expect(missingOf(charges, '2026-06-20')).toEqual([]);
    });

    it('is not reported when another charge of the period has a document', () => {
      const charges = [
        ...series('2026-01-05', 5),
        charge('2026-06-05', { missingDocument: true }),
        // the invoice arrived and is not matched to the payment yet
        charge('2026-06-01', { unpaid: true }),
      ];

      expect(missingOf(charges, '2026-06-20')).toEqual([]);
    });

    it('names the charge nearest to the expected date when several have none', () => {
      const charges = [
        ...series('2026-01-05', 5),
        charge('2026-06-14', { missingDocument: true }),
        charge('2026-06-06', { missingDocument: true }),
      ];

      expect(missingOf(charges, '2026-06-20')).toEqual([
        { kind: 'NO_DOCUMENT', expectedDate: '2026-06-05', lastCharge: charges[6].id },
      ]);
    });

    it('comes together with a later period that has no charge', () => {
      const charges = [...series('2026-01-05', 5), charge('2026-06-05', { missingDocument: true })];

      expect(missingOf(charges, '2026-07-20')).toEqual([
        { kind: 'NO_DOCUMENT', expectedDate: '2026-06-05', lastCharge: charges[5].id },
        { kind: 'NO_CHARGE', expectedDate: '2026-07-05', lastCharge: charges[5].id },
      ]);
    });
  });

  describe('invoices that wait for their payment', () => {
    it('do not make a counterparty recurring by themselves', () => {
      const invoices = series('2026-01-05', 6, 1, { unpaid: true });

      expect(detectRecurringSchedule(invoices, '2026-06-20')).toBeNull();
    });

    it('do not count against the one payment a period test', () => {
      // paid on the 15th, invoiced on the 1st, never matched
      const charges = [
        ...series('2026-01-15', 6, 1, { missingDocument: true }),
        ...series('2026-01-01', 6, 1, { unpaid: true }),
      ];

      expect(detectRecurringSchedule(charges, '2026-06-25')).toMatchObject({
        cadence: 'MONTHLY',
        missing: [],
      });
    });
  });

  describe('the usual amount', () => {
    it('is the median of the payments on schedule', () => {
      const charges = series('2026-01-05', 6);
      [90, 100, 100, 110, 400, 120].forEach((amount, index) => {
        charges[index].amount = amount;
      });

      expect(detectRecurringSchedule(charges, '2026-06-20')).toMatchObject({
        usualAmount: 105,
        currency: 'ILS',
      });
    });

    it('leaves out a charge off schedule', () => {
      const charges = [...series('2026-01-05', 6), charge('2026-03-19', { amount: 9000 })];

      expect(detectRecurringSchedule(charges, '2026-06-20')?.usualAmount).toBe(100);
    });

    it('is in the currency of the latest payment, from the payments in that currency', () => {
      const charges = [
        ...series('2026-01-05', 3, 1, { amount: 370, currency: 'ILS' }),
        ...series('2026-04-05', 3, 1, { amount: 99.5, currency: 'USD' }),
      ];

      expect(detectRecurringSchedule(charges, '2026-06-20')).toMatchObject({
        usualAmount: 99.5,
        currency: 'USD',
      });
    });
  });

  it('reads no further back than RECURRING_HISTORY_MONTHS', () => {
    // The oldest charge the rule can need: the one before a gap at the start of the history of a
    // yearly counterparty that is one miss short of stopped.
    const asOf: TimelessDateString = '2026-05-16';
    const charges = [charge('2021-05-01'), charge('2023-05-01'), charge('2024-05-01')];

    expect(missingOf(charges, asOf)).toEqual([
      { kind: 'NO_CHARGE', expectedDate: '2022-05-01', lastCharge: charges[0].id },
      { kind: 'NO_CHARGE', expectedDate: '2025-05-01', lastCharge: charges[2].id },
    ]);
    expect(detectRecurringSchedule(charges, '2026-05-17')).toBeNull();
    expect(charges[0].date >= addMonthsToTimelessDate(asOf, -RECURRING_HISTORY_MONTHS)).toBe(true);
    expect(RECURRING_HISTORY_MONTHS).toBe(61);
  });
});
