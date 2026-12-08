import {
  BusinessPageFragmentDoc,
  type BusinessPageFragment,
  type BusinessScreenQuery,
} from '@/gql/graphql.js';
import { getFragmentData } from '@/gql/index.js';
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

export function getBusinessRoles(business: BusinessPageFragment): ReadonlySet<BusinessRole> {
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
export function getEnabledBusinessTabs(data: BusinessScreenQuery | undefined): BusinessTab[] {
  const entity = data?.financialEntity;
  const roles =
    entity && entity.__typename !== 'TaxCategory'
      ? getBusinessRoles(getFragmentData(BusinessPageFragmentDoc, entity))
      : new Set<BusinessRole>();
  return BUSINESS_TABS.filter(tab => isBusinessTabEnabled(tab, roles));
}
