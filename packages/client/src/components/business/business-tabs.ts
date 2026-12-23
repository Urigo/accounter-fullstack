import type { BusinessScreenData } from '@/components/screens/businesses/business.js';
import { BUSINESS_TABS, type BusinessTab } from '@/router/routes.js';

/** What a business can be besides a plain business. Each role brings tabs of its own. */
export type BusinessRole = 'client' | 'admin' | 'security';

/** The tabs a business has only in a role. Every other tab is always there. */
const ROLE_OF_TAB: Partial<Record<BusinessTab, BusinessRole>> = {
  security: 'security',
  contracts: 'client',
  integrations: 'client',
  charts: 'client',
  accounts: 'admin',
  admin: 'admin',
  'admin-config': 'admin',
};

/** The role records of a business; a business that is not a company has none. */
type RoleRecords = {
  clientInfo?: { id: string } | null;
  adminInfo?: { id: string } | null;
  securityInfo?: { id: string } | null;
};

export function getBusinessRoles(business: RoleRecords): ReadonlySet<BusinessRole> {
  const roles = new Set<BusinessRole>();
  if ('clientInfo' in business && business.clientInfo) roles.add('client');
  if ('adminInfo' in business && business.adminInfo) roles.add('admin');
  if ('securityInfo' in business && business.securityInfo) roles.add('security');
  return roles;
}

export function isBusinessTabEnabled(tab: BusinessTab, roles: ReadonlySet<BusinessRole>): boolean {
  const role = ROLE_OF_TAB[tab];
  return !role || roles.has(role);
}

/**
 * The tabs the business page enables for the business route's loader data.
 *
 * `data` is undefined when the loader threw (`useMatches` still lists the failed match), and the
 * entity is a tax category while its redirect is under way: both get the tabs that need no role.
 */
export function getEnabledBusinessTabs(data: BusinessScreenData | undefined): BusinessTab[] {
  const entity = data?.financialEntity;
  const roles =
    entity && entity.__typename === 'LtdFinancialEntity'
      ? getBusinessRoles(entity)
      : new Set<BusinessRole>();
  return BUSINESS_TABS.filter(tab => isBusinessTabEnabled(tab, roles));
}
