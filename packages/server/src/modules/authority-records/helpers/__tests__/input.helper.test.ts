import { describe, expect, it } from 'vitest';
import { MAX_ROWS_PER_SNAPSHOT, normalizeRows, viewForLoading } from '../input.helper.js';

describe('viewForLoading', () => {
  it('finds the view of the file', () => {
    expect(viewForLoading('VAT', 'VAT_BALANCE_BY_YEAR').key).toBe('VAT_BALANCE_BY_YEAR');
  });

  it('refuses a view that does not exist or belongs to another file', () => {
    expect(() => viewForLoading('VAT', 'VAT_EVERYTHING')).toThrow(
      'There is no view named "VAT_EVERYTHING". The query authorityViews lists the views.',
    );
    expect(() => viewForLoading('VAT', 'INCOME_TAX_ACCOUNT_STATUS')).toThrow(
      'The view INCOME_TAX_ACCOUNT_STATUS belongs to the INCOME_TAX file, not to the VAT file.',
    );
  });
});

describe('normalizeRows', () => {
  it('tidies what was typed', () => {
    const rows = normalizeRows('VAT', {
      asOfDate: '2026-03-31',
      printedBalance: 1500.004,
      balanceLines: [{ taxYear: 2025.0, topicLabel: '  VAT ', balance: 1500.004, fines: null }],
      facts: [
        { key: ' Mailing Address ', value: ' 1 Example St ' },
        { key: 'empty', value: '   ' },
      ],
    });
    expect(rows.printedTotals).toEqual({ balance: 1500, openingBalance: null });
    expect(rows.balanceLines).toEqual([
      {
        taxYear: 2025,
        topicCode: null,
        topicLabel: 'VAT',
        charge: null,
        interestAndLinkage: null,
        fines: null,
        reliefs: null,
        payments: null,
        balance: 1500,
      },
    ]);
    expect(rows.facts).toEqual([{ key: 'mailing_address', value: '1 Example St', validFrom: null }]);
    expect(rows.events).toEqual([]);
  });

  it('has no printed totals when none were given', () => {
    expect(normalizeRows('VAT', { asOfDate: '2026-03-31' }).printedTotals).toBeNull();
  });

  it('works out what a movement is from the authority’s code, unless it is stated', () => {
    const { events } = normalizeRows('VAT', {
      asOfDate: '2026-03-31',
      events: [
        { amount: -1200, eventCode: ' 610 ' },
        { amount: 150, eventCode: '260' },
        { amount: 75, eventCode: '999' },
        { amount: 75, eventCode: '610', meaning: 'interest' },
        { amount: 75, eventCode: '610', meaning: 'not a meaning' },
      ],
    });
    expect(events.map(event => event.meaning)).toEqual(['PAYMENT', 'FINE', 'OTHER', 'INTEREST', 'PAYMENT']);
    expect(events[0].eventCode).toBe('610');
    // Another authority's codes are not the VAT codes.
    expect(
      normalizeRows('INCOME_TAX', { asOfDate: '2026-03-31', events: [{ amount: 1, eventCode: '610' }] })
        .events[0].meaning,
    ).toBe('OTHER');
  });

  it('turns the figures of a report into a record and reads its version', () => {
    const [filing] = normalizeRows('VAT', {
      asOfDate: '2026-03-31',
      filings: [
        {
          form: ' vat_periodic ',
          version: 'amended',
          figures: [
            { name: ' outputTax ', value: 1700.005 },
            { name: '', value: 3 },
            { name: 'inputTaxOther', value: Number.NaN },
          ],
          amountDue: 1000,
        },
        { form: 'VAT_PERIODIC', version: 'whatever' },
      ],
    }).filings;
    expect(filing).toMatchObject({
      form: 'VAT_PERIODIC',
      version: 'AMENDED',
      figures: { outputTax: 1700.01 },
      amountDue: 1000,
      filed: null,
    });
  });

  it('refuses more rows than a snapshot holds', () => {
    const events = Array.from({ length: MAX_ROWS_PER_SNAPSHOT + 1 }, () => ({ amount: 1 }));
    expect(() => normalizeRows('VAT', { asOfDate: '2026-03-31', events })).toThrow(
      `A snapshot holds up to ${MAX_ROWS_PER_SNAPSHOT} rows and this one has ${MAX_ROWS_PER_SNAPSHOT + 1}. Load it as several snapshots, one per year.`,
    );
  });
});
