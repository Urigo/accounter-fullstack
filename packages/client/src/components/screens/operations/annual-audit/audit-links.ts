import { ROUTES } from '@/router/routes.js';
import type { StepAction } from './step-base.js';

/**
 * Every link target of the annual-audit steps. A target built from `ROUTES` has a screen (or will:
 * see `AVAILABLE_AUDIT_LINKS`); `null` means no screen is planned yet, so there is no route to
 * point at and the link is always disabled. Give it a `ROUTES` helper when its screen is added.
 */
export const AUDIT_LINK_HREFS = {
  MANAGE_SHAREHOLDERS: (year: number) => `${ROUTES.REPORTS.FORM_1214(year)}#shareholders`,
  SHAAM_6111: (year: number) => `${ROUTES.REPORTS.SHAAM_6111}?year=${year}`,
  FORM_901A: (year: number) => ROUTES.REPORTS.FORM_901A(year),
  FINANCIAL_REPORTS: (year: number) => ROUTES.REPORTS.FINANCIAL_STATEMENTS(year),
  FORM_973: (year: number) => ROUTES.REPORTS.FORM_973(year),
  DIVIDEND_1214B: null,
  COMPARE_TAX_EXPENSES: null,
  SIGNING_PREPARE: null,
  SIGNING_DIGITAL: null,
  FILING_PREPARE: null,
  FILING_SUBMIT: null,
} as const satisfies Record<string, ((year: number) => string) | null>;

export type AuditLinkKey = keyof typeof AUDIT_LINK_HREFS;

/**
 * Whether each link's target has a registered route in `router/config.tsx`. A link whose flag is
 * `false` renders disabled with a "Not available yet" hint instead of leading to the 404 page.
 *
 * This is the one place to flip when a screen lands: register its route, then set its flag to
 * `true`. `__tests__/audit-links.test.ts` fails if a flag disagrees with the router config.
 */
export const AVAILABLE_AUDIT_LINKS: Record<AuditLinkKey, boolean> = {
  MANAGE_SHAREHOLDERS: true,
  SHAAM_6111: true,
  FORM_901A: true,
  FINANCIAL_REPORTS: true,
  FORM_973: true,
  DIVIDEND_1214B: false,
  COMPARE_TAX_EXPENSES: false,
  SIGNING_PREPARE: false,
  SIGNING_DIGITAL: false,
  FILING_PREPARE: false,
  FILING_SUBMIT: false,
};

/** A step action that links to an audit target for `year`, disabled while it has no route */
export function auditLinkAction(
  key: AuditLinkKey,
  label: string,
  year: number,
  options: Pick<StepAction, 'openInNewTab'> = {},
): StepAction {
  const buildHref: ((year: number) => string) | null = AUDIT_LINK_HREFS[key];
  return {
    label,
    ...(buildHref ? { href: buildHref(year) } : {}),
    unavailable: !buildHref || !AVAILABLE_AUDIT_LINKS[key],
    ...options,
  };
}
