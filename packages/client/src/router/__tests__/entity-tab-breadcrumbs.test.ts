import { describe, expect, it } from 'vitest';
import type { BusinessScreenData } from '../../components/screens/businesses/business.js';
import {
  businessLedgerBreadcrumb,
  businessTabBreadcrumb,
  taxCategoryTabBreadcrumb,
} from '../entity-tab-breadcrumbs.js';

const context = (search: string, data?: unknown) => ({
  data,
  searchParams: new URLSearchParams(search),
});

/** Loader data of a company with the given roles; the roles are selected on the query itself */
const company = (roles: { client?: boolean; admin?: boolean; security?: boolean } = {}) =>
  ({
    financialEntity: {
      __typename: 'LtdFinancialEntity',
      id: 'business-1',
      name: 'Acme',
      clientInfo: roles.client ? { id: 'client-1' } : null,
      adminInfo: roles.admin ? { id: 'admin-1' } : null,
      securityInfo: roles.security ? { id: 'security-1' } : null,
    },
  }) as unknown as BusinessScreenData;

describe('taxCategoryTabBreadcrumb', () => {
  it.each([
    ['?tab=details', 'Details'],
    ['?tab=charges', 'Charges'],
    ['?tab=ledger&year=2025', 'Ledger'],
    ['?tab=balance', 'Balance'],
    ['?tab=businesses', 'Businesses'],
  ])('names the open tab for %s', (search, label) => {
    expect(taxCategoryTabBreadcrumb({}, context(search))).toBe(label);
  });

  it.each(['', '?tab=contact', '?tab='])('names the default tab for %j', search => {
    expect(taxCategoryTabBreadcrumb({}, context(search))).toBe('Details');
  });

  // `useMatches` lists a route whose loader threw with `data` undefined
  it('needs no loader data', () => {
    expect(taxCategoryTabBreadcrumb({}, context('?tab=ledger', undefined))).toBe('Ledger');
  });
});

/** The open tab is the last crumb */
const tabOf = (search: string, data?: unknown) =>
  businessTabBreadcrumb({}, context(search, data)).at(-1)!.title;

describe('businessTabBreadcrumb', () => {
  it.each([
    ['?tab=contact', 'Contact'],
    ['?tab=config', 'Config'],
    ['?tab=transactions', 'Transactions'],
    ['?tab=ledger', 'Ledger'],
    ['?tab=balance&year=2025', 'Balance'],
  ])('names the open tab for %s', (search, label) => {
    expect(tabOf(search, company())).toBe(label);
  });

  it('names the default tab for no or an unknown ?tab=', () => {
    expect(tabOf('', company())).toBe('Contact');
    expect(tabOf('?tab=businesses', company())).toBe('Contact');
  });

  it('names the role tabs of a business that has the role', () => {
    const data = company({ client: true, admin: true, security: true });
    expect(tabOf('?tab=contracts', data)).toBe('Contracts');
    expect(tabOf('?tab=admin-config', data)).toBe('Admin Config');
    expect(tabOf('?tab=security', data)).toBe('Security');
  });

  // The page shows its default tab for a disabled one, and the breadcrumb must not disagree
  it('names the default tab for a role tab the business lacks', () => {
    expect(tabOf('?tab=admin', company({ client: true }))).toBe(
      'Contact',
    );
    expect(tabOf('?tab=contracts', company({ admin: true }))).toBe(
      'Contact',
    );
  });

  it('names a tab every business has without loader data', () => {
    expect(tabOf('?tab=ledger', undefined)).toBe('Ledger');
    expect(tabOf('?tab=admin', undefined)).toBe('Contact');
  });

  it('does not read roles off a tax category whose redirect is under way', () => {
    const data = {
      financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'X' },
    } as unknown as BusinessScreenData;
    expect(tabOf('?tab=balance', data)).toBe('Balance');
    expect(tabOf('?tab=admin', data)).toBe('Contact');
  });

  it('puts the name of the business before the tab, leading to its page', () => {
    expect(businessTabBreadcrumb({}, context('?tab=config', company()))).toEqual([
      { title: 'Acme' },
      { title: 'Config' },
    ]);
  });

  it('shows the tab alone when the loader threw', () => {
    expect(businessTabBreadcrumb({}, context('', undefined))).toEqual([{ title: 'Contact' }]);
  });
});

describe('businessLedgerBreadcrumb', () => {
  it('puts the business, leading to its page, before "Ledger"', () => {
    const data = { businessName: Promise.resolve('Acme') };
    expect(businessLedgerBreadcrumb({ businessId: 'business-1' }, context('', data))).toEqual([
      { title: expect.anything(), path: '/businesses/business-1' },
      { title: 'Ledger' },
    ]);
  });

  it('is "Ledger" alone when the loader threw', () => {
    expect(businessLedgerBreadcrumb({ businessId: 'business-1' }, context(''))).toEqual([
      { title: 'Ledger' },
    ]);
  });
});
