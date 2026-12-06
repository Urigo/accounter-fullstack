import { ROUTES } from '@/router/routes.js';
import type { StepAction } from './step-base.js';

/** Every link target the annual-audit steps point at, each built from `ROUTES` */
export const AUDIT_LINK_HREFS = {
  MANAGE_SHAREHOLDERS: (year: number) => `${ROUTES.REPORTS.FORM_1214(year)}#shareholders`,
  FINANCIAL_REPORTS: (year: number) => ROUTES.PLANNED.FINANCIAL_REPORTS(year),
  FORM_973: (year: number) => ROUTES.PLANNED.FORM_973(year),
  FORM_901A: (year: number) => ROUTES.REPORTS.FORM_901A(year),
  SHAAM_6111: (year: number) => `${ROUTES.REPORTS.SHAAM_6111}?year=${year}`,
  DIVIDEND_1214B: (year: number) => ROUTES.PLANNED.DIVIDEND_1214B(year),
  COMPARE_TAX_EXPENSES: (year: number) => ROUTES.PLANNED.COMPARE_TAX_EXPENSES(year),
  SIGNING_PREPARE: (year: number) => ROUTES.PLANNED.SIGNING_PREPARE(year),
  SIGNING_DIGITAL: (year: number) => ROUTES.PLANNED.SIGNING_DIGITAL(year),
  FILING_PREPARE: (year: number) => ROUTES.PLANNED.FILING_PREPARE(year),
  FILING_SUBMIT: (year: number) => ROUTES.PLANNED.FILING_SUBMIT(year),
} as const;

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
  FINANCIAL_REPORTS: false,
  FORM_973: false,
  FORM_901A: false, // until `components/screens/reports/form-901a-report/` is registered
  SHAAM_6111: true,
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
  return {
    label,
    href: AUDIT_LINK_HREFS[key](year),
    unavailable: !AVAILABLE_AUDIT_LINKS[key],
    ...options,
  };
}
