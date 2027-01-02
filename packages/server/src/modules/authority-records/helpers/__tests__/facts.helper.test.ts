import { describe, expect, it } from 'vitest';
import { subjectKeys } from '../differences.helper.js';
import { compareFacts, EXPECTED_FACTS, KNOWN_FACTS, normalizeFact, type BooksFacts } from '../facts.helper.js';
import { resolution, resolutionsOf } from './fixtures.js';

const BOOKS: BooksFacts = {
  companyName: 'Example Software Ltd',
  taxId: '510000009',
  deductionsFileNumber: '930000001',
  assessingOffice: null,
  industryCode: '6201',
  occupationDescription: null,
  businessType: null,
  reportingMethod: null,
  accountingMethod: null,
  representativeName: null,
  representativeLicense: null,
  registrationDate: '2015-03-01',
  mailingAddress: '1 Example St, Sampletown',
  booksAddress: null,
  advanceRatePercent: '3',
  reportingFrequency: 'MONTHLY',
};

const fact = (key: string, value: string, asOfDate = '2026-03-31') => ({ key, value, validFrom: null, asOfDate });

const byKey = (comparison: ReturnType<typeof compareFacts>, key: string) =>
  comparison.find(item => item.key === key)!;

describe('normalizeFact', () => {
  it('reads numbers, dates and text the way they are compared', () => {
    expect(normalizeFact('digits', '51-000000-9')).toBe('510000009');
    expect(normalizeFact('digits', '006201')).toBe('6201');
    expect(normalizeFact('number', '3.00%')).toBe('3');
    expect(normalizeFact('date', '01/03/2015')).toBe('2015-03-01');
    expect(normalizeFact('date', '2015-03-01T00:00:00')).toBe('2015-03-01');
    expect(normalizeFact('text', '  Example  Software, Ltd. ')).toBe('example software ltd');
    expect(normalizeFact('text', '  ')).toBeNull();
  });
});

describe('compareFacts', () => {
  it('matches what only differs in how it is written', () => {
    const comparison = compareFacts({
      accountKind: 'VAT',
      facts: [fact('company_name', 'EXAMPLE SOFTWARE LTD.'), fact('tax_id', '51-000000-9')],
      books: BOOKS,
      resolutions: new Map(),
    });
    expect(byKey(comparison, 'company_name').difference.status).toBe('MATCH');
    expect(byKey(comparison, 'tax_id').difference.status).toBe('MATCH');
  });

  it('reports a detail that differs, with both values as shown', () => {
    const comparison = compareFacts({
      accountKind: 'VAT',
      facts: [fact('mailing_address', '9 Old Road, Elsewhere')],
      books: BOOKS,
      resolutions: new Map(),
    });
    expect(byKey(comparison, 'mailing_address')).toMatchObject({
      label: 'Mailing address',
      authorityValue: '9 Old Road, Elsewhere',
      booksValue: '1 Example St, Sampletown',
      hasBooksSide: true,
      difference: { status: 'OPEN', difference: null },
    });
  });

  it('lists the details a file is expected to have, loaded or not', () => {
    const comparison = compareFacts({ accountKind: 'VAT', facts: [], books: BOOKS, resolutions: new Map() });
    expect(comparison.map(item => item.key)).toEqual(EXPECTED_FACTS.VAT);
    expect(comparison.every(item => item.difference.status === 'NOT_COMPARED')).toBe(true);
    expect(byKey(comparison, 'industry_code')).toMatchObject({ authorityValue: null, booksValue: '6201' });
  });

  it('shows a detail the books have nothing for without comparing it', () => {
    const comparison = compareFacts({
      accountKind: 'INCOME_TAX',
      facts: [fact('last_year_open_to_audit', '2021'), fact('something_new', 'a value')],
      books: BOOKS,
      resolutions: new Map(),
    });
    expect(byKey(comparison, 'last_year_open_to_audit')).toMatchObject({
      known: true,
      hasBooksSide: false,
      difference: { status: 'NOT_COMPARED' },
    });
    expect(byKey(comparison, 'something_new')).toMatchObject({ known: false, label: 'something_new' });
  });

  it('keeps a decision until either value changes', () => {
    const key = subjectKeys.fact('mailing_address');
    const resolutions = resolutionsOf(
      resolution({
        subjectKey: key,
        authorityValue: '9 Old Road, Elsewhere',
        booksValue: '1 Example St, Sampletown',
      }),
    );
    const compare = (value: string) =>
      byKey(
        compareFacts({ accountKind: 'VAT', facts: [fact('mailing_address', value)], books: BOOKS, resolutions }),
        'mailing_address',
      ).difference;
    expect(compare('9 Old Road, Elsewhere').status).toBe('EXPLAINED');
    expect(compare('10 Newer Road, Elsewhere')).toMatchObject({ status: 'OPEN', reopened: true });
  });

  it('names every known detail once', () => {
    const keys = KNOWN_FACTS.map(known => known.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const expected of Object.values(EXPECTED_FACTS).flat()) expect(keys).toContain(expected);
  });
});
