import type { AnnualAuditSetupTarget } from '@/gql/graphql.js';
import { ROUTES } from '@/router/routes.js';

/**
 * Where each fact of the setup step is edited. The business pages are the owner's own (contact and
 * admin tabs); the form 1214 page scrolls to the section of its anchor. `null`: no screen edits
 * the fact yet.
 */
export function setupTargetHref(
  target: AnnualAuditSetupTarget,
  { year, ownerId }: { year: number; ownerId: string },
): string | null {
  switch (target) {
    case 'BUSINESS_CONTACT':
      return ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'contact');
    case 'BUSINESS_ADMIN':
    case 'TAX_INCENTIVES':
      return ROUTES.BUSINESSES.DETAIL_TAB(ownerId, 'admin');
    case 'REPORT_1214_COMPANY':
      return `${ROUTES.REPORTS.FORM_1214(year)}#company`;
    case 'REPORT_1214_DECLARATIONS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#declarations`;
    case 'REPORT_1214_OTHER_DETAILS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#other-details`;
    case 'REPORT_1214_SHAREHOLDERS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#shareholders`;
    case 'REPORT_973':
      return ROUTES.REPORTS.FORM_973(year);
    case 'REPORT_901A':
      return ROUTES.REPORTS.FORM_901A(year);
    case 'WORKERS':
      return ROUTES.WORKERS.ALL;
    case 'NONE':
      return null;
  }
}

/** The label of the link to a target's screen. */
export const SETUP_TARGET_LABELS: Record<AnnualAuditSetupTarget, string> = {
  BUSINESS_CONTACT: 'Business contact details',
  BUSINESS_ADMIN: 'Business admin settings',
  TAX_INCENTIVES: 'Tax incentives',
  REPORT_1214_COMPANY: '1214 company details',
  REPORT_1214_DECLARATIONS: '1214 declarations',
  REPORT_1214_OTHER_DETAILS: '1214 other details',
  REPORT_1214_SHAREHOLDERS: 'Shareholders',
  REPORT_973: 'Form 973',
  REPORT_901A: 'Form 901א',
  WORKERS: 'Workers',
  NONE: '',
};
