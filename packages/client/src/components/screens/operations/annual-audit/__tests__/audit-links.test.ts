import type { RouteObject } from 'react-router-dom';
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

/** Every path pattern the router registers, e.g. `/reports/tax/:year` */
function registeredPatterns(list: RouteObject[], parent = ''): string[] {
  return list.flatMap(route => {
    const own = route.path ? `${parent}/${route.path}`.replace(/\/+/g, '/') : parent;
    return [...(route.element ? [own || '/'] : []), ...registeredPatterns(route.children ?? [], own)];
  });
}

function isRegistered(href: string): boolean {
  const pathname = href.split(/[?#]/)[0];
  return registeredPatterns(routes)
    .filter(pattern => !pattern.includes('*'))
    .some(pattern => new RegExp(`^${pattern.replace(/:[^/]+/g, '[^/]+')}$`).test(pathname));
}

describe('annual-audit links', () => {
  it.each(keys)('%s carries the audited year', key => {
    expect(AUDIT_LINK_HREFS[key](YEAR)).toContain(`${YEAR}`);
  });

  it.each(keys)('%s is flagged available exactly when its route is registered', key => {
    expect(AVAILABLE_AUDIT_LINKS[key]).toBe(isRegistered(AUDIT_LINK_HREFS[key](YEAR)));
  });

  it('builds Form 901א from ROUTES, with no registered route yet', () => {
    expect(ROUTES.REPORTS.FORM_901A(YEAR)).toBe('/reports/901a?year=2025');
    expect(ROUTES.REPORTS.FORM_901A()).toBe('/reports/901a');
    expect(auditLinkAction('FORM_901A', 'Generate 901א', YEAR)).toMatchObject({
      href: '/reports/901a?year=2025',
      unavailable: true,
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
