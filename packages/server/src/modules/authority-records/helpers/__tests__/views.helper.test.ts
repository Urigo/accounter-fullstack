import { describe, expect, it } from 'vitest';
import { checkSnapshot } from '../checks.helper.js';
import { existsAtAuthorityOnly, expectsBankMovement, meaningOfEventCode } from '../event-codes.helper.js';
import {
  AUTHORITY_ACCOUNT_KINDS,
  AUTHORITY_FILING_FORMS,
  AUTHORITY_VIEW_KEYS,
  AUTHORITY_VIEWS,
  FORMS_OF_VIEW,
  getAuthorityView,
  isAuthorityViewKey,
  viewsOfAccount,
} from '../views.helper.js';
import { rows } from './fixtures.js';

describe('the catalogue of views', () => {
  it('describes every view once, in the order of its keys', () => {
    expect(AUTHORITY_VIEWS.map(view => view.key)).toEqual([...AUTHORITY_VIEW_KEYS]);
  });

  it('gives every view a title, a place to find it and somewhere for its rows', () => {
    for (const view of AUTHORITY_VIEWS) {
      expect(view.title.trim(), view.key).not.toBe('');
      expect(view.location.trim(), view.key).not.toBe('');
      expect(view.exportFormat.trim(), view.key).not.toBe('');
      expect(view.targets.length, view.key).toBeGreaterThan(0);
    }
  });

  it('has a check for every view', () => {
    for (const view of AUTHORITY_VIEWS) {
      expect(() => checkSnapshot(view.key, rows()), view.key).not.toThrow();
    }
  });

  it('names the forms of every view that holds reports, and only of those', () => {
    for (const view of AUTHORITY_VIEWS) {
      const forms = FORMS_OF_VIEW[view.key];
      if (view.targets.includes('FILINGS')) {
        expect(forms?.length, view.key).toBeGreaterThan(0);
        for (const form of forms ?? []) expect(AUTHORITY_FILING_FORMS).toContain(form);
      } else {
        expect(forms, view.key).toBeUndefined();
      }
    }
  });

  it('has views for every kind of file', () => {
    for (const kind of AUTHORITY_ACCOUNT_KINDS) {
      expect(viewsOfAccount(kind).length, kind).toBeGreaterThan(0);
    }
  });

  it('marks what nobody has seen a real export of', () => {
    const unconfirmed = AUTHORITY_VIEWS.filter(view => !view.shapeConfirmed).map(view => view.key);
    // The first real export of each has to confirm its fields. Remove a key from this list in the
    // PR that loads one.
    expect(unconfirmed).toMatchSnapshot();
  });

  it('knows its own keys', () => {
    expect(isAuthorityViewKey('VAT_BALANCE_BY_YEAR')).toBe(true);
    expect(isAuthorityViewKey('toString')).toBe(false);
    expect(() => getAuthorityView('NOPE')).toThrow('Unknown authority view "NOPE"');
  });
});

describe('what a movement is', () => {
  it('reads the VAT codes and no others', () => {
    expect(meaningOfEventCode('VAT', '610')).toBe('PAYMENT');
    expect(meaningOfEventCode('VAT', ' 260 ')).toBe('FINE');
    expect(meaningOfEventCode('VAT', '000')).toBeNull();
    expect(meaningOfEventCode('INCOME_TAX', '610')).toBeNull();
    expect(meaningOfEventCode('VAT', null)).toBeNull();
  });

  it('expects the bank to show payments and refunds only', () => {
    expect(['PAYMENT', 'REFUND', 'OFFSET', 'CHARGE'].map(meaning => expectsBankMovement(meaning as never))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(existsAtAuthorityOnly('FINE')).toBe(true);
    expect(existsAtAuthorityOnly('INTEREST')).toBe(true);
    expect(existsAtAuthorityOnly('CHARGE')).toBe(false);
  });
});
