import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';

/** Radix Select reserves the empty string, so "every account" needs a value of its own. */
const ALL_ACCOUNTS = '__all__';

export interface SecurityAccountOption {
  id: string;
  name: string;
}

interface Props {
  accounts: readonly SecurityAccountOption[];
  /** The selected financial account id; null for every account added up. */
  value: string | null;
  onChange: (accountId: string | null) => void;
  className?: string;
}

/**
 * Narrows a securities view to one account's holdings, or shows them all added up. Renders
 * nothing with fewer than two accounts, since there is then no choice worth offering.
 *
 * `accounts` lists only the accounts an execution could be traded back to — executions whose
 * bank/branch/account matches no bank financial account are left out of it, yet still count
 * under "All accounts". So a tenant with one listed account plus such executions gets no picker
 * and cannot see the listed account alone; the combined view is the only one offered.
 */
export function SecurityAccountSelect({
  accounts,
  value,
  onChange,
  className,
}: Props): ReactElement | null {
  if (accounts.length < 2) {
    return null;
  }

  return (
    <Select
      value={value ?? ALL_ACCOUNTS}
      onValueChange={selected => onChange(selected === ALL_ACCOUNTS ? null : selected)}
    >
      <SelectTrigger className={className ?? 'w-56'} aria-label={t('Account')}>
        <SelectValue placeholder={t('All accounts')} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_ACCOUNTS}>{t('All accounts')}</SelectItem>
        {accounts.map(account => (
          <SelectItem key={account.id} value={account.id}>
            {account.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
