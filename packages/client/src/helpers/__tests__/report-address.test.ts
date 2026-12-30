import { describe, expect, it } from 'vitest';
import { readIdsParam, readLegacyReportFilter, reportHref } from '../report-address.js';

describe('reportHref', () => {
  it('leaves out what has no value, and keeps the order', () => {
    expect(
      reportHref('/reports/x', {
        business: 'b-1',
        from: false,
        to: null,
        type: undefined,
        tags: [],
        accounts: ['a', 'b'],
      }),
    ).toBe('/reports/x?business=b-1&accounts=a,b');
    expect(reportHref('/reports/x', { tags: [] })).toBe('/reports/x');
  });

  it('keeps an empty text, which can mean something else than none', () => {
    expect(reportHref('/reports/x', { ownAccounts: '' })).toBe('/reports/x?ownAccounts=');
  });

  it('encodes what an address cannot hold', () => {
    const href = reportHref('/reports/x', { name: 'a&b=c' });
    expect(new URL(href, 'http://localhost').searchParams.get('name')).toBe('a&b=c');
  });
});

describe('readIdsParam', () => {
  it('reads a list back', () => {
    expect(readIdsParam(new URLSearchParams('tags=a,,b'), 'tags')).toEqual(['a', 'b']);
    expect(readIdsParam(new URLSearchParams(''), 'tags')).toEqual([]);
  });
});

describe('readLegacyReportFilter', () => {
  it('reads the filter of an old link, and nothing else', () => {
    expect(readLegacyReportFilter(encodeURIComponent('{"a":1}'))).toEqual({ a: 1 });
    expect(readLegacyReportFilter('%7Bnot json')).toBeNull();
    expect(readLegacyReportFilter('%')).toBeNull();
    expect(readLegacyReportFilter('null')).toBeNull();
    expect(readLegacyReportFilter('3')).toBeNull();
  });
});
