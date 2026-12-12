import { describe, expect, it } from 'vitest';
import type { MissingAccount } from '../../shared/ws-protocol.js';
import {
  buildAccountsTabUrl,
  buildChargeUrl,
  buildCreateAccountUrl,
} from '../lib/accounter-link.js';

const bankAccount: MissingAccount = {
  type: 'BANK_ACCOUNT',
  number: '12345',
  bankNumber: 10,
  branchNumber: 800,
  currencies: ['ILS', 'USD'],
  suggestedName: 'Leumi 12345',
  reason: 'NOT_SET_UP',
};

describe('buildCreateAccountUrl', () => {
  it("links to the business's accounts tab with the new account form filled in", () => {
    const url = new URL(buildCreateAccountUrl('http://localhost:3001', 'biz-1', bankAccount)!);
    expect(url.origin + url.pathname).toBe('http://localhost:3001/businesses/biz-1');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      tab: 'accounts',
      newAccount: '1',
      type: 'BANK_ACCOUNT',
      number: '12345',
      name: 'Leumi 12345',
      bankNumber: '10',
      branchNumber: '800',
      currencies: 'ILS,USD',
    });
  });

  it('leaves out what the scraper does not know', () => {
    const url = new URL(
      buildCreateAccountUrl('https://accounter.example', 'biz-1', {
        type: 'CREDIT_CARD',
        number: '1234',
        bankNumber: null,
        branchNumber: null,
        currencies: [],
        suggestedName: 'Card 1234',
        reason: 'NOT_SET_UP',
      })!,
    );
    expect([...url.searchParams.keys()]).toEqual(['tab', 'newAccount', 'type', 'number', 'name']);
  });

  it('keeps a sub-path the web app is served under', () => {
    expect(buildCreateAccountUrl('https://example.com/accounter/', 'biz-1', bankAccount)).toMatch(
      /^https:\/\/example\.com\/accounter\/businesses\/biz-1\?/,
    );
    expect(buildCreateAccountUrl('https://example.com/accounter', 'biz-1', bankAccount)).toMatch(
      /^https:\/\/example\.com\/accounter\/businesses\/biz-1\?/,
    );
  });

  it('is null for an address that is not http(s)', () => {
    expect(buildCreateAccountUrl('javascript:alert(1)', 'biz-1', bankAccount)).toBeNull();
    expect(buildCreateAccountUrl('not a url', 'biz-1', bankAccount)).toBeNull();
  });
});

describe('buildAccountsTabUrl', () => {
  it("links to the business's accounts tab, keeping a sub-path", () => {
    expect(buildAccountsTabUrl('https://example.com/accounter', 'biz 1')).toBe(
      'https://example.com/accounter/businesses/biz%201?tab=accounts',
    );
    expect(buildAccountsTabUrl('ftp://example.com', 'biz-1')).toBeNull();
  });

  it('keeps the sub-path of an address that has a query or a fragment, and drops those', () => {
    expect(buildAccountsTabUrl('https://example.com/accounter?x=1', 'biz-1')).toBe(
      'https://example.com/accounter/businesses/biz-1?tab=accounts',
    );
    expect(buildAccountsTabUrl('https://example.com/accounter/#/', 'biz-1')).toBe(
      'https://example.com/accounter/businesses/biz-1?tab=accounts',
    );
  });
});

describe('buildChargeUrl', () => {
  it("links to the charge's page, keeping a sub-path and dropping a query", () => {
    expect(buildChargeUrl('https://www.accounter.tax', 'c-1')).toBe(
      'https://www.accounter.tax/charges/c-1',
    );
    expect(buildChargeUrl('https://example.com/accounter?x=1', 'c-1')).toBe(
      'https://example.com/accounter/charges/c-1',
    );
  });

  it('gives no link for an address that is not http(s)', () => {
    expect(buildChargeUrl('not a url', 'c-1')).toBeNull();
    expect(buildChargeUrl('ftp://example.com', 'c-1')).toBeNull();
  });
});
