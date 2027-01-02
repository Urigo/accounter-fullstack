import { describe, expect, it } from 'vitest';
import {
  countedSnapshots,
  currentBalances,
  currentEvents,
  currentFacts,
  currentFilings,
  currentNotices,
  standingSnapshot,
} from '../current-rows.helper.js';
import {
  event,
  filing,
  line,
  notice,
  snapshot,
  storedEvents,
  storedFacts,
  storedFilings,
  storedLines,
  storedNotices,
} from './fixtures.js';

describe('which snapshots count', () => {
  it('counts confirmed snapshots only, newest first', () => {
    const older = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-01-31' });
    const newer = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-03-31' });
    const draft = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-04-30', status: 'DRAFT' });
    const replaced = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2025-12-31', status: 'REPLACED' });
    const retired = snapshot({ viewKey: 'A_VIEW_THAT_NO_LONGER_EXISTS' });
    expect(countedSnapshots([older, draft, newer, replaced, retired]).map(item => item.id)).toEqual([
      newer.id,
      older.id,
    ]);
    expect(standingSnapshot([older, draft, newer])?.id).toBe(newer.id);
    expect(standingSnapshot([draft])).toBeNull();
  });

  it('takes the one confirmed later when two are of the same date', () => {
    const first = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', confirmedAt: new Date('2026-04-01T08:00:00Z') });
    const second = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', confirmedAt: new Date('2026-04-01T09:00:00Z') });
    expect(standingSnapshot([first, second])?.id).toBe(second.id);
  });
});

describe('currentBalances', () => {
  it('adds up each standing summary', () => {
    const byYear = snapshot({ viewKey: 'VAT_BALANCE_BY_YEAR', asOfDate: '2026-03-31' });
    const byTopic = snapshot({ viewKey: 'VAT_BALANCE_BY_TOPIC', asOfDate: '2026-02-28' });
    const movements = snapshot({ viewKey: 'VAT_DETAILED_MOVEMENTS' });
    const balances = currentBalances(
      [byTopic, movements, byYear],
      [
        ...storedLines(byYear.id, [line(1200.1, 2025), line(300.2, 2026)]),
        ...storedLines(byTopic.id, [line(1500, null, '01')]),
      ],
    );
    expect(balances.map(balance => [balance.snapshot.id, balance.total])).toEqual([
      [byYear.id, 1500.3],
      [byTopic.id, 1500],
    ]);
  });
});

describe('currentEvents', () => {
  const payment = event({ amount: -1200, valueDate: '2026-02-15', meaning: 'PAYMENT', eventCode: '610' });
  const charge = event({ amount: 1200, valueDate: '2026-02-10', meaning: 'CHARGE', eventCode: '201' });
  const fine = event({ amount: 150, valueDate: '2026-03-05', meaning: 'FINE', eventCode: '260' });

  it('counts a movement once when two exports of a view overlap', () => {
    const january = snapshot({ viewKey: 'VAT_DETAILED_MOVEMENTS', asOfDate: '2026-02-28' });
    const march = snapshot({ viewKey: 'VAT_DETAILED_MOVEMENTS', asOfDate: '2026-03-31' });
    const current = currentEvents(
      [january, march],
      [...storedEvents(january.id, [charge, payment]), ...storedEvents(march.id, [payment, fine])],
    );
    expect(current.map(item => item.amount)).toEqual([150, -1200, 1200]);
    // The copy of the newer export is the one kept.
    expect(current.find(item => item.amount === -1200)?.snapshotId).toBe(march.id);
  });

  it('counts a payment once when two views both list it', () => {
    const movements = snapshot({ viewKey: 'INCOME_TAX_YEAR_MOVEMENTS' });
    const payments = snapshot({ viewKey: 'INCOME_TAX_PAYMENTS' });
    const inMovements = event({ amount: -800, valueDate: '2026-01-15', meaning: 'PAYMENT', taxYear: 2026 });
    const inPayments = event({ amount: -800, valueDate: '2026-01-15', meaning: 'PAYMENT', reference: 'R-77' });
    const onlyInPayments = event({ amount: -950, valueDate: '2026-02-15', meaning: 'PAYMENT' });
    const current = currentEvents(
      [payments, movements],
      [
        ...storedEvents(movements.id, [inMovements]),
        ...storedEvents(payments.id, [inPayments, onlyInPayments]),
      ],
    );
    expect(current.map(item => [item.amount, item.snapshotId])).toEqual([
      [-950, payments.id],
      // Kept from the view that says more about it.
      [-800, movements.id],
    ]);
  });

  it('keeps two payments of one day and amount when a view lists two', () => {
    const payments = snapshot({ viewKey: 'INCOME_TAX_PAYMENTS' });
    const twice = event({ amount: -800, valueDate: '2026-01-15', meaning: 'PAYMENT' });
    expect(currentEvents([payments], storedEvents(payments.id, [twice, twice]))).toHaveLength(2);
  });

  it('leaves out the movements of a draft', () => {
    const draft = snapshot({ viewKey: 'VAT_DETAILED_MOVEMENTS', status: 'DRAFT' });
    expect(currentEvents([draft], storedEvents(draft.id, [fine]))).toEqual([]);
  });
});

describe('currentFilings', () => {
  it('lets the amended version of a report stand', () => {
    const data = snapshot({ viewKey: 'VAT_REPORT_DATA' });
    const original = filing({ figures: { outputTax: 1700 }, amountDue: 1700 });
    const amended = filing({ version: 'AMENDED', figures: { outputTax: 1900 }, amountDue: 1900 });
    const [current] = currentFilings([data], storedFilings(data.id, [original, amended]));
    expect(current).toMatchObject({ version: 'AMENDED', amountDue: 1900, figures: { outputTax: 1900 } });
    expect(current.versions).toHaveLength(2);
  });

  it('puts together what two views say about one report', () => {
    const data = snapshot({ viewKey: 'VAT_REPORT_DATA' });
    const collection = snapshot({ viewKey: 'VAT_REPORT_COLLECTION' });
    const figures = filing({ filed: null, figures: { outputTax: 1700, inputTaxOther: 700 }, amountDue: 1000 });
    const filedLate = filing({ filed: true, filedAt: '2026-02-20', daysLate: 5 });
    const [current, ...rest] = currentFilings(
      [collection, data],
      [...storedFilings(data.id, [figures]), ...storedFilings(collection.id, [filedLate])],
    );
    expect(rest).toEqual([]);
    expect(current).toMatchObject({
      amountDue: 1000,
      figures: { outputTax: 1700, inputTaxOther: 700 },
      filed: true,
      filedAt: '2026-02-20',
      daysLate: 5,
    });
  });

  it('takes a report from the newest export of a view that carries it', () => {
    const older = snapshot({ viewKey: 'VAT_REPORT_DATA', asOfDate: '2026-02-28' });
    const newer = snapshot({ viewKey: 'VAT_REPORT_DATA', asOfDate: '2026-03-31' });
    const [current] = currentFilings(
      [older, newer],
      [
        ...storedFilings(older.id, [filing({ amountDue: 900 })]),
        ...storedFilings(newer.id, [filing({ amountDue: 1000 })]),
      ],
    );
    expect(current.amountDue).toBe(1000);
    expect(current.versions).toHaveLength(1);
  });

  it('lists the newest period first', () => {
    const data = snapshot({ viewKey: 'VAT_REPORT_DATA' });
    const january = filing();
    const february = filing({ periodFrom: '2026-02-01', periodTo: '2026-02-28' });
    expect(
      currentFilings([data], storedFilings(data.id, [january, february])).map(item => item.periodFrom),
    ).toEqual(['2026-02-01', '2026-01-01']);
  });
});

describe('currentNotices and currentFacts', () => {
  it('lists a letter once, newest first', () => {
    const february = snapshot({ viewKey: 'INCOME_TAX_LETTERS', asOfDate: '2026-02-28' });
    const march = snapshot({ viewKey: 'INCOME_TAX_LETTERS', asOfDate: '2026-03-31' });
    const demand = notice({ issuedAt: '2026-02-10' });
    const reminder = notice({ noticeType: 'Reminder', issuedAt: '2026-03-12' });
    expect(
      currentNotices(
        [february, march],
        [...storedNotices(february.id, [demand]), ...storedNotices(march.id, [demand, reminder])],
      ).map(item => item.noticeType),
    ).toEqual(['Reminder', 'Demand for payment']);
  });

  it('shows a detail as the newest snapshot that carries it has it', () => {
    const older = snapshot({ viewKey: 'VAT_DEALER_DETAILS', asOfDate: '2025-06-30' });
    const newer = snapshot({ viewKey: 'VAT_DEALER_DETAILS', asOfDate: '2026-03-31' });
    const facts = currentFacts(
      [older, newer],
      [
        ...storedFacts(older.id, [
          { key: 'mailing_address', value: '1 Example St' },
          { key: 'industry_code', value: '6201' },
        ]),
        ...storedFacts(newer.id, [{ key: 'mailing_address', value: '2 Sample Rd' }]),
      ],
    );
    expect(facts.map(fact => [fact.key, fact.value, fact.asOfDate])).toEqual([
      ['industry_code', '6201', '2025-06-30'],
      ['mailing_address', '2 Sample Rd', '2026-03-31'],
    ]);
  });
});
