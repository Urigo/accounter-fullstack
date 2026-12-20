import { describe, expect, it } from 'vitest';
import type { BusinessScreenData } from '../../components/screens/businesses/business.js';
import { businessTabBreadcrumb, taxCategoryTabBreadcrumb } from '../entity-tab-breadcrumbs.js';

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

describe('businessTabBreadcrumb', () => {
  it.each([
    ['?tab=contact', 'Contact'],
    ['?tab=config', 'Config'],
    ['?tab=transactions', 'Transactions'],
    ['?tab=ledger', 'Ledger'],
    ['?tab=balance&year=2025', 'Balance'],
  ])('names the open tab for %s', (search, label) => {
    expect(businessTabBreadcrumb({}, context(search, company()))).toBe(label);
  });

  it('names the default tab for no or an unknown ?tab=', () => {
    expect(businessTabBreadcrumb({}, context('', company()))).toBe('Contact');
    expect(businessTabBreadcrumb({}, context('?tab=businesses', company()))).toBe('Contact');
  });

  it('names the role tabs of a business that has the role', () => {
    const data = company({ client: true, admin: true, security: true });
    expect(businessTabBreadcrumb({}, context('?tab=contracts', data))).toBe('Contracts');
    expect(businessTabBreadcrumb({}, context('?tab=admin-config', data))).toBe('Admin Config');
    expect(businessTabBreadcrumb({}, context('?tab=security', data))).toBe('Security');
  });

  // The page shows its default tab for a disabled one, and the breadcrumb must not disagree
  it('names the default tab for a role tab the business lacks', () => {
    expect(businessTabBreadcrumb({}, context('?tab=admin', company({ client: true })))).toBe(
      'Contact',
    );
    expect(businessTabBreadcrumb({}, context('?tab=contracts', company({ admin: true })))).toBe(
      'Contact',
    );
  });

  it('names a tab every business has without loader data', () => {
    expect(businessTabBreadcrumb({}, context('?tab=ledger', undefined))).toBe('Ledger');
    expect(businessTabBreadcrumb({}, context('?tab=admin', undefined))).toBe('Contact');
  });

  it('does not read roles off a tax category whose redirect is under way', () => {
    const data = {
      financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'X' },
    } as unknown as BusinessScreenData;
    expect(businessTabBreadcrumb({}, context('?tab=balance', data))).toBe('Balance');
    expect(businessTabBreadcrumb({}, context('?tab=admin', data))).toBe('Contact');
  });
});
