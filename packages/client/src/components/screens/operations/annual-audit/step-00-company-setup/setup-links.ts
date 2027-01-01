import type { AnnualAuditSetupTarget } from '@/gql/schema-types.js';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../../../i18n/index.js';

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
    case 'REPORT_1214':
      return ROUTES.REPORTS.FORM_1214(year);
    case 'REPORT_1214_COMPANY':
      return `${ROUTES.REPORTS.FORM_1214(year)}#company`;
    case 'REPORT_1214_DECLARATIONS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#declarations`;
    case 'REPORT_1214_PREPARER':
      return `${ROUTES.REPORTS.FORM_1214(year)}#preparer`;
    // The details the form asks for among its amount lines
    case 'REPORT_1214_OTHER_DETAILS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#amounts`;
    case 'REPORT_1214_SHAREHOLDERS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#shareholders`;
    case 'REPORT_1214_RELATED_COMPANIES':
      return `${ROUTES.REPORTS.FORM_1214(year)}#related-companies`;
    case 'REPORT_1214_RD_INVESTMENTS':
      return `${ROUTES.REPORTS.FORM_1214(year)}#rd-investments`;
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
  BUSINESS_CONTACT: t('Business contact details'),
  BUSINESS_ADMIN: t('Business admin settings'),
  TAX_INCENTIVES: t('Tax incentives'),
  REPORT_1214: t('Form 1214'),
  REPORT_1214_COMPANY: t('1214 company details'),
  REPORT_1214_PREPARER: t('1214 preparer details'),
  REPORT_1214_DECLARATIONS: t('1214 declarations'),
  REPORT_1214_OTHER_DETAILS: t('1214 other details'),
  REPORT_1214_SHAREHOLDERS: t('Shareholders'),
  REPORT_1214_RELATED_COMPANIES: t('1214 related companies'),
  REPORT_1214_RD_INVESTMENTS: t('1214 R&D investments'),
  REPORT_973: t('Form 973'),
  REPORT_901A: t('Form 901א'),
  WORKERS: t('Workers'),
  NONE: '',
};
