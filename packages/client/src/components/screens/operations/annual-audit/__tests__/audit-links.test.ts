import { matchRoutes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/router/config.js';
import { ROUTES } from '@/router/routes.js';
import {
  AUDIT_LINK_HREFS,
  AVAILABLE_AUDIT_LINKS,
  auditLinkAction,
  type AuditLinkKey,
} from '../audit-links.js';

const YEAR = 2025;
const keys = Object.keys(AUDIT_LINK_HREFS) as AuditLinkKey[];
const linked = keys.filter(key => AUDIT_LINK_HREFS[key] !== null);

/** A path is registered when something other than the `*` catch-all matches it */
function isRegistered(href: string): boolean {
  const matches = matchRoutes(routes, href.split(/[?#]/)[0]);
  return !!matches && matches.at(-1)?.route.path !== '*';
}

describe('annual-audit links', () => {
  it.each(linked)('%s carries the year and is available exactly when its route is registered', key => {
    const href = AUDIT_LINK_HREFS[key]!(YEAR);
    expect(href).toContain(`year=${YEAR}`);
    expect(AVAILABLE_AUDIT_LINKS[key]).toBe(isRegistered(href));
  });

  it('never marks a link without a target as available', () => {
    for (const key of keys.filter(key => !linked.includes(key))) {
      expect(AVAILABLE_AUDIT_LINKS[key]).toBe(false);
      expect(auditLinkAction(key, 'x', YEAR)).toEqual({ label: 'x', unavailable: true });
    }
  });

  it('builds Form 901א from ROUTES and links it to its registered screen', () => {
    expect(ROUTES.REPORTS.FORM_901A(YEAR)).toBe('/reports/901a?year=2025');
    expect(ROUTES.REPORTS.FORM_901A()).toBe('/reports/901a');
    expect(auditLinkAction('FORM_901A', 'Generate 901א', YEAR)).toMatchObject({
      href: '/reports/901a?year=2025',
      unavailable: false,
    });
  });

  it('builds Form 973 from ROUTES and links it to its registered screen', () => {
    expect(ROUTES.REPORTS.FORM_973(YEAR)).toBe('/reports/973?year=2025');
    expect(ROUTES.REPORTS.FORM_973()).toBe('/reports/973');
    expect(auditLinkAction('FORM_973', 'Generate 973', YEAR)).toMatchObject({
      href: '/reports/973?year=2025',
      unavailable: false,
    });
  });

  it('builds the financial statements from ROUTES and links step 12 to their screen', () => {
    expect(ROUTES.REPORTS.FINANCIAL_STATEMENTS(YEAR)).toBe('/reports/financial-statements?year=2025');
    expect(ROUTES.REPORTS.FINANCIAL_STATEMENTS()).toBe('/reports/financial-statements');
    expect(auditLinkAction('FINANCIAL_REPORTS', 'Generate Reports', YEAR)).toMatchObject({
      href: '/reports/financial-statements?year=2025',
      unavailable: false,
    });
  });

  it('leaves a link to a registered screen enabled', () => {
    expect(auditLinkAction('SHAAM_6111', 'Generate 6111', YEAR)).toMatchObject({
      href: '/reports/shaam-6111?year=2025',
      unavailable: false,
    });
  });

  it('passes openInNewTab through', () => {
    expect(
      auditLinkAction('MANAGE_SHAREHOLDERS', 'Manage', YEAR, { openInNewTab: true }),
    ).toMatchObject({ href: '/reports/1214?year=2025#shareholders', openInNewTab: true });
  });
});
