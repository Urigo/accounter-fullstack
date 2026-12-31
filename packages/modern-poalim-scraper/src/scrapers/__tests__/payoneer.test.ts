import { describe, expect, it, vi } from 'vitest';
import {
  describeActivity,
  listActivity,
  toPayoneerDay,
  type PayoneerDateRange,
} from '../payoneer/activity.js';
import type { PayoneerResult } from '../payoneer/api.js';
import { payoneerApiBase } from '../payoneer/login.js';
import {
  payoneerActivityListSchema,
  payoneerItemDetailsSchema,
  type PayoneerActivityList,
  type PayoneerActivityListItem,
} from '../payoneer/schemas.js';

function item(id: string, date: string, typeId = 10): PayoneerActivityListItem {
  return {
    ActivityId: id,
    TypeId: typeId,
    Date: `${date}T06:00:00.000`,
    ActivityItemStatus: 2,
    Description: {
      Value: null,
      ResKey: `ActivityDescription_${typeId}.Text`,
      ResParams: { ActivityItemDescription: `PAYER ${id}` },
    },
  };
}

/** A fake list endpoint over `items`, returning at most `pageSize` per call, as Payoneer does. */
function fakeList(items: PayoneerActivityListItem[]) {
  return vi.fn(
    async (
      range: PayoneerDateRange,
      pageSize: number,
    ): Promise<PayoneerResult<PayoneerActivityList>> => {
      const inRange = items.filter(
        i => i.Date.slice(0, 10) >= range.fromDate && i.Date.slice(0, 10) <= range.toDate,
      );
      return {
        data: {
          TotalMainTransactionsCount: inRange.length,
          Transactions: inRange.slice(0, pageSize),
        },
        isValid: true,
        errors: null,
      };
    },
  );
}

describe('listActivity', () => {
  it('returns one page when it holds the whole range', async () => {
    const fetchPage = fakeList([item('1', '2026-01-10'), item('2', '2026-02-10')]);
    const result = await listActivity(fetchPage, { fromDate: '2026-01-01', toDate: '2026-03-01' });
    expect(result.data.map(i => i.ActivityId)).toEqual(['1', '2']);
    expect(result.isValid).toBe(true);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('splits the range by date when a page is cut short, and keeps every item once', async () => {
    const items = ['01', '05', '09', '13', '17', '21', '25', '29'].map(day =>
      item(day, `2026-01-${day}`),
    );
    const fetchPage = fakeList(items);
    const result = await listActivity(
      fetchPage,
      { fromDate: '2026-01-01', toDate: '2026-01-31' },
      3,
    );
    expect(result.data.map(i => i.ActivityId).sort()).toEqual(items.map(i => i.ActivityId));
    expect(fetchPage.mock.calls.length).toBeGreaterThan(1);
  });

  it('fails when a single day holds more than one page', async () => {
    const fetchPage = fakeList([item('a', '2026-01-05'), item('b', '2026-01-05')]);
    await expect(
      listActivity(fetchPage, { fromDate: '2026-01-05', toDate: '2026-01-05' }, 1),
    ).rejects.toThrow(/2 items on 2026-01-05/);
  });

  it('reports an invalid page with its issues', async () => {
    const result = await listActivity(
      async () => ({
        data: { TotalMainTransactionsCount: 0, Transactions: [] },
        isValid: false,
        errors: [{ code: 'custom', message: 'bad', path: ['Transactions'], input: null }],
      }),
      { fromDate: '2026-01-01', toDate: '2026-01-31' },
    );
    expect(result.isValid).toBe(false);
    expect(result.errors).toHaveLength(1);
  });
});

describe('describeActivity', () => {
  const resources = {
    'ActivityDescription_10.Text': 'Payment from {{ActivityItemDescription}}',
    'ActivityDescription_1.Text': 'Withdrawal to {{BankName}}',
  };

  it('fills the type template with the item values, collapsing whitespace', () => {
    expect(
      describeActivity(
        {
          TypeId: 10,
          Description: {
            Value: null,
            ResKey: 'ActivityDescription_10.Text',
            ResParams: { ActivityItemDescription: 'ACME CORP - XX-000001  (TEST CO)' },
          },
        },
        resources,
      ),
    ).toBe('Payment from ACME CORP - XX-000001 (TEST CO)');
    expect(
      describeActivity(
        {
          TypeId: 1,
          Description: {
            Value: null,
            ResKey: 'ActivityDescription_1.Text',
            ResParams: { BankName: 'Test Bank (0001)' },
          },
        },
        resources,
      ),
    ).toBe('Withdrawal to Test Bank (0001)');
  });

  it('falls back to the values when the app has no template for the type', () => {
    expect(
      describeActivity(
        {
          TypeId: 99,
          Description: { Value: null, ResKey: 'Unknown.Text', ResParams: { A: 'one', B: 'two' } },
        },
        resources,
      ),
    ).toBe('one two');
    expect(
      describeActivity(
        { TypeId: 99, Description: { Value: null, ResKey: null, ResParams: null } },
        resources,
      ),
    ).toBe('Payoneer activity (type 99)');
  });
});

describe('toPayoneerDay', () => {
  it('takes the calendar day in Israel', () => {
    // 22:30 UTC on 14 Jan is already 15 Jan in Israel
    expect(toPayoneerDay(new Date('2026-01-14T22:30:00Z'))).toBe('2026-01-15');
    expect(toPayoneerDay(new Date('2026-01-14T12:00:00Z'))).toBe('2026-01-14');
  });
});

describe('schemas', () => {
  it('accept the list and details shapes, keeping fields they do not name', () => {
    const list = payoneerActivityListSchema.parse({
      TotalMainTransactionsCount: 1,
      Transactions: [{ ...item('1', '2026-01-10'), Icon: 'icon-locale' }],
      Filters: null,
    });
    expect(list.Transactions?.[0]).toHaveProperty('Icon', 'icon-locale');

    const details = payoneerItemDetailsSchema.safeParse({
      activityMainData: {
        EntityId: '10000001',
        ActivityItemId: '2000000001',
        ActivityTypeId: 10,
        ActivityItemStatus: 2,
        ActivityDate: '2026-01-15T06:04:27.577',
        Currency: 'USD',
        Amount: 990,
        Fee: -10,
        Balance: 1500,
        IsFinal: true,
      },
      activityDetails: { InitiatorName: 'ACME CORP', SourceAmount: 1000 },
    });
    expect(details.success).toBe(true);
  });

  it('reject details missing a field the import reads', () => {
    const details = payoneerItemDetailsSchema.safeParse({
      activityMainData: { EntityId: '10000001', ActivityItemId: '2000000001' },
      activityDetails: null,
    });
    expect(details.success).toBe(false);
  });
});

describe('payoneerApiBase', () => {
  it('reads the gateway base off both hosts the app runs on', () => {
    expect(
      payoneerApiBase('https://account.payoneer.com/api-v1/gw-activity/api/activity/getMainTransactions?x=1'),
    ).toBe('https://account.payoneer.com/api-v1');
    expect(payoneerApiBase('https://myaccount.payoneer.com/gw-balance/API/Balances/v3')).toBe(
      'https://myaccount.payoneer.com',
    );
  });

  it('ignores anything that is not an API gateway call', () => {
    expect(payoneerApiBase('https://login.payoneer.com/api/v2/internal/authorize')).toBeNull();
    expect(payoneerApiBase('https://myaccount.payoneer.com/ma/')).toBeNull();
    expect(payoneerApiBase('https://evil.example.com/gw-activity/api')).toBeNull();
    expect(payoneerApiBase('https://payoneer.com.example.com/gw-activity/api')).toBeNull();
  });
});
