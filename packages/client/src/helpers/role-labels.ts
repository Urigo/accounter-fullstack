import { t } from '../i18n/index.js';

const ROLE_LABELS: Record<string, string> = {
  business_owner: t('Business Owner'),
  accountant: t('Accountant'),
  employee: t('Employee'),
  member: t('Member'),
  scraper: t('Scraper'),
  gmail_listener: t('Gmail Listener'),
  netsuite_bank_feed: t('NetSuite bank feed'),
};

/** The roles a person can have in a business. The others are for programs. */
export const PERSON_ROLES = ['business_owner', 'accountant', 'employee'] as const;

/** What a role is called. One this version does not know is shown as its id, in words. */
export function roleLabel(roleId: string): string {
  return (
    ROLE_LABELS[roleId] ??
    roleId
      .split(/[_-]/g)
      .map(word => word[0]?.toUpperCase() + word.slice(1))
      .join(' ')
  );
}
